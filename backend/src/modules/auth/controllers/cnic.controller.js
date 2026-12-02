// CNIC verification controller.
//
// The app captures each side of the CNIC with the in-app camera and POSTs it
// here (multipart: "image", "side", plus the details the user typed: cnic,
// name, dob, cdaCard). Verification is designed to be LIGHT on the server so
// it works on Vercel/Render free tiers and the same on iOS and Android:
//
//   • BACK  — the QR code on the back of the CNIC is scanned in the app with
//             the camera ("qrData"). It contains the CNIC number in plain
//             digits (smart card: 12-digit card serial + 13-digit CNIC + 1),
//             so the typed number is checked EXACTLY — no OCR involved.
//   • FRONT — the phone reads the card text on-device (Google ML Kit on
//             Android, Apple Vision on iOS) and sends it as "ocrText". Here we
//             confirm it is a CNIC and match the number, name and date of
//             birth (services/cnic.service.js → analyzeText / matchCnicData).
//   • Duplicate CNIC / CDA card numbers are blocked either way.
//
// If the phone cannot read the text (e.g. Expo Go, where native OCR is not
// available) the side is saved for MANUAL REVIEW instead of blocking the user.
// Optional: CNIC_SERVER_OCR=true runs Tesseract on the server as a fallback.
//
// Outcomes returned to the app:
//   • 200 verified        — the card passed every check
//   • 200 review          — could not be confirmed automatically; account
//                           flagged for a manual check
//   • 422 NOT_A_CNIC      — the photo is not a CNIC
//   • 422 UNCLEAR         — the card could not be read clearly → retake
//   • 422 MISMATCH        — the card clearly shows different details
//   • 409 ALREADY_REGISTERED

const path = require('path');
const fs = require('fs');
const { detectCnic, analyzeText, matchCnicData } = require('../../../services/cnic.service');
const { findCnicCandidates } = require('../../../services/ocr.util');
const User = require('../models/User');
const logger = require('../../../utils/logger');
const { signCnicToken, signCnicQrToken } = require('../../../utils/cnicToken');

// On serverless (Vercel) the uploaded file lives in an ephemeral, per-instance
// /tmp and won't survive until the final /register call, so there we hand back
// a short-lived signed token instead of a file path. Locally the image stays in
// /uploads and its path is the proof.
const SERVERLESS = !!(process.env.VERCEL || process.env.NOW_REGION || process.env.AWS_REGION);

// Verification is ON by default. Set CNIC_STRICT_VERIFY=false to fall back to
// accept-any-image mode (duplicate checks still run).
const STRICT_VERIFY = String(process.env.CNIC_STRICT_VERIFY || 'true').toLowerCase() !== 'false';
// Server-side Tesseract OCR fallback (heavy) — off by default.
const SERVER_OCR = String(process.env.CNIC_SERVER_OCR || 'false').toLowerCase() === 'true';

// Read the CNIC number from the back-side QR payload.
//   → { cnic: '6110180786473' | '', containsTyped: boolean }
function readQr(qrData, typedCnic) {
  const digits = String(qrData || '').replace(/\D/g, '');
  const typed = String(typedCnic || '').replace(/\D/g, '');
  if (!digits) return { cnic: '', containsTyped: false };
  if (typed.length === 13 && digits.includes(typed)) return { cnic: typed, containsTyped: true };
  // Smart-card layout: 12-digit card serial, then the 13-digit CNIC.
  if (digits.length >= 25) return { cnic: digits.slice(12, 25), containsTyped: false };
  if (digits.length === 13) return { cnic: digits, containsTyped: false };
  return { cnic: '', containsTyped: false };
}

// Prefix marking a locally stored image that was accepted for manual review.
const REVIEW_PREFIX = 'review-';

function removeUpload(req) {
  if (!req.file) return;
  try { fs.unlinkSync(req.file.path); } catch (_) { /* already gone */ }
}

// The proof handed back to the app for /register.
function issueProof(req, side, review) {
  if (SERVERLESS) return signCnicToken(side, { review });
  let filePath = req.file.path;
  if (review) {
    const renamed = path.join(path.dirname(filePath), REVIEW_PREFIX + path.basename(filePath));
    try { fs.renameSync(filePath, renamed); filePath = renamed; } catch (_) { /* keep original */ }
  }
  return `/uploads/${path.basename(filePath)}`;
}

// Find an existing account with the typed CNIC (or the one read from the card)
// or the typed CDA card.
async function findExistingByIdentity(body, readCnic = '') {
  const checks = [];
  const typedCnic = String(body.cnic || '').trim();
  if (typedCnic) checks.push({ cnic: typedCnic });
  if (readCnic) {
    const dashed = `${readCnic.slice(0, 5)}-${readCnic.slice(5, 12)}-${readCnic.slice(12)}`;
    checks.push({ cnic: readCnic }, { cnic: dashed });
  }
  const typedCard = String(body.cdaCard || '').trim();
  const normCard = typedCard ? (typedCard.endsWith('-RB') ? typedCard : `${typedCard}-RB`) : '';
  if (normCard) checks.push({ cdaCard: normCard });

  if (!checks.length) return { existing: null, normCard };
  const existing = await User.findOne({ $or: checks });
  return { existing, normCard };
}

