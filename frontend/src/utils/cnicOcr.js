// On-device text recognition for the CNIC front.
//
// Uses expo-text-extractor: Google ML Kit on Android, Apple Vision on iOS.
// Both run on the phone — fast, offline, and nothing heavy on the server.
//
// It is a native module, so it exists only in real builds (APK / dev client),
// not in Expo Go. There `readCardText` returns null and the backend keeps the
// photo for a manual check instead.

let extractor = null;
try {
  // eslint-disable-next-line global-require
  const mod = require('expo-text-extractor');
  if (mod?.isSupported) extractor = mod;
} catch (e) {
  extractor = null;   // Expo Go / module not linked
}

export const isOnDeviceOcrAvailable = () => !!extractor;

// Returns the recognised text (one line per entry joined with "\n"), or null
// when on-device OCR is unavailable or fails.
export async function readCardText(uri) {
  if (!extractor || !uri) return null;
  try {
    const lines = await extractor.extractTextFromImage(uri);
    const text = (Array.isArray(lines) ? lines : [String(lines || '')])
      .map((l) => String(l).trim())
      .filter(Boolean)
      .join('\n');
    return text || null;
  } catch (e) {
    return null;
  }
}
