// Stateless proof that a CNIC was verified by a live QR scan.
//
// /cnic/verify-qr mints a short-lived HMAC token bound to the CNIC digits;
// /register validates it without any shared state.

const crypto = require('crypto');
const env = require('../config/env');

function sign(payload) {
  return crypto.createHmac('sha256', env.jwtSecret).update(payload).digest('base64url').slice(0, 43);
}

// Issued by /cnic/verify-qr after the live QR scan matched the typed CNIC and
// the CNIC is not registered yet. The signature covers the CNIC digits, so the
// token is valid only for that exact CNIC (it cannot be reused for another one).
const QR_PREFIX = 'cqr1';
const MAX_AGE_MS = 30 * 60 * 1000; // valid for 30 minutes (time to finish signup)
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

module.exports = { signCnicQrToken, isValidCnicQrToken };
