# AGUAA Blog Backend Architecture & API Reference

Database-driven wedding & matrimonial editorial API built on Express.js, Mongoose (MongoDB), Zod validation, allowlist HTML sanitization, and Cloudinary media uploads.

---

## 1. Data Models

### `Blog` (`backend/src/models/Blog.js`)
| Field | Type | Notes |
|---|---|---|
| `title` | String | Required, 4–220 chars |
| `slug` | String | Required, unique lowercase `[a-z0-9-]`, indexed |
| `previousSlugs` | `[String]` | Indexed history of prior slugs for `301` redirects |
| `excerpt` | String | Required summary, max 450 chars |
| `content` | String | Required HTML body, sanitized server-side |
| `category` | String | Category slug (e.g. `biodata-guides`, `matrimonial`, `wedding-planning`, `relationships`), indexed |
| `tags` | `[String]` | Lowercase topic keywords |
| `language` | `'en' \| 'hi'` | Indexed editorial language |
| `coverImage` | String | Optimized WebP path or Cloudinary HTTPS URL |
| `coverImagePublicId` | String | Cloudinary asset ID (when uploaded via admin) |
| `imageAlt` | String | Accessibility & SEO alt text |
| `author` | `{ name, role }` | Editorial attribution |
| `status` | `'draft' \| 'published' \| 'scheduled' \| 'archived'` | Indexed workflow state |
| `isFeatured` | Boolean | Indexed hero highlight flag (single active featured article) |
| `publishedAt` | Date | Timestamp when published |
| `scheduledAt` | Date | Future publish UTC timestamp when `status === 'scheduled'` |
| `wordCount` / `readingTime` | Number | Computed via Unicode-aware word counter (`~190 wpm`) |
| `metaTitle` / `metaDescription` / `canonicalUrl` / `ogImage` | String | Custom SEO fields |
| `faqItems` | `[{ question, answer }]` | Visible FAQ items synced with `FAQPage` JSON-LD |
| `relatedPosts` | `[ObjectId]` | Optional curated related `Blog` references |
| `createdBy` / `updatedBy` | `ObjectId` | Admin `User` audit references |

### `BlogCategory` (`backend/src/models/BlogCategory.js`)
Bilingual category registry (`name`, `nameHi`, `slug`, `description`, `sortOrder`, `isActive`) initialized lazily with default categories (`Biodata Guides`, `Matrimonial`, `Wedding Planning`, `Relationships`) via `ensureDefaultCategories()`.

---

## 2. Public Blog Endpoints (`/api/blogs`)

All public routes trigger `syncDueScheduledBlogs()` so articles whose `scheduledAt <= now` promote automatically and enforce public visibility (`status: 'published'` and `publishedAt <= now`, excluding drafts, archived posts, and admin audit fields).

| Method | Path | Description | Query / Behavior |
|---|---|---|---|
| `GET` | `/api/blogs` | Paginated published article cards (omits full HTML body) | `?page=1&limit=9&category=&language=&search=&excludeSlug=` |
| `GET` | `/api/blogs/featured` | Active featured published article (falls back to newest published if none marked featured) | Returns `{ blog: object \| null }` |
| `GET` | `/api/blogs/categories` | Active blog category definitions | Returns `{ categories: [] }` |
| `GET` | `/api/blogs/:slug` | Single published article with sanitized HTML + prev/next navigation | Returns `200 { blog, navigation }`, `301 { redirectTo }` if matched in `previousSlugs`, or `404` |
| `GET` | `/api/blogs/:slug/related` | Up to 4 related published articles | Matches manual `relatedPosts` first, then category/tag/language similarity |

---

## 3. Admin Blog Endpoints (`/api/admin/blogs`)

Protected by `protect` + `adminProtect` (`req.user.role === 'admin'`).

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/blogs` | List articles with DB counts (`stats`), filters (`status`, `category`, `language`, `search`), pagination |
| `GET` | `/api/admin/blogs/:id` | Load full article record by ObjectId for editing |
| `POST` | `/api/admin/blogs` | Create article (`blogCreateSchema`, sanitized HTML, unique slug) |
| `PATCH` | `/api/admin/blogs/:id` | Partial or full update (`blogUpdateSchema`, appends previous published slug to `previousSlugs` on rename) |
| `PATCH` | `/api/admin/blogs/:id/publish` | Transition status (`published` / `draft` / `scheduled`) |
| `PATCH` | `/api/admin/blogs/:id/archive` | Archive article safely (unsets `isFeatured`) |
| `PATCH` | `/api/admin/blogs/:id/feature` | Toggle `isFeatured` (ensures at most one featured published post) |
| `POST` | `/api/admin/blogs/:id/duplicate` | Clone existing article as a fresh `draft` with unique `-copy` slug |
| `DELETE` | `/api/admin/blogs/:id` | Permanently delete article + attempt Cloudinary cleanup |
| `POST` | `/api/admin/blogs/upload-image` | Upload cover or inline image (`upload.single('image')`, JPG/PNG/WebP <= 5 MB) |
| `GET/POST/PATCH/DELETE` | `/api/admin/blogs/categories(/:id)` | Manage bilingual categories |

---

## 4. Security & Sanitization Rules

- **Zod Schemas (`backend/src/validators/blogValidator.js`)**: Separate create vs partial-update schemas prevent partial `PATCH` calls from resetting `status` to `draft`.
- **HTML Allowlist Sanitizer (`backend/src/utils/blogHelpers.js`)**: Strips `<script>`, `<iframe>`, `<object>`, event handler attributes (`on*`), `javascript:` / `vbscript:` URLs, and allows only safe article markup (`h2–h4`, `p`, `strong`, `em`, `blockquote`, `ul`, `ol`, `li`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `a`, `img`, `figure`, `figcaption`, etc.).
- **Upload Guard (`backend/src/config/cloudinary.js`)**: Enforces MIME image check (`jpeg`, `jpg`, `png`, `webp`) and 5 MB max size before storage.

---

## 5. Required Environment Variables (Names Only)

Never commit actual secrets. Configure these names in hosting dashboards:

- **Backend**: `MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- **Frontend / Vercel**: `VITE_API_URL`, `BACKEND_URL` (used by `/api/blog` SSR and `/api/sitemap.xml`), `SITE_URL` (`https://myaguaa.in`)
