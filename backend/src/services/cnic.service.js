// CNIC detection + matching service.
//
// The PRIMARY path is light: the app reads the card ON THE PHONE (Google ML
// Kit on Android, Apple Vision on iOS) and sends the recognised text; this
// service only scores that text (analyzeText) and matches it against what the
// user typed (matchCnicData). The back side is verified from its QR code
// (see cnic.controller). Server-side Tesseract OCR (detectCnic) is kept as an
// OPTIONAL fallback — enable it with CNIC_SERVER_OCR=true on a host with
// enough memory; it is never loaded otherwise.
//
// Text is scored against known CNIC markers:
//   - a 13-digit identity number, usually formatted 00000-0000000-0
//   - Pakistani CNIC keywords ("Pakistan", "Identity Card", "National",
//     "Date of Birth", "Gender", "Father Name", etc.)
//
// This is the realistic production approach without shipping a heavy ML
// model. The verdict is returned to the app so the UI can accept/reject
// the capture in real time.
//
// NOTE: OCR is best-effort. We expose a confidence score + matched signals
// so you can tune the acceptance threshold in one place.

const path = require('path');
// Heavy OCR libraries are loaded lazily — only if server OCR is actually used.
let _tesseract = null;
function createWorker(...args) {
  if (!_tesseract) _tesseract = require('tesseract.js');
  return _tesseract.createWorker(...args);
}
let Jimp; // undefined = not loaded yet, null = unavailable
function loadJimp() {
  if (Jimp === undefined) {
    try { Jimp = require('jimp'); } catch (e) { Jimp = null; }
  }
  return Jimp;
}

const { fuzzyIncludes, findCnicNumber, findCnicCandidates, editDistance, countDates, normalizeText, normalizeDigits } = require('./ocr.util');

// ---------------------------------------------------------------------------
// Image pre-processing
// ---------------------------------------------------------------------------
// A phone photo of a CNIC is hard for OCR: a patterned security background,
// small print, glare and slight blur. One fixed filter cannot handle every
// photo, so we prepare up to three VARIANTS of the same image and OCR each
// one only when the previous reads were not conclusive:
//   • 'base'    — grayscale + contrast stretch (clean, well-lit photos)
//   • 'sharp'   — larger upscale + unsharp mask (soft / low-resolution photos)
//   • 'binary'  — high-contrast black/white (busy background, faint print)
// Every variant is upscaled so the text is tall enough for Tesseract
// (~2000px on the long edge works best for a card of this size).
const SHARPEN_KERNEL = [
  [0, -1, 0],
  [-1, 5, -1],
  [0, -1, 0],
];

async function preprocess(input, rotateDeg = 0, variant = 'base') {
  if (!loadJimp()) return input;
  const img = await Jimp.read(input);
  const maxSide = Math.max(img.bitmap.width, img.bitmap.height);
  const target = variant === 'base' ? 1600 : 2200;
  if (maxSide < target) img.scale(target / maxSide, Jimp.RESIZE_BICUBIC);
  else if (maxSide > 2600) img.scale(2600 / maxSide);
  img.grayscale().normalize();
  if (variant === 'base') {
    img.contrast(0.22);
  } else if (variant === 'sharp') {
    img.convolute(SHARPEN_KERNEL).contrast(0.15);
  } else if (variant === 'binary') {
    img.contrast(0.35).threshold({ max: 150, autoGreyscale: false });
  }
  if (rotateDeg) img.rotate(rotateDeg);                    // resizes canvas to fit
  return img.getBufferAsync(Jimp.MIME_PNG);
}