// Sends 409 and returns true when the identity is already registered.
async function rejectIfRegistered(req, res, readCnic = '') {
  const { existing, normCard } = await findExistingByIdentity(req.body, readCnic);
  if (!existing) return false;
  removeUpload(req);
  const isCard = normCard && existing.cdaCard === normCard;
  logger.warn(`CNIC verify blocked — ${isCard ? 'CDA card' : 'CNIC'} already registered (${existing.email})`);
  res.status(409).json({
    success: false,
    code: 'ALREADY_REGISTERED',
    field: isCard ? 'cdaCard' : 'cnic',
    message: isCard
      ? 'This CDA card number is already registered to an account. Please log in instead.'
      : 'This CNIC is already registered to an account. Please log in instead.',
  });
  return true;
}

function accept(req, res, side, { review = false, confidence = 0, reason = '' } = {}) {
  if (review) logger.warn(`CNIC ${side} accepted for MANUAL REVIEW — ${reason}`);
  else logger.success(`CNIC verified (${side}) confidence=${confidence}`);
  return res.json({
    success: true,
    verified: !review,
    review,
    message: review
      ? 'CNIC photo saved. Your card will be checked manually.'
      : 'CNIC verified successfully',
    side,
    imagePath: issueProof(req, side, review),
    verdict: { isCnic: true, confidence },
  });
}

function reject(req, res, status, code, message, extra = {}) {
  removeUpload(req);
  return res.status(status).json({ success: false, code, message, ...extra });
}

// Message for a photo that OCR could not identify as a CNIC.
function notACnicMessage(verdict, side) {
  const s = verdict.signals || {};
  if (!s.wordCount || s.wordCount < 4) {
    return 'We could not read any text on the card. Move closer, hold the phone steady and keep the card inside the frame.';
  }
  if (side === 'front') {
    return 'This does not look like the front of a CNIC. Capture the side with your photo, name and CNIC number.';
  }
  return 'This does not look like the back of a CNIC. Capture the side with the QR code and the CNIC number.';
}

// Back side: the CNIC number is printed in the top corner. When it can be read
// it must match the typed number; a clean read of a different number means the
// back belongs to another card.
function checkBackNumber(rawText, typedCnic) {
  const typed = String(typedCnic || '').replace(/\D/g, '');
  if (typed.length !== 13) return 'ok';
  const candidates = findCnicCandidates(rawText);
  if (!candidates.length || candidates.includes(typed)) return 'ok';
  const cleanReads = (rawText.match(/\b\d{5}-\d{7}-\d\b/g) || []).map((s) => s.replace(/\D/g, ''));
  const far = cleanReads.filter((c) => {
    let d = 0;
    for (let i = 0; i < 13; i++) if (c[i] !== typed[i]) d++;
    return d >= 3;
  });
  return far.length && far.length === cleanReads.length ? 'mismatch' : 'ok';
}

// FRONT: match the text read on the phone (or, optionally, by server OCR).
async function verifyFront(req, res, allowReview) {
  let text = String(req.body.ocrText || '');
  let verdict = null;

  if (text.trim()) {
    verdict = analyzeText(text, 'front');
  } else if (SERVER_OCR) {
    verdict = await detectCnic(req.file.path, 'front', { expectedCnic: req.body.cnic });
    if (verdict.degraded) return accept(req, res, 'front', { review: true, reason: 'server OCR timed out' });
    text = verdict.rawText || '';
  } else {
    // No text from the phone (e.g. Expo Go) — keep the photo for a manual check.
    return accept(req, res, 'front', { review: true, reason: 'no on-device text recognition' });
  }

  if (!verdict.isCnic) {
    logger.warn(`CNIC rejected (front) confidence=${verdict.confidence} signals=${JSON.stringify(verdict.signals)}`);
    const sawText = (verdict.signals?.wordCount || 0) >= 4;
    if (allowReview && sawText) return accept(req, res, 'front', { review: true, reason: 'not recognised after retries' });
    return reject(req, res, 422, 'NOT_A_CNIC', notACnicMessage(verdict, 'front'), {
      verdict: { isCnic: false, confidence: verdict.confidence },
    });
  }

  const match = matchCnicData(text, {
    cnic: req.body.cnic || '',
    name: req.body.name || '',
    dob: req.body.dob || '',
  });
  logger.info(
    `CNIC match -> cnic:${match.fields.cnic} name:${match.fields.name} dob:${match.fields.dob} ` +
    `code:${match.code || 'OK'} (read cnic=${match.extracted.cnic || 'none'})`
  );

  if (!match.match) {
    if (match.code === 'MISMATCH') return reject(req, res, 422, 'MISMATCH', match.message, { fields: match.fields });
    if (allowReview) return accept(req, res, 'front', { review: true, reason: match.message });
    return reject(req, res, 422, 'UNCLEAR', match.message, { fields: match.fields });
  }

  // The card matches; also check the number READ from it isn't registered.
  if (await rejectIfRegistered(req, res, match.extracted.cnic || '')) return undefined;
  return accept(req, res, 'front', { confidence: verdict.confidence });
}

