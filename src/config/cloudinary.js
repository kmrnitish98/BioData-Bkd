const cloudinary = require('cloudinary').v2;
const multer = require('multer');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'webp'];
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB max
const DEFAULT_FOLDER = 'biodata_profiles';
const DEFAULT_TRANSFORMATIONS = [{ width: 1200, height: 1200, crop: 'limit' }];

/**
 * Custom Multer v2 storage engine using the official Cloudinary v2 upload_stream API.
 * Replaces legacy `multer-storage-cloudinary` (pinned to vulnerable Cloudinary v1).
 * Preserves all existing `req.file` properties (`path`, `filename`, `secure_url`, `public_id`, etc.).
 */
class CloudinaryStreamStorage {
  constructor(options = {}) {
    this.cloudinary = options.cloudinary || cloudinary;
    this.folder = options.folder || DEFAULT_FOLDER;
    this.allowedFormats = options.allowed_formats || ALLOWED_FORMATS;
    this.transformation = options.transformation || DEFAULT_TRANSFORMATIONS;
  }

  _handleFile(_req, file, cb) {
    let settled = false;
    let byteCount = 0;

    const done = (err, info) => {
      if (settled) return;
      settled = true;
      cb(err, info);
    };

    const uploadStream = this.cloudinary.uploader.upload_stream(
      {
        folder: this.folder,
        resource_type: 'image',
        allowed_formats: this.allowedFormats,
        transformation: this.transformation,
      },
      (err, result) => {
        if (err) {
          return done(err);
        }
        if (!result || !result.secure_url || !result.public_id) {
          return done(new Error('Cloudinary upload did not return a valid image URL and public ID.'));
        }
        return done(null, {
          // Legacy multer-storage-cloudinary compatible properties
          path: result.secure_url,
          filename: result.public_id,
          // Explicit Cloudinary metadata properties
          url: result.url || result.secure_url,
          secure_url: result.secure_url,
          public_id: result.public_id,
          format: result.format,
          width: result.width,
          height: result.height,
          size: result.bytes || byteCount,
        });
      }
    );

    file.stream.on('data', (chunk) => {
      byteCount += chunk.length;
    });

    file.stream.on('error', (err) => {
      uploadStream.destroy(err);
      done(err);
    });

    uploadStream.on('error', (err) => {
      done(err);
    });

    file.stream.pipe(uploadStream);
  }

  _removeFile(_req, file, cb) {
    const publicId = file?.filename || file?.public_id;
    if (!publicId) return cb(null);
    this.cloudinary.uploader.destroy(publicId, { resource_type: 'image' }, (err) => {
      cb(err || null);
    });
  }
}

async function deleteCloudinaryAsset(publicId) {
  if (!publicId || typeof publicId !== 'string') return { result: 'skipped' };
  return cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
}

const storage = new CloudinaryStreamStorage({
  cloudinary,
  folder: DEFAULT_FOLDER,
  allowed_formats: ALLOWED_FORMATS,
  transformation: DEFAULT_TRANSFORMATIONS,
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = String(file?.mimetype || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      return cb(new Error('Only JPG, PNG, and WebP image files are allowed'), false);
    }
    return cb(null, true);
  },
});

module.exports = {
  cloudinary,
  upload,
  CloudinaryStreamStorage,
  deleteCloudinaryAsset,
  MAX_UPLOAD_BYTES,
  ALLOWED_FORMATS,
  ALLOWED_MIME_TYPES,
};
