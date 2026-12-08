// Seeds the OPD (appointment) doctors: two doctors for each of the eight
// chronic conditions SehatLine supports, 16 in total. Patients book these
// doctors from "Book Appointment" and can search them by disease.
//
// Run automatically by the main seed, or standalone: node seed/seed-doctors.js

const mongoose = require('mongoose');
const env = require('../src/config/env');
const Doctor = require('../src/modules/patient/models/Doctor');

const MORNING = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'];
const LATE = ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30'];

// keywords: extra words a patient might type when searching (Urdu/English).
const DOCTORS = [
  // Heart disease - Cardiology
  { doctorId: 'cardio_1', name: 'Dr. Ahmed Hassan', specialization: 'Interventional Cardiologist', department: 'cardiology', room: 'C-101',
    experienceYears: 15, qualifications: 'MBBS, FCPS (Cardiology)', conditions: ['Heart Disease'],
    keywords: ['heart', 'cardiac', 'chest pain', 'dil'], availableDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: MORNING },
  { doctorId: 'cardio_2', name: 'Dr. Fatima Noor', specialization: 'Clinical Cardiologist', department: 'cardiology', room: 'C-102',
    experienceYears: 12, qualifications: 'MBBS, MRCP (UK)', conditions: ['Heart Disease'],
    keywords: ['heart', 'cardiac', 'palpitations', 'dil'], availableDays: ['Mon', 'Wed', 'Fri', 'Sat'], slots: LATE },

  // Hypertension - Cardiology (hypertension clinic)
  { doctorId: 'opd_htn_1', name: 'Dr. Usman Riaz', specialization: 'Hypertension Specialist', department: 'cardiology', room: 'C-103',
    experienceYears: 14, qualifications: 'MBBS, FCPS (Medicine)', conditions: ['Hypertension'],
    keywords: ['blood pressure', 'bp', 'high bp', 'hypertension'], availableDays: ['Mon', 'Tue', 'Thu', 'Sat'], slots: MORNING },
  { doctorId: 'opd_htn_2', name: 'Dr. Ayesha Tariq', specialization: 'Consultant Physician (Hypertension)', department: 'cardiology', room: 'C-104',
    experienceYears: 10, qualifications: 'MBBS, FCPS (Medicine)', conditions: ['Hypertension'],
    keywords: ['blood pressure', 'bp', 'high bp', 'hypertension'], availableDays: ['Tue', 'Wed', 'Fri'], slots: LATE, bookingEnd: '15:00' },

  // Diabetes - Endocrinology
  { doctorId: 'opd_diab_1', name: 'Dr. Muhammad Khan', specialization: 'Diabetologist', department: 'endocrinology', room: 'E-201',
    experienceYears: 16, qualifications: 'MBBS, FCPS (Endocrinology)', conditions: ['Diabetes'],
    keywords: ['sugar', 'diabetes', 'insulin', 'glucose'], availableDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: MORNING },
  { doctorId: 'opd_diab_2', name: 'Dr. Sana Javed', specialization: 'Endocrinologist (Diabetes)', department: 'endocrinology', room: 'E-202',
    experienceYears: 9, qualifications: 'MBBS, MRCP (Endocrinology)', conditions: ['Diabetes'],
    keywords: ['sugar', 'diabetes', 'insulin', 'glucose'], availableDays: ['Mon', 'Wed', 'Sat'], slots: LATE },

  // Thyroid disorder - Endocrinology
  { doctorId: 'opd_thy_1', name: 'Dr. Hira Siddiqui', specialization: 'Thyroid Specialist', department: 'endocrinology', room: 'E-203',
    experienceYears: 11, qualifications: 'MBBS, FCPS (Endocrinology)', conditions: ['Thyroid Disorder'],
    keywords: ['thyroid', 'goitre', 'hormone'], availableDays: ['Tue', 'Thu', 'Sat'], slots: MORNING },
  { doctorId: 'opd_thy_2', name: 'Dr. Kamran Aziz', specialization: 'Endocrinologist (Thyroid)', department: 'endocrinology', room: 'E-204',
    experienceYears: 13, qualifications: 'MBBS, FCPS (Endocrinology)', conditions: ['Thyroid Disorder'],
    keywords: ['thyroid', 'goitre', 'hormone'], availableDays: ['Mon', 'Wed', 'Fri'], slots: LATE },

  // Asthma - Pulmonology
  { doctorId: 'opd_asthma_1', name: 'Dr. Fatima Ali', specialization: 'Pulmonologist (Asthma)', department: 'pulmonology', room: 'P-301',
    experienceYears: 12, qualifications: 'MBBS, FCPS (Pulmonology)', conditions: ['Asthma'],
    keywords: ['asthma', 'breathing', 'wheezing', 'inhaler', 'saans'], availableDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: MORNING },
  { doctorId: 'opd_asthma_2', name: 'Dr. Imran Qureshi', specialization: 'Chest Specialist', department: 'pulmonology', room: 'P-302',
    experienceYears: 17, qualifications: 'MBBS, FCPS (Pulmonology)', conditions: ['Asthma'],
    keywords: ['asthma', 'breathing', 'wheezing', 'inhaler', 'saans'], availableDays: ['Tue', 'Thu', 'Sat'], slots: LATE },

  // COPD - Pulmonology
  { doctorId: 'opd_copd_1', name: 'Dr. Naveed Akhtar', specialization: 'Pulmonologist (COPD)', department: 'pulmonology', room: 'P-303',
    experienceYears: 15, qualifications: 'MBBS, FCPS (Pulmonology)', conditions: ['COPD'],
    keywords: ['copd', 'lungs', 'breathing', 'chronic cough', 'saans'], availableDays: ['Mon', 'Wed', 'Fri'], slots: MORNING },
  { doctorId: 'opd_copd_2', name: 'Dr. Maryam Shah', specialization: 'Respiratory Physician', department: 'pulmonology', room: 'P-304',
    experienceYears: 8, qualifications: 'MBBS, MRCP (Respiratory)', conditions: ['COPD'],
    keywords: ['copd', 'lungs', 'breathing', 'chronic cough', 'saans'], availableDays: ['Tue', 'Thu', 'Sat'], slots: LATE },

  // Kidney disease - Nephrology
  { doctorId: 'opd_kidney_1', name: 'Dr. Bilal Raza', specialization: 'Nephrologist', department: 'nephrology', room: 'N-401',
    experienceYears: 14, qualifications: 'MBBS, FCPS (Nephrology)', conditions: ['Kidney Disease'],
    keywords: ['kidney', 'renal', 'dialysis', 'gurda'], availableDays: ['Mon', 'Tue', 'Wed', 'Thu'], slots: MORNING },
  { doctorId: 'opd_kidney_2', name: 'Dr. Zara Hussain', specialization: 'Consultant Nephrologist', department: 'nephrology', room: 'N-402',
    experienceYears: 10, qualifications: 'MBBS, FCPS (Nephrology)', conditions: ['Kidney Disease'],
    keywords: ['kidney', 'renal', 'dialysis', 'gurda'], availableDays: ['Wed', 'Fri', 'Sat'], slots: LATE },

  // Arthritis - Rheumatology
  { doctorId: 'opd_arth_1', name: 'Dr. Ayesha Malik', specialization: 'Rheumatologist', department: 'rheumatology', room: 'R-501',
    experienceYears: 13, qualifications: 'MBBS, FCPS (Rheumatology)', conditions: ['Arthritis'],
    keywords: ['arthritis', 'joint pain', 'joints', 'knee', 'jor'], availableDays: ['Mon', 'Tue', 'Thu', 'Fri'], slots: MORNING },
  { doctorId: 'opd_arth_2', name: 'Dr. Hamza Farooq', specialization: 'Consultant Rheumatologist', department: 'rheumatology', room: 'R-502',
    experienceYears: 9, qualifications: 'MBBS, MRCP (Rheumatology)', conditions: ['Arthritis'],
    keywords: ['arthritis', 'joint pain', 'joints', 'knee', 'jor'], availableDays: ['Mon', 'Wed', 'Sat'], slots: LATE },
];

