# AGUAA Backend Architecture

Standalone Express + MongoDB REST API repository deployed on Render (`server.js` at repository root).

## Folder Layout

```text
backend/
├── docs/               # Backend architecture & operational docs
├── scripts/            # Admin & role maintenance scripts (make_admin.js, migrate_roles.js)
├── src/
│   ├── config/         # db.js (MongoDB connection & indexes), cloudinary.js
│   ├── middleware/     # auth.js (JWT cookie + role guards)
│   ├── models/         # User, Biodata, BiodataRequest, ContactEnquiry, Review, TrustOtp
│   ├── routes/         # admin, auth, biodata, biodataRequests, contact, trust
│   ├── utils/          # sendEmail.js (Nodemailer + non-prod EMAIL_TEST_SINK_FILE guard)
│   └── app.js          # Express middleware, CORS allowlist, rate limiters, route mounts, /api/health
├── tests/
│   └── api.test.mjs    # Isolated ephemeral mongod integration suite (auth, CRUD, privacy, OTP)
├── render.yaml         # Render Blueprint (`rootDir: .`, `startCommand: node server.js`)
├── server.js           # Connects DB & starts Express server
└── package.json
```

## Security & Email Guards

- New biodata records default to `isPublic: false` (`models/Biodata.js` & `routes/biodata.js`).
- Non-owners receive HTTP `403` when reading private full profiles or private previews.
- `EMAIL_TEST_SINK_FILE` is guarded by `process.env.NODE_ENV !== "production"` in `src/utils/sendEmail.js` so production emails always use SMTP (`EMAIL_HOST` / `EMAIL_USER` / `EMAIL_PASS`).

## Verification

```powershell
npm test   # runs node tests/api.test.mjs on isolated 127.0.0.1:27020 mongod instance
```