// ---------------------------------------------------------------------------
// Tesseract workers
// ---------------------------------------------------------------------------
// The English OCR model is BUNDLED in the backend root (eng.traineddata), so
// Tesseract never downloads it from a CDN (that download used to make CNIC
// verification hang). Workers are created once and reused.
//
// Each worker keeps its own fixed settings, so concurrent requests can never
// change each other's parameters:
//   • text   — PSM 6  (one uniform block: the whole card)
//   • sparse — PSM 11 (scattered text: picks up labels the block mode skips)
//   • digits — PSM 11 + digit whitelist (reads the 13-digit number on its own,
//              so letters can never be confused with digits)
const BACKEND_ROOT = path.join(__dirname, '..', '..');
const WORKER_PARAMS = {
  text: { tessedit_pageseg_mode: '6' },
  sparse: { tessedit_pageseg_mode: '11' },
  digits: { tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789-' },
};
const _workers = {};

function getOcrWorker(kind = 'text') {
  if (_workers[kind]) return _workers[kind];
  _workers[kind] = (async () => {
    const worker = await createWorker('eng', 1, {
      langPath: process.env.TESS_LANG_PATH || BACKEND_ROOT,
      gzip: false,             // the bundled file is a raw .traineddata
      cacheMethod: 'readOnly', // never try to fetch/refresh from the network
    });
    await worker.setParameters(WORKER_PARAMS[kind]);
    return worker;
  })();
  // If init fails (e.g. missing model), reset so the next request can retry.
  _workers[kind].catch(() => { delete _workers[kind]; });
  return _workers[kind];
}

// Keyword signals commonly present on a Pakistani CNIC.
// Weighted: some phrases are far more specific to a CNIC than others.
const CNIC_KEYWORDS = [
  // Strong — essentially only appear on a CNIC / NADRA document
  { word: 'national identity card', weight: 30 },
  { word: 'islamic republic of pakistan', weight: 30 },
  { word: 'nadra', weight: 25 },
  { word: 'country of stay', weight: 22 },
  { word: 'identity number', weight: 20 },
  { word: 'registration number', weight: 12 },
  // The BACK of a current (smart) CNIC is printed almost entirely in Urdu.
  // Its English text is just the CNIC number, a serial number and this line.
  { word: 'registrar general of pakistan', weight: 35 },
  { word: 'registrar general', weight: 25 },

  // Medium — common on ID documents generally
  { word: 'pakistan', weight: 14 },
  { word: 'identity', weight: 12 },
  { word: 'national', weight: 10 },
  { word: 'date of birth', weight: 12 },
  { word: 'date of issue', weight: 12 },
  { word: 'date of expiry', weight: 12 },
  { word: 'father name', weight: 12 },
  { word: 'husband name', weight: 12 },

  // Weak — supporting signals
  { word: 'gender', weight: 6 },
  { word: 'father', weight: 5 },
  { word: 'husband', weight: 5 },
  { word: 'holder', weight: 8 },
  { word: 'signature', weight: 10 },
  { word: 'permanent address', weight: 16 },
  { word: 'present address', weight: 16 },
  { word: 'address', weight: 8 },
];

// 13-digit CNIC number, with or without dashes.
const CNIC_NUMBER_REGEX = /\b\d{5}[-\s]?\d{7}[-\s]?\d\b/;

// Extract the CNIC number (normalized to 13 digits, no dashes) from text.
// Uses the noise-tolerant finder so OCR confusions (l→1, S→5) still resolve.
function extractCnicNumber(text) {
  return findCnicNumber(text);
}

// Month name → number map (handles "Dec", "December", etc.)
const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

// Parse ANY date string into a normalized { d, m, y } (all 2/4-digit strings),
// or null if it can't. Handles:
//   "31.12.2002", "31-12-2002", "31/12/2002"  (numeric)
//   "31 Dec 2002", "31 December 2002"          (month name)
//   "2002-12-31"                                (ISO)
// Parse a date the USER typed (or one we extracted) into { d, m, y }.
// Accepts: "2002-12-31", "31.12.2002", "31 Dec 2002", "December 31, 2002".
// Month names → numbers. Includes common OCR manglings and full names.
const MONTH_WORDS = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function parseDate(str) {
  if (!str) return null;
  const s = String(str).trim().toLowerCase();

  // Month-name format, either order: "31 dec 2002" / "december 31, 2002"
  const dayFirst = s.match(/(\d{1,2})\s*[\s.\-/,]+\s*([a-z]{3,9})\s*[\s.\-/,]+\s*(\d{4})/);
  const monFirst = s.match(/([a-z]{3,9})\s*[\s.\-/,]+\s*(\d{1,2})\s*[\s.\-/,]+\s*(\d{4})/);
  const mn = dayFirst || monFirst;
  if (mn) {
    const day = dayFirst ? mn[1] : mn[2];
    const mon = dayFirst ? mn[2] : mn[1];
    const year = mn[3];
    const mm = MONTH_WORDS[mon] || MONTHS[mon.slice(0, 3)];
    if (mm) return { d: day.padStart(2, '0'), m: mm, y: year };
  }

  // Numeric with separators: dd?mm?yyyy or yyyy?mm?dd
  const parts = s.split(/[.\-/,\s]+/).filter(Boolean);
  if (parts.length === 3 && parts.every((p) => /^\d+$/.test(p))) {
    // ISO: yyyy-mm-dd
    if (parts[0].length === 4) {
      return { d: parts[2].padStart(2, '0'), m: parts[1].padStart(2, '0'), y: parts[0] };
    }
    // dd-mm-yyyy
    if (parts[2].length === 4) {
      return { d: parts[0].padStart(2, '0'), m: parts[1].padStart(2, '0'), y: parts[2] };
    }
  }

  // Pure 8 digits: ddmmyyyy or yyyymmdd
  const digits = s.replace(/\D/g, '');
  if (digits.length === 8) {
    // try both, return ddmmyyyy interpretation (caller compares both sides anyway)
    return { d: digits.slice(0, 2), m: digits.slice(2, 4), y: digits.slice(4) };
  }

  return null;
}

// Compare two dates loosely: equal if day+month+year match. Also tolerant of
// day/month swap (some CNICs/locales differ) by checking the swap too.
function datesMatch(a, b) {
  if (!a || !b) return false;
  if (a.d === b.d && a.m === b.m && a.y === b.y) return true;
  // tolerate day/month swapped
  if (a.d === b.m && a.m === b.d && a.y === b.y) return true;
  return false;
}

// Extract all date-like tokens (numeric) from OCR text.
// Pull every date-like string out of OCR text.
//
// Handles what Tesseract actually returns from a CNIC photo:
//   • 31.12.2002   31-12-2002   31/12/2002   31 12 2002
//   • 31 DEC 2002  /  DEC 31 2002  /  December 31, 2002
//   • OCR noise: 3l.12.2002, 3I.I2.2OO2, 31,12,2002
//
// Every hit is normalized to "dd.mm.yyyy" so downstream comparison is trivial.
function extractDates(text) {
  const raw = String(text || '');
  const dates = new Set();

  // ---- Pass 1: month-NAME dates (do this first; the numeric pass would
  // otherwise mangle "31 DEC 2002" while hunting for digits). ----
  const nameRe = /\b(\d{1,2})\s*[.\-/,\s]\s*([a-z]{3,9})\s*[.\-/,\s]\s*(\d{4})\b/gi;
  let m;
  while ((m = nameRe.exec(raw)) !== null) {
    const mm = MONTH_WORDS[m[2].toLowerCase()];
    if (mm) dates.add(`${m[1].padStart(2, '0')}.${mm}.${m[3]}`);
  }
  const nameFirstRe = /\b([a-z]{3,9})\s*[.\-/,\s]\s*(\d{1,2})\s*[.\-/,\s]\s*(\d{4})\b/gi;
  while ((m = nameFirstRe.exec(raw)) !== null) {
    const mm = MONTH_WORDS[m[1].toLowerCase()];
    if (mm) dates.add(`${m[2].padStart(2, '0')}.${mm}.${m[3]}`);
  }

  // ---- Pass 2: numeric dates, tolerating OCR letter/digit confusion. ----
  // Normalize only inside candidate windows so real words stay intact.
  const numRe = /\b([\dloiszbgqIOSZBGQ]{1,2})\s*[.\-/,\s]\s*([\dloiszbgqIOSZBGQ]{1,2})\s*[.\-/,\s]\s*([\dloiszbgqIOSZBGQ]{4})\b/g;
  while ((m = numRe.exec(raw)) !== null) {
    const d = normalizeDigits(m[1]).replace(/\D/g, '');
    const mo = normalizeDigits(m[2]).replace(/\D/g, '');
    const y = normalizeDigits(m[3]).replace(/\D/g, '');
    if (!d || !mo || y.length !== 4) continue;

    const dn = Number(d);
    const mn = Number(mo);
    const yn = Number(y);
    // Sanity: a real date, and a plausible year for a CNIC.
    if (dn < 1 || dn > 31 || mn < 1 || mn > 12) continue;
    if (yn < 1900 || yn > 2100) continue;

    dates.add(`${d.padStart(2, '0')}.${mo.padStart(2, '0')}.${y}`);
  }

  return [...dates];
}

// Normalize a name for loose comparison: lowercase, strip non-letters,
// collapse spaces. So "MUHAMMAD  ZAIN" ~ "Muhammad Zain".
function normalizeName(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Count English letters in a string (to tell English lines from Urdu ones).
function englishLetterCount(s) {
  const m = (s || '').match(/[A-Za-z]/g);
  return m ? m.length : 0;
}

// Try to pull the holder name (ENGLISH) from CNIC text. On a Pakistani CNIC
// the name appears in both Urdu and English; we only want the English one.
// The label is "Name" (English) and the English name is usually the line
// right after it that actually contains Latin letters.
function extractName(rawText) {
  const lines = (rawText || '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const low = lines[i].toLowerCase();
    // The English "Name" label (skip Father/Husband name)
    if (/\bname\b/.test(low) && !/father|husband/.test(low)) {
      // Same line after the label?
      const sameLine = lines[i].replace(/name/i, '').trim();
      if (englishLetterCount(sameLine) >= 3) return sameLine;

      // Otherwise scan the next few lines for the first ENGLISH line
      // (skips the Urdu name line which has no Latin letters).
      for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
        if (englishLetterCount(lines[j]) >= 3 && !/father|husband/i.test(lines[j])) {
          return lines[j];
        }
      }
    }
  }
  return '';
}

// Every line that could hold the holder's English name: the text after each
// "Name" label (not Father/Husband) and the next three lines with Latin letters.
function extractNameCandidates(rawText) {
  const lines = (rawText || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const low = lines[i].toLowerCase();
    if (!/\bname\b/.test(low) || /father|husband/.test(low)) continue;
    const sameLine = lines[i].replace(/name/i, '').trim();
    if (englishLetterCount(sameLine) >= 3) out.push(sameLine);
    for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
      if (/father|husband/i.test(lines[j])) break;
      if (englishLetterCount(lines[j]) >= 3) out.push(lines[j]);
    }
  }
  return out;
}