const RETIRED_IDS = ['cardio_3', 'cardio_4', 'cardio_5'];

async function seedDoctors() {
  for (const d of DOCTORS) {
    await Doctor.updateOne(
      { doctorId: d.doctorId },
      { $set: { ...d, category: 'opd', active: true } },
      { upsert: true }
    );
  }
  // Earlier demo cardiology doctors are replaced by the list above.
  await Doctor.updateMany({ doctorId: { $in: RETIRED_IDS } }, { $set: { active: false } });
  return DOCTORS.length;
}

// Called on every server start. Adds any of the 16 OPD doctors that are
// missing (and their login accounts) without touching existing rows, so
// availability or profile changes made in the app are never overwritten.
async function ensureOpdDoctors() {
  const User = require('../src/modules/auth/models/User');
  let added = 0;
  for (const d of DOCTORS) {
    const existing = await Doctor.findOne({ doctorId: d.doctorId }).lean();
    if (!existing) {
      await Doctor.create({ ...d, category: 'opd', active: true });
      added += 1;
    } else if (!existing.conditions?.length || !existing.keywords?.length) {
      await Doctor.updateOne({ doctorId: d.doctorId }, { $set: { conditions: d.conditions, keywords: d.keywords, category: 'opd' } });
    }
    const email = `${d.doctorId.replace(/_/g, '.')}@sehatline.pk`;
    const hasLogin = await User.exists({ $or: [{ doctorId: d.doctorId }, { email }] });
    if (!hasLogin) {
      await User.create({
        email, password: 'doctor@123', name: d.name, role: 'doctor', doctorId: d.doctorId,
        specialization: d.specialization, department: d.department, isVerified: true, accountStatus: 'active',
      });
    }
  }
  await Doctor.updateMany({ doctorId: { $in: RETIRED_IDS } }, { $set: { active: false } });
  return added;
}

// One-time schedule updates for doctors already in the database. Runs at
// startup; each update is applied once (tracked by scheduleVersion), so hours a
// doctor later sets from the portal are never overwritten.
const SCHEDULE_VERSION = 2;
async function applyScheduleUpdates() {
  const pending = await Doctor.find({ scheduleVersion: { $lt: SCHEDULE_VERSION } });
  for (const doc of pending) {
    // Dr. Ayesha Tariq takes bookings until 3:00 PM.
    if (doc.doctorId === 'opd_htn_2') {
      if (doc.availabilityDetail?.length) {
        doc.availabilityDetail = doc.availabilityDetail.map((d) => (d && d.available ? { ...d, end: '15:00' } : d));
        doc.markModified('availabilityDetail');
      } else {
        doc.bookingEnd = '15:00';
      }
    }
    doc.scheduleVersion = SCHEDULE_VERSION;
    await doc.save();
  }
  return pending.length;
}

if (require.main === module) {
  (async () => {
    await mongoose.connect(env.mongoUri);
    const n = await seedDoctors();
    console.log(`\x1b[32mSeeded ${n} OPD doctors (2 per condition)\x1b[0m`);
    await mongoose.disconnect();
    process.exit(0);
  })();
}

module.exports = { seedDoctors, ensureOpdDoctors, applyScheduleUpdates, DOCTORS };
