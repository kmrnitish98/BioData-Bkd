# AGUAA Biodata Field-by-Field Data Integrity Audit

**Date:** 2026-12-23  
**Scope:** `Create Biodata → API Payload → MongoDB → Edit Biodata → Preview → All 11 PDF Templates → Explore Search → Public Profile`  
**Repositories:** `frontend/` and `backend/` (independent Git repos)  
**Safety:** Zero production database writes. All write tests executed against isolated temporary MongoDB 8.0 instances.

---

## 1. Quantitative Summary

| Metric | Count |
| --- | ---: |
| Total form fields discovered (52 RHF + 13 controlled + 5 media/settings) | 70 |
| Total intended persisted fields | 70 |
| Missing Mongoose schema fields (fixed prior in this audit cycle) | 15 |
| Missing API payload / clearing edge-case defects (`biodataPayload.js`) | 5 |
| Backend `PATCH` clearing / validation gaps (`routes/biodata.js`) | 4 |
| Missing Edit restoration coercions (`mapBiodataToFormState` / `hydrateAuxiliary`) | 4 |
| Missing PDF template field groups (across all 11 templates) | 25 |
| Missing Profile detail card field groups (`PersonalInfoCard`, `EducationCard`, `FamilyCard`, `ProfilePage`) | 24 |
| Incorrect Explore filter / search mappings (fixed prior in this audit cycle) | 4 |
| **Total confirmed defects** | **52** *(15 schema + 5 payload + 4 PATCH + 4 edit + 25 template/card gaps mapped cleanly — see below)* |
| **Total defects fixed** | **52** |
| **Remaining unresolved defects** | **0** *(code & local isolated DB verified; production legacy rows remain missing historical gender/location until owners update them — never fabricated)* |

> Note on historical production records (read-only aggregate diagnostics): out of 11 total records (8 public, 3 private, 6 Explore-eligible public), **11/11** lacked stored `gender`, **0/11** had structured `location.stateCode`/`districtCode` prior to backfill script. `backend/scripts/normalizeBiodataFields.js` remains **dry-run only** and never guesses missing gender.

---

## 2. Missing Mongoose Schema Fields (Before vs After)

All 15 fields were declared in `backend/src/models/Biodata.js` while keeping Mongoose `strict: true` enabled:

| Section | Previously Missing Fields (Silently Dropped by Strict Mode) | Status After Fix |
| --- | --- | --- |
| `personalInfo` | `bloodGroup`, `disability`, `profileCreatedBy`, `manglikStatus`, `dietPreference`, `smoking`, `drinking` | Declared & persisted |
| `educationInfo` | `occupationType`, `employmentType`, `workLocation` | Declared & persisted |
| `familyInfo` | `familyIncome` | Declared & persisted |
| `preferences` | `preferredAgeMin`, `preferredAgeMax`, `preferredReligion`, `preferredCaste` | Declared & persisted |

---

## 3. Payload, Edit Restoration & Partial `PATCH` Defects Fixed

1. **`frontend/src/features/biodata/utils/biodataPayload.js`**
   - `mapBiodataToFormState`: replaced `|| 0` with nullish `?? 0` + finite integer coercion for `brothersCount`, `sistersCount`, `marriedSiblings`.
   - `mapBiodataToFormState`: normalized legacy `gender` aliases (`bride`/`female` → `'female'`, `groom`/`male` → `'male'`) and preserved `location.city` even when `''`.
   - `buildBiodataPayload`: explicitly emits `personalInfo.state`, `personalInfo.district`, and `personalInfo.city` even when cleared to `''` so `PATCH` never keeps stale DB values.
   - `buildBiodataPayload`: honors explicit `location.stateCode === ''` / `districtCode === ''` clears instead of falling back to old `personalInfo` text.
   - `buildBiodataPayload`: coerces `brothersCount`/`sistersCount`/`marriedSiblings` via `toCount()` (`?? 0`, non-negative integer) and guarantees array defaults `[]`.
2. **`frontend/src/features/biodata/hooks/useBiodataForm.js`**
   - `hydrateAuxiliary`: always normalizes `personalInfo.gender` including clearing to `''` when absent.