// BACK: verify the CNIC number from the QR code (exact, no OCR).
async function verifyBack(req, res, allowReview) {
  const qrData = String(req.body.qrData || '');
  const typed = String(req.body.cnic || '').replace(/\D/g, '');

  if (qrData) {
    const qr = readQr(qrData, typed);
    if (qr.containsTyped) {
      if (await rejectIfRegistered(req, res, qr.cnic)) return undefined;
      logger.success('CNIC back verified from QR code');
      return accept(req, res, 'back', { confidence: 100 });
    }
    if (qr.cnic && typed.length === 13) {
      return reject(req, res, 422, 'MISMATCH',
        'The QR code on this card has a different CNIC number from the one you entered. Please check your CNIC number, or capture your own card.');
    }
    // A QR we cannot interpret (e.g. a newer card format) — fall through.
  }

  if (SERVER_OCR) {
    const verdict = await detectCnic(req.file.path, 'back', { expectedCnic: typed });
    if (verdict.degraded) return accept(req, res, 'back', { review: true, reason: 'server OCR timed out' });
    if (!verdict.isCnic) {
      if (allowReview) return accept(req, res, 'back', { review: true, reason: 'not recognised after retries' });
      return reject(req, res, 422, 'NOT_A_CNIC', notACnicMessage(verdict, 'back'));
    }
    if (checkBackNumber(verdict.rawText, typed) === 'mismatch') {
      return reject(req, res, 422, 'MISMATCH',
        'The CNIC number on the back does not match your card. Please capture the back of the same CNIC.');
    }
    return accept(req, res, 'back', { confidence: verdict.confidence });
  }

  // QR not read: ask for a retake first; after retries keep it for review.
  if (allowReview) return accept(req, res, 'back', { review: true, reason: 'QR code not read' });
  return reject(req, res, 422, 'UNCLEAR',
    'The QR code on the back could not be read. Hold the card flat in good light so the QR code is sharp, and try again.');
}

// POST /api/auth/cnic/verify
async function verifyCnic(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'NO_IMAGE', message: 'No image received' });
    }

    const side = String(req.body.side || 'front').toLowerCase() === 'back' ? 'back' : 'front';
    const allowReview = String(req.body.allowReview || '').toLowerCase() === 'true';
    logger.info(`CNIC verify requested (${side}${allowReview ? ', review allowed' : ''}) from ${req.clientIp}`);

    if (await rejectIfRegistered(req, res)) return;

    if (!STRICT_VERIFY) return accept(req, res, side, { confidence: 0 });

    // Awaited so any error inside reaches the error handler below.
    if (side === 'back') await verifyBack(req, res, allowReview);
    else await verifyFront(req, res, allowReview);
    return undefined;
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/cnic/verify-qr   (JSON — no image)
// Body: { qrData, cnic, cdaCard }
// The app scans the QR code on the back of the CNIC live with the camera and
// sends only the QR text. The server:
//   1. reads the 13-digit CNIC number from the QR,
//   2. checks it matches the CNIC number the user entered,
//   3. checks no account already uses that CNIC (or the CDA card),
//   4. returns a short-lived signed token that /register accepts as proof.
// Nothing is uploaded or stored, so it is fast on Render's free tier.
async function verifyCnicQr(req, res, next) {
  try {
    const qrData = String(req.body.qrData || '');
    const typed = String(req.body.cnic || '').replace(/\D/g, '');

    if (!qrData) {
      return res.status(400).json({ success: false, code: 'NO_QR', message: 'No QR code received. Please scan again.' });
    }
    if (typed.length !== 13) {
      return res.status(400).json({ success: false, code: 'NO_CNIC', message: 'Enter your 13-digit CNIC number first.' });
    }

    const qr = readQr(qrData, typed);
    // CNIC numbers start with a province code from 1 to 7.
    if (!qr.cnic || !/^[1-7]\d{12}$/.test(qr.cnic)) {
      logger.warn(`CNIC QR rejected — not a CNIC QR (${qrData.length} chars) from ${req.clientIp}`);
      return res.status(422).json({
        success: false, code: 'NOT_A_CNIC',
        message: 'This QR code is not from a CNIC. Scan the QR code on the back of your CNIC.',
      });
    }
    if (!qr.containsTyped) {
      logger.warn('CNIC QR rejected — number does not match the entered CNIC');
      return res.status(422).json({
        success: false, code: 'MISMATCH',
        message: 'The CNIC number in this QR code does not match the CNIC number you entered.',
      });
    }

    // Already registered? (typed/QR CNIC, dashed or plain, and the CDA card)
    if (await rejectIfRegistered(req, res, qr.cnic)) return undefined;

    logger.success('CNIC verified from live QR scan');
    return res.json({
      success: true,
      verified: true,
      cnic: `${qr.cnic.slice(0, 5)}-${qr.cnic.slice(5, 12)}-${qr.cnic.slice(12)}`,
      token: signCnicQrToken(qr.cnic),
      message: 'CNIC verified successfully',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { verifyCnic, verifyCnicQr, REVIEW_PREFIX };
