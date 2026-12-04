// Measured consultation pace.
//
// Instead of a fixed "10 minutes per patient", the queue uses how long doctors
// ACTUALLY take: the time from "started consultation" to the next stage change,
// averaged over recent tokens. Cached for 5 minutes so the estimate tunes
// itself without hammering the database.

const Token = require('../models/Token');

const SERVICE_MIN = { chronic_opd: 6, pharmacy: 6, laboratory: 12, opd: 10 };

const _svcCache = {};
async function measureServiceMin(department, fallback) {
  const recent = await Token.find({ 'history.note': /started consultation/i })
    .sort({ updatedAt: -1 }).limit(120).select('history').lean();
  const durations = [];
  for (const t of recent) {
    const h = t.history || [];
    const i = h.findIndex((e) => /started consultation/i.test(e.note || ''));
    if (i >= 0 && h[i + 1]) {
      const mins = (new Date(h[i + 1].at) - new Date(h[i].at)) / 60000;
      if (mins > 0.3 && mins < 90) durations.push(mins);
    }
  }
  if (!durations.length) return fallback;
  const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
  return Math.max(1, Math.round(avg * 10) / 10);
}
async function getServiceMin(department) {
  const fallback = SERVICE_MIN[department] || 6;
  if (department !== 'chronic_opd') return fallback; // only the OPD is measured today
  const c = _svcCache[department];
  if (c && Date.now() - c.at < 5 * 60 * 1000) return c.val;
  let val = fallback;
  try { val = await measureServiceMin(department, fallback); } catch (e) { /* keep fallback */ }
  _svcCache[department] = { val, at: Date.now() };
  return val;
}


// Minutes per patient for an OPD (appointment) doctor: the measured doctor
// pace, or 10 minutes until enough consultations have been recorded.
async function getConsultMin() {
  const c = _svcCache.opd;
  if (c && Date.now() - c.at < 5 * 60 * 1000) return c.val;
  let val = SERVICE_MIN.opd;
  try { val = await measureServiceMin('chronic_opd', SERVICE_MIN.opd); } catch (e) { /* keep fallback */ }
  _svcCache.opd = { val, at: Date.now() };
  return val;
}

module.exports = { getServiceMin, getConsultMin, SERVICE_MIN };