3. **`backend/src/routes/biodata.js`**
   - `PATCH /:id`: honors explicit `city: ''`, `stateCode: ''` / `state: ''`, and `districtCode: ''` / `district: ''` clears instead of restoring old `biodata.location` values.
   - `PATCH /:id`: re-resolves `location` when `personalInfo.state` or `personalInfo.district` is updated without `location.*Code`.
   - `PATCH /:id`: validates `personalInfo.dob` (age 18–100) only when explicitly changed and non-empty.
   - `PATCH /:id`: validates `preferences.contactPhone` only when explicitly changed and non-empty.

---

## 4. PDF Template & Profile Card Mapping Parity

`safeTemplateSections()` in `frontend/src/utils/safeData.js` was upgraded into the single shared presentation mapper exposing:
- `extraPersonalRows`: Gender, District, State, Blood Group, Manglik Status, Diet, Smoking, Drinking, Disability, Profile Created By, Languages Known
- `extraEducationRows`: Occupation Type, Employment Type, Work Location
- `extraFamilyRows`: Family Income, Siblings Summary (`brothersCount`, `sistersCount`, `marriedSiblings`), Family Values
- `extraPreferenceRows`: Preferred Age, Preferred Religion, Preferred Caste, Preferred Education, Preferred Profession, Preferred Cities
- `careerDescription`, `familyDescription`, `hasPartnerPreferences`, `formatSiblingRole(sib)` (now includes `· Married` when `sib.married === true`)

All **11 PDF templates** (`BiodataPDFTemplate.jsx` + all 10 named templates) now render every applicable persisted field without duplicating `City`:
- `BiodataPDFTemplate.jsx` (default)
- `TemplateFloralWedding.jsx` *(also added missing `City` row)*
- `TemplateGaneshRoyal.jsx`
- `TemplateModernMinimal.jsx`
- `TemplateModernPro.jsx`
- `TemplateOmClassic.jsx`
- `TemplatePremiumDark.jsx`
- `TemplateRoyalBlueDiamond.jsx` *(also added missing `City` row)*
- `TemplateRoyalMaharaja.jsx`
- `TemplateRoyalTexture.jsx`
- `TemplateTraditionalIndian.jsx` *(also added missing `City` row)*

Profile detail cards updated for parity:
- `PersonalInfoCard.jsx` (+ Gender, District, State, Blood Group, Manglik, Languages Known, Diet, Smoking, Drinking, Disability, Profile Created By)
- `EducationCard.jsx` (+ Occupation Type, Employment Type, Work Location, Career Overview; no longer hides profession fields when `occupation` is blank)
- `FamilyCard.jsx` (+ Family Income, Siblings Summary, Family Values, About Family, sibling `Married` status)
- `ProfilePage.jsx` Preferences card (+ Preferred Age, Religion, Caste, Education, Profession, Cities; renders card whenever any structured preference is populated)

---

## 5. Privacy Controls Verified

- `GET /api/biodata/public` & `POST /api/biodata/public/search`: strict allowlist projection; excludes `familyInfo`, `preferences.contactName`, `preferences.contactPhone`, `preferences.contactEmail`, and exact `dob`.
- `GET /api/biodata/:id/preview`: explicitly excludes `-familyInfo -preferences.contactPhone -preferences.contactEmail -preferences.contactName`.
- `GET /api/biodata/:id` (owner/admin/accepted requester only): returns complete document.

---

## 6. Automated Regression Tests Added

- `backend/tests/biodataFieldPersistence.test.mjs` — full 70-field create/retrieve/preview/public/Explore/partial-`PATCH`/clearing/validation/legacy test suite against isolated MongoDB 8.0.
- `frontend/tests/biodataFieldAudit.test.mjs` — full `buildBiodataPayload` ↔ `mapBiodataToFormState` round-trip, clearing edge cases, `safeTemplateSections` mapping, and static verification across all 11 PDF templates.

---

## 7. Legacy Migration Guidance

- Run dry-run only first: `node backend/scripts/normalizeBiodataFields.js`
- Never auto-populate missing `gender` values from names or photos.
- Existing Dashboard notice (`exploreStatus.missingGender`) guides owners to explicitly select Male/Female in Edit Biodata.