// (DOB parsing/matching is handled by parseDate + datesMatch above.)

// Number of positions at which two equal-length digit strings differ.
function digitDistance(a, b) {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

// Compare the data the USER typed against what OCR read from the CNIC image.
// Returns { match: boolean, fields: {cnic, name, dob}, extracted, message }.
// Each field is only failed when OCR clearly read a DIFFERENT value — if OCR
// couldn't read a field at all, we don't block on it (OCR is imperfect).
function matchCnicData(rawText, userData) {
  const text = rawText || '';
  const cnicCandidates = findCnicCandidates(text);
  const extractedCnic = cnicCandidates[0] || extractCnicNumber(text);
  const extractedName = extractName(text);
  const extractedDates = extractDates(text);

  const result = { cnic: true, name: true, dob: true };
  let firstError = '';

  // ---- CNIC number (STRICT, hard gate) ----
  // Identity hinges on the 13-digit number, and it's the most machine-readable
  // field, so this is enforced, not optional:
  //   • We must be able to READ a 13-digit number off the card, AND
  //   • the number the user typed must EXACTLY equal one we read.
  // A single wrong digit fails. If the card's number can't be read cleanly,
  // we reject (ask for a sharper photo) rather than letting it slide.
  // Two kinds of failure are told apart:
  //   • UNCLEAR  — the number could not be read, or the read differs from the
  //                typed number by only 1–2 digits (typical OCR slip). The
  //                user is asked for a sharper photo, not told they are wrong.
  //   • MISMATCH — the card clearly shows a different number (3+ digits off).
  let unclear = false;
  let definiteMismatch = false;
  if (userData.cnic) {
    const userCnic = String(userData.cnic).replace(/\D/g, '');
    if (userCnic.length !== 13) {
      result.cnic = false;
      definiteMismatch = true;
      firstError = firstError || 'Please enter your full 13-digit CNIC number.';
    } else if (cnicCandidates.length === 0) {
      result.cnic = false;
      unclear = true;
      firstError = firstError ||
        'We could not clearly read the CNIC number on the card. Please retake a sharp, glare-free photo of the front with the number fully in frame.';
    } else if (!cnicCandidates.includes(userCnic)) {
      result.cnic = false;
      const closest = Math.min(...cnicCandidates.map((c) => digitDistance(c, userCnic)));
      // A "clean" read is the number exactly as printed (5-7-1 digits with
      // dashes). Only a clean read that is far from the typed number proves
      // the card is someone else's; a noisy read is treated as unclear.
      const cleanReads = (text.match(/\b\d{5}-\d{7}-\d\b/g) || []).map((s) => s.replace(/\D/g, ''));
      if (closest <= 2 || cleanReads.length === 0) {
        unclear = true;
        firstError = firstError ||
          'A few digits of the CNIC number were not clear in the photo. Please retake it closer, in good light, without glare.';
      } else {
        definiteMismatch = true;
        firstError = firstError ||
          'The CNIC number you entered does not match the card. Please check every digit and enter it exactly as printed.';
      }
    }
  }

  // ---- Name ----
  // The entered name must genuinely correspond to the English name on the
  // card: most of the user's significant words (3+ letters) must appear,
  // allowing a small OCR edit tolerance per word. Sharing one word (e.g. only
  // "Muhammad") is NOT enough. The card's name line is found near the "Name"
  // label; since Urdu print beside it can garble a single line, every line in
  // that window is tried. If no label was read at all, the whole card text is
  // used as the search space.
  const numberConfirmed = result.cnic && cnicCandidates.length > 0 && !!userData.cnic;
  if (userData.name) {
    const un = normalizeName(userData.name);
    const userWords = un.split(' ').filter((w) => w.length >= 3);
    const lineSets = extractNameCandidates(text);
    const searchSpace = lineSets.length ? lineSets : [text];

    const lineMatches = (line) => {
      const cnicWords = normalizeName(line).split(' ').filter((w) => w.length >= 2);
      if (!cnicWords.length) return false;
      const wordMatches = (uw) => cnicWords.some((cw) => {
        if (cw === uw || (cw.length >= 3 && (cw.includes(uw) || uw.includes(cw)))) return true;
        const tol = uw.length <= 4 ? 1 : 2; // OCR tolerance scales with length
        return editDistance(cw, uw, tol) <= tol;
      });
      const matched = userWords.filter(wordMatches).length;
      const ratio = matched / userWords.length;
      // A clear majority of the name must line up (two words for multi-word names).
      return ratio >= 0.6 && (userWords.length === 1 ? matched >= 1 : matched >= 2);
    };

    if (userWords.length && !searchSpace.some(lineMatches)) {
      result.name = false;
      // Only call it a mismatch when the card was otherwise read well (its
      // number matched); on a poor read it is a photo-quality problem.
      if (numberConfirmed) definiteMismatch = true; else unclear = true;
      firstError = firstError || (numberConfirmed
        ? 'The name you entered does not match the name on the CNIC. Please enter it exactly as printed on your card.'
        : 'The name on the card was not clear in the photo. Please retake it in good light, without glare.');
    }
  }

  // ---- DOB ----
  // Parse the user's DOB (e.g. "31 Dec 2002") and compare against every date
  // read from the CNIC (e.g. "31.12.2002"). Match if any date equals it.
  if (userData.dob && extractedDates.length) {
    const userDate = parseDate(userData.dob);
    if (userDate) {
      const anyMatch = extractedDates.some((d) => datesMatch(parseDate(d), userDate));
      if (!anyMatch) {
        result.dob = false;
        if (numberConfirmed) definiteMismatch = true; else unclear = true;
        // Show what we actually read, so the user can see the discrepancy
        // rather than guessing.
        const seen = extractedDates.slice(0, 3).join(', ');
        firstError = firstError ||
          `Date of birth does not match the CNIC. You entered ${userDate.d}.${userDate.m}.${userDate.y}` +
          (seen ? `, but the card reads ${seen}.` : '.');
      }
    }
    // If we couldn't parse the user's DOB at all, don't block on it.
  }

  const match = result.cnic && result.name && result.dob;
  return {
    match,
    // Why it failed: MISMATCH (details differ) wins over UNCLEAR (photo issue).
    code: match ? null : (definiteMismatch ? 'MISMATCH' : (unclear ? 'UNCLEAR' : 'MISMATCH')),
    fields: result,
    extracted: { cnic: extractedCnic, name: extractedName, dates: extractedDates },
    message: firstError,
  };
}

function analyzeText(rawText, side = 'front') {
  const text = String(rawText || '');
  const clean = normalizeText(text);

  // ---- Signal 1: the 13-digit identity number (strongest) ----
  const cnicNumber = findCnicNumber(text);
  const hasCnicNumber = !!cnicNumber;

  // ---- Signal 2: weighted, noise-tolerant keyword hits ----
  const matched = [];
  let keywordScore = 0;
  for (const { word, weight } of CNIC_KEYWORDS) {
    if (fuzzyIncludes(clean, word)) {
      matched.push(word);
      keywordScore += weight;
    }
  }
  keywordScore = Math.min(keywordScore, 60);   // cap so keywords alone can pass

  // ---- Signal 3: structure (a CNIC always carries 2–3 dates) ----
  const dateCount = countDates(text);
  const dateScore = Math.min(dateCount * 8, 20);

  // ---- Signal 4: enough text at all? A blank/blurry shot reads as noise ----
  const wordCount = clean ? clean.split(' ').length : 0;
  const hasEnoughText = wordCount >= 4;

  let score = 0;
  if (hasCnicNumber) score += 45;
  score += keywordScore;
  score += dateScore;

  // A photo with no readable text can never be a CNIC.
  if (!hasEnoughText) score = Math.min(score, 20);

  // The BACK of a CNIC carries no identity number and fewer strong phrases
  // (mostly address + issue date + signature), so it needs a lower bar.
  const threshold = side === 'back' ? 38 : 55;

  // Accept when EITHER:
  //   • we read the identity number and at least one supporting signal, OR
  //   • enough independent signals line up for this side
  const isCnic =
    (hasCnicNumber && (keywordScore >= 10 || dateCount >= 1)) ||
    score >= threshold;

  return {
    isCnic,
    confidence: Math.min(Math.round(score), 100),
    signals: {
      hasCnicNumber,
      cnicNumber,
      matchedKeywords: matched,
      dateCount,
      wordCount,
      side,
      threshold,
    },
  };
}

// ---------------------------------------------------------------------------
// OCR pipeline
// ---------------------------------------------------------------------------
// One OCR pass on a prepared buffer with the given worker, raced against a
// timeout so a slow pass is abandoned instead of hanging the request.
async function ocrOnce(buffer, timeoutMs = 30000, kind = 'text') {
  let timer;
  const run = (async () => {
    const worker = await getOcrWorker(kind);
    const { data } = await worker.recognize(buffer);
    return data.text || '';
  })();
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('OCR timeout')), timeoutMs);
  });
  try {
    return await Promise.race([run, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

// A read is "strong" (stop searching) when it is clearly a CNIC and, for the
// FRONT, the 13-digit number was read as well.
// When the caller knows the number the user typed (`expectedCnic`), a front
// read is only strong once that exact number has been read — so a genuine card
// gets every remaining pass before we give up on it.
function isStrongRead(verdict, side, text, expectedCnic = '') {
  if (!verdict.isCnic) return false;
  if (side !== 'front') return true;
  const candidates = findCnicCandidates(text);
  if (expectedCnic) return candidates.includes(expectedCnic);
  return candidates.length > 0;
}

function pack(text, side, orientation, passes) {
  const verdict = analyzeText(text, side);
  return {
    ok: true,
    ...verdict,
    rawText: text,
    orientation,
    passes,
    textPreview: (text || '').replace(/\s+/g, ' ').trim().slice(0, 160),
  };
}

// Detect a CNIC in an image (file path or buffer).
//
// Stage 1 — orientation: OCR the 'base' variant upright, then upside-down and
//   sideways, stopping as soon as one orientation gives a strong read.
// Stage 2 — refinement (only when stage 1 was not strong): at the best
//   orientation, OCR the 'sharp' and 'binary' variants, a sparse-text pass,
//   and (front only) a digits-only pass for the 13-digit number. The texts of
//   all passes are combined, so a field that one pass missed can come from
//   another. The number must still EXACTLY equal what the user typed, so
//   extra passes add recall without weakening the identity check.
//
// On serverless hosts (Vercel ~10s limit) the budget is tight, so we run fewer
// passes and flag a timed-out read as `degraded`; the controller then lets the
// user continue under manual review instead of rejecting a genuine card.
async function detectCnic(imagePathOrBuffer, side = 'front', options = {}) {
  const expectedCnic = String(options.expectedCnic || '').replace(/\D/g, '');
  const SERVERLESS = !!(process.env.VERCEL || process.env.NOW_REGION || process.env.AWS_REGION);
  const orientations = [0, 180, 90, 270];
  const perPassMs = SERVERLESS ? 3500 : 12000;
  // Overall budget: hosted functions are killed at ~10s; locally we still cap
  // the wait so the user is never left on a spinner for long.
  const deadline = Date.now() + (SERVERLESS ? 8500 : 25000);
  const timeLeft = () => deadline - Date.now();

  try {
    // ---- Stage 1: find the orientation ----
    let best = null;
    let anyOcrOk = false;
    for (const deg of orientations) {
      if (timeLeft() < 1500) break;
      let text = '';
      try {
        const buf = await preprocess(imagePathOrBuffer, deg, 'base');
        text = await ocrOnce(buf, Math.min(perPassMs, timeLeft()), 'text');
        anyOcrOk = true;
      } catch (e) {
        if (deg !== 0) continue;
        try {
          text = await ocrOnce(imagePathOrBuffer, Math.min(perPassMs, timeLeft()), 'text');
          anyOcrOk = true;
        } catch (_) { text = ''; }
      }
      const packed = pack(text, side, deg, ['base']);
      if (!best || (packed.confidence || 0) > (best.confidence || 0)) best = packed;
      if (isStrongRead(packed, side, text, expectedCnic)) return packed;
      // Clearly a CNIC at this orientation — no need to try the others.
      if (packed.isCnic && packed.confidence >= 70) break;
    }

    if (!anyOcrOk || !best) {
      return {
        ok: false, degraded: SERVERLESS, isCnic: false, confidence: 0, rawText: '',
        signals: { hasCnicNumber: false, matchedKeywords: [], wordCount: 0 },
      };
    }

    // ---- Stage 2: refine at the best orientation ----
    const deg = best.orientation || 0;
    const texts = [best.rawText];
    const passes = ['base'];
    const extraPasses = [
      { variant: 'sharp', kind: 'text' },
      ...(side === 'front' ? [{ variant: 'sharp', kind: 'digits' }] : []),
      { variant: 'binary', kind: 'text' },
      { variant: 'base', kind: 'sparse' },
      ...(side === 'front' ? [{ variant: 'binary', kind: 'digits' }] : []),
    ];
    for (const { variant, kind } of extraPasses) {
      if (timeLeft() < 2000) break;
      try {
        const buf = await preprocess(imagePathOrBuffer, deg, variant);
        const text = await ocrOnce(buf, Math.min(perPassMs, timeLeft()), kind);
        if (text && text.trim()) {
          texts.push(text);
          passes.push(`${variant}/${kind}`);
        }
      } catch (_) { /* skip a failed pass */ }
      const merged = pack(texts.join('\n'), side, deg, passes.slice());
      if (isStrongRead(merged, side, merged.rawText, expectedCnic)) return merged;
    }

    const merged = pack(texts.join('\n'), side, deg, passes);
    // A hosted read that ran out of time without a verdict is not trustworthy
    // enough to reject a real user — mark it degraded.
    if (SERVERLESS && !merged.isCnic) merged.degraded = true;
    return merged;
  } catch (err) {
    return {
      ok: false, degraded: SERVERLESS, isCnic: false, confidence: 0, error: err.message, rawText: '',
      signals: { hasCnicNumber: false, matchedKeywords: [], wordCount: 0 },
    };
  }
}

module.exports = { detectCnic, analyzeText, matchCnicData, extractCnicNumber, extractName, extractDates };
