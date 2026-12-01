// CNIC verification controller.
//
// The app captures each side of the CNIC with the in-app camera, crops it to
// the card, and POSTs it here (multipart: "image", "side", plus the details the
// user typed: cnic, name, dob, cdaCard). For each side we:
//   1) confirm the image really is a CNIC (OCR — see services/cnic.service.js)
//   2) FRONT: match the CNIC number, name and date of birth on the card against
//      what the user typed
//   3) BACK:  match the CNIC number printed on the back (when it can be read)
//   4) block a CNIC / CDA card that is already registered
//
// Outcomes returned to the app:
//   • 200 verified        — the card passed every check
//   • 200 review          — OCR could not confirm the card (unclear photo after
//                           retries, or the hosted OCR ran out of time). The
//                           user may continue; the account is flagged for a
//                           manual check instead of being blocked.
//   • 422 NOT_A_CNIC      — the photo is not a CNIC
//   • 422 UNCLEAR         — the card could not be read clearly → retake
//   • 422 MISMATCH        — the card clearly shows different details
//   • 409 ALREADY_REGISTERED
//
// Manual review is only offered when the app says the user has already retried
// (`allowReview=true`) or when OCR itself could not run. A clear mismatch is
// never sent to review.

const path = require('path');
const fs = require('fs');
const { detectCnic, matchCnicData } = require('../../../services/cnic.service');
const { findCnicCandidates } = require('../../../services/ocr.util');
const User = require('../models/User');
const logger = require('../../../utils/logger');
const { signCnicToken } = require('../../../utils/cnicToken');

// On serverless (Vercel) the uploaded file lives in an ephemeral, per-instance
// /tmp and won't survive until the final /register call, so there we hand back
// a short-lived signed token instead of a file path. Locally the image stays in
// /uploads and its path is the proof.
const SERVERLESS = !!(process.env.VERCEL || process.env.NOW_REGION || process.env.AWS_REGION);

// OCR verification is ON by default. Set CNIC_STRICT_VERIFY=false to fall back
// to accept-any-image mode (duplicate checks still run).
const STRICT_VERIFY = String(process.env.CNIC_STRICT_VERIFY || 'true').toLowerCase() !== 'false';

// Prefix marking a locally stored image that was accepted for manual review.
const REVIEW_PREFIX = 'review-';

function removeUpload(req) {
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

// POST /api/auth/cnic/verify
async function verifyCnic(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'NO_IMAGE', message: 'No image received' });
    }

    const side = String(req.body.side || 'front').toLowerCase() === 'back' ? 'back' : 'front';
    const allowReview = String(req.body.allowReview || '').toLowerCase() === 'true';
    logger.info(`CNIC verify requested (${side}${allowReview ? ', review allowed' : ''}) from ${req.clientIp}`);

    if (side === 'front' && await rejectIfRegistered(req, res)) return;

    if (!STRICT_VERIFY) return accept(req, res, side, { confidence: 0 });

    const verdict = await detectCnic(req.file.path, side, { expectedCnic: req.body.cnic });

    // OCR could not run in time (hosted backend) — never block a real user on
    // an infrastructure limit; continue under manual review.
    if (verdict.degraded) {
      return accept(req, res, side, { review: true, reason: 'OCR timed out' });
    }

    if (!verdict.isCnic) {
      logger.warn(`CNIC rejected (${side}) confidence=${verdict.confidence} signals=${JSON.stringify(verdict.signals)}`);
      // Some text was read but not enough to be sure — after retries, review.
      const sawText = (verdict.signals?.wordCount || 0) >= 4;
      if (allowReview && sawText) {
        return accept(req, res, side, { review: true, reason: 'not recognised after retries' });
      }
      return reject(req, res, 422, 'NOT_A_CNIC', notACnicMessage(verdict, side), {
        verdict: { isCnic: false, confidence: verdict.confidence },
      });
    }

    if (side === 'front') {
      const match = matchCnicData(verdict.rawText, {
        cnic: req.body.cnic || '',
        name: req.body.name || '',
        dob: req.body.dob || '',
      });
      logger.info(
        `CNIC match -> cnic:${match.fields.cnic} name:${match.fields.name} dob:${match.fields.dob} ` +
        `code:${match.code || 'OK'} (read cnic=${match.extracted.cnic || 'none'})`
      );

      if (!match.match) {
        if (match.code === 'MISMATCH') {
          return reject(req, res, 422, 'MISMATCH', match.message, { fields: match.fields });
        }
        if (allowReview) {
          return accept(req, res, side, { review: true, reason: match.message });
        }
        return reject(req, res, 422, 'UNCLEAR', match.message, { fields: match.fields });
      }

      // The card matches; also check the number READ from it isn't registered.
      if (await rejectIfRegistered(req, res, match.extracted.cnic || '')) return;
      return accept(req, res, side, { confidence: verdict.confidence });
    }

    // Back side
    if (checkBackNumber(verdict.rawText, req.body.cnic) === 'mismatch') {
      return reject(req, res, 422, 'MISMATCH',
        'The CNIC number on the back does not match your card. Please capture the back of the same CNIC.');
    }
    return accept(req, res, side, { confidence: verdict.confidence });
  } catch (err) {
    next(err);
  }
}

module.exports = { verifyCnic, REVIEW_PREFIX };
