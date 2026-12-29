import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const express = require('express');
const jwt = require('jsonwebtoken');
const {
  cloudinary,
  CloudinaryStreamStorage,
  deleteCloudinaryAsset,
  MAX_UPLOAD_BYTES,
  ALLOWED_FORMATS,
} = require('../src/config/cloudinary');

function makeFakeUploadStream({ fail = null, result = null } = {}) {
  const chunks = [];
  const ws = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk);
      cb();
    },
    final(cb) {
      cb();
    },
  });
  return { ws, chunks, fail, result };
}

describe('Cloudinary v2 + Multer v2 Stream Storage & Upload Endpoints (Mocked)', () => {
  let origUploadStream;
  let origDestroy;
  let capturedOptions = null;
  let destroyedIds = [];

  beforeEach(() => {
    origUploadStream = cloudinary.uploader.upload_stream;
    origDestroy = cloudinary.uploader.destroy;
    capturedOptions = null;
    destroyedIds = [];

    cloudinary.uploader.upload_stream = (options, cb) => {
      capturedOptions = options;
      const chunks = [];
      const ws = new Writable({
        write(chunk, _enc, done) {
          chunks.push(chunk);
          done();
        },
        final(done) {
          const totalBytes = Buffer.concat(chunks).length;
          cb(null, {
            secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/biodata_profiles/test_photo.jpg',
            url: 'http://res.cloudinary.com/demo/image/upload/v1/biodata_profiles/test_photo.jpg',
            public_id: 'biodata_profiles/test_photo',
            format: 'jpg',
            width: 800,
            height: 1000,
            bytes: totalBytes,
          });
          done();
        },
      });
      return ws;
    };

    cloudinary.uploader.destroy = (publicId, options, cb) => {
      destroyedIds.push({ publicId, options });
      if (typeof cb === 'function') cb(null, { result: 'ok' });
      return Promise.resolve({ result: 'ok' });
    };
  });

  afterEach(() => {
    cloudinary.uploader.upload_stream = origUploadStream;
    cloudinary.uploader.destroy = origDestroy;
  });

  it('streams valid image through Cloudinary v2 with expected folder, formats, transform, and req.file props', async () => {
    const { Readable } = require('node:stream');
    const storage = new CloudinaryStreamStorage({ cloudinary });
    const fakeBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const fileInfo = await new Promise((resolve, reject) => {
      storage._handleFile(
        {},
        { stream: Readable.from([fakeBytes]), mimetype: 'image/jpeg', originalname: 'test.jpg' },
        (err, info) => (err ? reject(err) : resolve(info))
      );
    });

    assert.equal(capturedOptions.folder, 'biodata_profiles');
    assert.deepEqual(capturedOptions.allowed_formats, ALLOWED_FORMATS);
    assert.equal(capturedOptions.resource_type, 'image');
    assert.equal(capturedOptions.transformation[0].crop, 'limit');

    // Legacy & modern req.file properties preserved
    assert.equal(fileInfo.path, 'https://res.cloudinary.com/demo/image/upload/v1/biodata_profiles/test_photo.jpg');
    assert.equal(fileInfo.filename, 'biodata_profiles/test_photo');
    assert.equal(fileInfo.secure_url, fileInfo.path);
    assert.equal(fileInfo.public_id, fileInfo.filename);
    assert.equal(fileInfo.size, fakeBytes.length);
  });

  it('deletes Cloudinary assets via deleteCloudinaryAsset and _removeFile cleanly', async () => {
    const storage = new CloudinaryStreamStorage({ cloudinary });
    await new Promise((resolve, reject) => {
      storage._removeFile({}, { filename: 'biodata_profiles/old_123' }, (err) => (err ? reject(err) : resolve()));
    });
    const delRes = await deleteCloudinaryAsset('biodata_profiles/old_456');
    assert.equal(delRes.result, 'ok');
    assert.equal(destroyedIds.length, 2);
    assert.equal(destroyedIds[0].publicId, 'biodata_profiles/old_123');
    assert.equal(destroyedIds[1].publicId, 'biodata_profiles/old_456');

    const skipRes = await deleteCloudinaryAsset('');
    assert.equal(skipRes.result, 'skipped');
  });

  it('enforces MIME allowlist (rejects SVG/text) and 5 MB upload cap via Multer v2', async () => {
    const { upload } = require('../src/config/cloudinary');
    const app = express();
    app.post('/test-upload', (req, res) => {
      upload.single('photo')(req, res, (err) => {
        if (err) {
          return res.status(400).json({
            code: err.code || 'UPLOAD_ERROR',
            message: err.message,
          });
        }
        if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
        return res.json({
          photoURL: req.file.path,
          photoPublicId: req.file.filename,
        });
      });
    });

    const srv = app.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const url = `http://127.0.0.1:${srv.address().port}/test-upload`;

    try {
      // 1. Valid JPEG upload
      const okForm = new FormData();
      okForm.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'pic.jpg');
      const okRes = await fetch(url, { method: 'POST', body: okForm });
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json();
      assert.equal(okJson.photoURL, 'https://res.cloudinary.com/demo/image/upload/v1/biodata_profiles/test_photo.jpg');
      assert.equal(okJson.photoPublicId, 'biodata_profiles/test_photo');

      // 2. Reject SVG (XSS risk)
      const svgForm = new FormData();
      svgForm.append('photo', new Blob(['<svg><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'bad.svg');
      const svgRes = await fetch(url, { method: 'POST', body: svgForm });
      assert.equal(svgRes.status, 400);
      const svgJson = await svgRes.json();
      assert.match(svgJson.message, /JPG, PNG, and WebP/i);

      // 3. Reject >5 MB file
      const bigForm = new FormData();
      bigForm.append(
        'photo',
        new Blob([Buffer.alloc(MAX_UPLOAD_BYTES + 1024, 0xaa)], { type: 'image/png' }),
        'huge.png'
      );
      const bigRes = await fetch(url, { method: 'POST', body: bigForm });
      assert.equal(bigRes.status, 400);
      const bigJson = await bigRes.json();
      assert.equal(bigJson.code, 'LIMIT_FILE_SIZE');
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });
});
