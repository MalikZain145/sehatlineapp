// Deletes every PATIENT account and all of its records (tokens, appointments,
// vitals, prescriptions, lab reports, orders, notifications, feedback,
// sessions...). Doctor, admin, laboratory and pharmacy accounts, doctors'
// schedules, medicines, lab tests and announcements are kept.
//
//   npm run delete-patients            → shows what would be deleted
//   npm run delete-patients -- --yes   → deletes it (cannot be undone)

const mongoose = require('mongoose');
const env = require('../src/config/env');

const User = require('../src/modules/auth/models/User');
const Session = require('../src/modules/auth/models/Session');
const PasswordReset = require('../src/modules/auth/models/PasswordReset');
const Report = require('../src/modules/admin/models/Report');
const Appointment = require('../src/modules/patient/models/Appointment');
const BloodRequest = require('../src/modules/patient/models/BloodRequest');
const DoctorFeedback = require('../src/modules/patient/models/DoctorFeedback');
const Feedback = require('../src/modules/patient/models/Feedback');
const LabReport = require('../src/modules/patient/models/LabReport');
const MedReminderLog = require('../src/modules/patient/models/MedReminderLog');
const MedicineDonation = require('../src/modules/patient/models/MedicineDonation');
const Notification = require('../src/modules/patient/models/Notification');
const Order = require('../src/modules/patient/models/Order');
const Prescription = require('../src/modules/patient/models/Prescription');
const Token = require('../src/modules/patient/models/Token');
const Vital = require('../src/modules/patient/models/Vital');
const LoanPrescription = require('../src/modules/pharmacy/models/LoanPrescription');

async function run() {
  const confirm = process.argv.includes('--yes');
  await mongoose.connect(env.mongoUri);
  console.log(`Connected to database: ${mongoose.connection.name}\n`);

  const patients = await User.find({ role: 'patient' }).select('_id').lean();
  const ids = patients.map((p) => p._id);
  const byUser = { user: { $in: ids } };

  const targets = [
    ['Sessions', Session, byUser],
    ['Password resets', PasswordReset, byUser],
    ['Tokens', Token, byUser],
    ['Appointments', Appointment, byUser],
    ['Vitals', Vital, byUser],
    ['Prescriptions', Prescription, byUser],
    ['Lab reports', LabReport, byUser],
    ['Medicine reminders', MedReminderLog, byUser],
    ['Orders', Order, byUser],
    ['Notifications', Notification, byUser],
    ['Feedback', Feedback, byUser],
    ['Doctor feedback', DoctorFeedback, byUser],
    ['Loan prescriptions', LoanPrescription, byUser],
    ['Blood requests', BloodRequest, { requester: { $in: ids } }],
    ['Medicine donations', MedicineDonation, { $or: [{ donor: { $in: ids } }, { user: { $in: ids } }] }],
    ['Reports to admin', Report, { fromUser: { $in: ids } }],
    ['Patient accounts', User, { _id: { $in: ids } }],
  ];

  for (const [label, Model, filter] of targets) {
    const n = confirm
      ? (await Model.deleteMany(filter)).deletedCount
      : await Model.countDocuments(filter);
    console.log(`  ${label.padEnd(20)} ${n}`);
  }

  console.log(confirm
    ? '\nAll patient data deleted. Staff accounts were kept.'
    : '\nNothing deleted yet. Run again with --yes to delete the records above.');
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
