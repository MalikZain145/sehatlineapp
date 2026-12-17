// CNIC verification controller (live QR scan).
//
// The app scans the QR code on the back of the CNIC with the camera and sends
// the raw QR text with the CNIC number the user typed. The QR carries the CNIC
// in plain digits (12-digit card serial + 13-digit CNIC + 1), so the number is
// checked exactly - no image upload and no OCR.
//
// Outcomes:
//   200 verified           - QR matches the typed CNIC; returns a signed token
//   400 NO_QR / NO_CNIC    - missing input
//   422 NOT_A_CNIC         - the QR is not from a CNIC
//   422 MISMATCH           - the QR CNIC differs from the typed one
//   409 ALREADY_REGISTERED - CNIC or Hospital card already has an account

const User = require('../models/User');
const logger = require('../../../utils/logger');
const { signCnicQrToken } = require('../../../utils/cnicToken');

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

// Find an existing account with the typed CNIC (or the one read from the card)
// or the typed Hospital card.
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
  const isCard = normCard && existing.cdaCard === normCard;
  logger.warn(`CNIC verify blocked - ${isCard ? 'Hospital card' : 'CNIC'} already registered (${existing.email})`);
  res.status(409).json({
    success: false,
    code: 'ALREADY_REGISTERED',
    field: isCard ? 'cdaCard' : 'cnic',
    message: isCard
      ? 'This Hospital card number is already registered to an account. Please log in instead.'
      : 'This CNIC is already registered to an account. Please log in instead.',
  });
  return true;
}

// POST /api/auth/cnic/verify-qr   (JSON — no image)
// Body: { qrData, cnic, cdaCard }
// The app scans the QR code on the back of the CNIC live with the camera and
// sends only the QR text. The server:
//   1. reads the 13-digit CNIC number from the QR,
//   2. checks it matches the CNIC number the user entered,
//   3. checks no account already uses that CNIC (or the Hospital card),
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

    // Already registered? (typed/QR CNIC, dashed or plain, and the Hospital card)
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

module.exports = { verifyCnicQr };
