// In-memory uploader for spreadsheets (parsed, never stored on disk).
// Used by the admin bulk doctor / staff import.

const multer = require('multer');

const uploadSheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    if (/spreadsheet|excel|\.xlsx?$/i.test(`${file.mimetype} ${file.originalname}`)) return cb(null, true);
    cb(new Error('Only Excel (.xlsx) files are allowed'));
  },
});

module.exports = { uploadSheet };
