// Doctor schedule — the single place that turns a doctor's working hours into
// bookable appointment slots.
//
// A doctor sets their own hours per day from the doctor portal (stored in
// `availabilityDetail`). Slots are generated from those hours in 15-minute
// steps. Doctors who have never set their hours fall back to their seeded
// days, first slot and booking cut-off.

const SLOT_MIN = 15;
const DEFAULT_START = '09:00';
const DEFAULT_END = '13:00';
const DEFAULT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

const FULL_DAY = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday',
  Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};

const isTime = (t) => /^\d{2}:\d{2}$/.test(String(t || ''));

function toMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
}

function toHHMM(mins) {
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

// Every slot start in [start, end), SLOT_MIN apart.
function slotsBetween(start, end) {
  const s = toMin(start);
  const e = toMin(end);
  if (s == null || e == null || e <= s) return [];
  const out = [];
  for (let t = s; t + SLOT_MIN <= e; t += SLOT_MIN) out.push(toHHMM(t));
  return out;
}

// Is the doctor taking appointments at all? (Doctor's own on/off switch.)
function isAvailable(doctor) {
  return !!doctor && doctor.available !== false && doctor.active !== false;
}

// Working hours of a doctor on a weekday ('Mon'...'Sun'), or null if off.
function dayHours(doctor, weekday) {
  if (!doctor) return { start: DEFAULT_START, end: DEFAULT_END };
  const detail = Array.isArray(doctor.availabilityDetail) ? doctor.availabilityDetail : [];
  if (detail.length) {
    const row = detail.find((d) => d && d.day === FULL_DAY[weekday]);
    if (!row || !row.available || !isTime(row.start) || !isTime(row.end)) return null;
    return { start: row.start, end: row.end };
  }
  const days = doctor.availableDays?.length ? doctor.availableDays : DEFAULT_DAYS;
  if (!days.includes(weekday)) return null;
  const seeded = (doctor.slots || []).filter(isTime).sort();
  const start = seeded[0] || DEFAULT_START;
  const end = isTime(doctor.bookingEnd) ? doctor.bookingEnd : DEFAULT_END;
  return { start, end };
}

// Bookable slots for a doctor on a weekday.
function daySlots(doctor, weekday) {
  const h = dayHours(doctor, weekday);
  return h ? slotsBetween(h.start, h.end) : [];
}

// Short names of the days this doctor works.
function workingDays(doctor) {
  return Object.keys(FULL_DAY).filter((d) => d !== 'Sun' && dayHours(doctor, d));
}

module.exports = {
  SLOT_MIN, DEFAULT_END, FULL_DAY,
  toMin, toHHMM, slotsBetween, isAvailable, dayHours, daySlots, workingDays,
};
