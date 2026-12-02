// Stateless proof-of-CNIC-verification token.
//
// WHY: our /cnic/verify endpoint used to prove a side "passed" by leaving the
// uploaded image on disk (it deletes the file on reject). That works locally,
// but NOT on serverless (Vercel): /tmp is ephemeral and per-instance, so by the
// time the final /register call runs — possibly on a different instance — the
// image is gone and signup is wrongly rejected with "verify both sides".
//
// Instead, /cnic/verify mints a short-lived HMAC token that /register can
// validate without any shared state. The token proves "this side was verified
// by us, recently" — it carries no file, which is fine because the image can't
// persist on free serverless anyway.

const crypto = require('crypto');
const env = require('../config/env');

const PREFIX = 'cvt1';                       // cnic-verify-token v1
const MAX_AGE_MS = 30 * 60 * 1000;           // token valid for 30 min (finish signup)

function sign(payload) {
  return crypto.createHmac('sha256', env.jwtSecret).update(payload).digest('base64url').slice(0, 43);
}

// Returns a token string like: cvt1.front.1788514394648.<hmac>
// A side accepted for MANUAL REVIEW (OCR could not confirm it) is marked with
// "~r" (e.g. cvt1.front~r.<ts>.<hmac>); the mark is covered by the signature,
// so it cannot be stripped off by the client.
function signCnicToken(side, { review = false } = {}) {
  const s = (side === 'back' ? 'back' : 'front') + (review ? '~r' : '');
  const ts = Date.now();
  const payload = `${s}.${ts}`;
  return `${PREFIX}.${payload}.${sign(payload)}`;
}

// True only for an untampered, non-expired token whose side matches (when given).
function isValidCnicToken(token, side) {
  if (typeof token !== 'string' || !token.startsWith(`${PREFIX}.`)) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [, tside, ts, sig] = parts;
  const expected = sign(`${tside}.${ts}`);
  if (sig.length !== expected.length) return false;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  } catch (_) { return false; }
  const age = Date.now() - Number(ts);
  if (!(age >= 0 && age < MAX_AGE_MS)) return false;
  if (side && tside.replace('~r', '') !== side) return false;
  return true;
}

// True when a (valid) token was issued for a side that needs manual review.
function cnicTokenNeedsReview(token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 4 && parts[1].endsWith('~r');
}

// ---- QR verification token ----
// Issued by /cnic/verify-qr after the live QR scan matched the typed CNIC and
// the CNIC is not registered yet. The signature covers the CNIC digits, so the
// token is valid only for that exact CNIC (it cannot be reused for another one).
const QR_PREFIX = 'cqr1';
const cnicDigits = (c) => String(c || '').replace(/\D/g, '');

function signCnicQrToken(cnic) {
  const ts = Date.now();
  return `${QR_PREFIX}.${ts}.${sign(`qr.${ts}.${cnicDigits(cnic)}`)}`;
}

function isValidCnicQrToken(token, cnic) {
  if (typeof token !== 'string' || !token.startsWith(`${QR_PREFIX}.`)) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [, ts, sig] = parts;
  const digits = cnicDigits(cnic);
  if (digits.length !== 13) return false;
  const expected = sign(`qr.${ts}.${digits}`);
  if (sig.length !== expected.length) return false;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  } catch (_) { return false; }
  const age = Date.now() - Number(ts);
  return age >= 0 && age < MAX_AGE_MS;
}

module.exports = {
  signCnicToken, isValidCnicToken, cnicTokenNeedsReview, CNIC_TOKEN_PREFIX: PREFIX,
  signCnicQrToken, isValidCnicQrToken,
};
