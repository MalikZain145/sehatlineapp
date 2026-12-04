# SehatLine

Smart OPD queue, appointment and hospital workflow system for CDA Hospital,
Islamabad. One mobile app with five portals: **Patient, Doctor, Pharmacy,
Laboratory and Admin**.

## Project structure

```
SehatLine/
├── frontend/          Expo (React Native, SDK 54) mobile app
│   ├── App.js
│   ├── app.json       app name, version, icons, permissions
│   ├── eas.json       EAS build profiles (APK / app bundle)
│   └── src/
│       ├── config/        API base URL (api.config.js)
│       ├── components/    shared UI (headers, prompts, drawer, QR scanner)
│       ├── context/       session and theme
│       ├── navigation/    root navigator
│       ├── services/      API client, socket, notifications
│       └── modules/
│           ├── auth/        login, signup (CNIC QR scan), password reset
│           ├── patient/     tokens, appointments, reports, vitals ...
│           ├── doctor/      queue, consultation, prescriptions
│           ├── pharmacy/    dispensing queue, inventory, requisitions
│           ├── laboratory/  lab queue, test catalog, reports, inventory
│           └── admin/       staff, patients, analytics, system monitor
├── backend/           Node.js + Express + MongoDB API (Socket.IO for live queues)
│   ├── server.js      entry point (HTTP + Socket.IO + daily backup job)
│   ├── seed/          demo data: staff, 16 OPD doctors, chronic doctors,
│   │                  medicines, lab tests
│   └── src/
│       ├── config/        env and database
│       ├── middleware/    auth, roles, security, validation
│       ├── services/      email, push, SMS, DL triage client
│       ├── utils/
│       └── modules/       auth, patient, doctor, pharmacy, laboratory, admin
│                          (each: controllers, models, routes, services)
├── dl-service/        Python deep-learning triage service (FastAPI + PyTorch)
└── render.yaml        Render deployment blueprint for the backend
```

## Run locally

**Backend**

```bash
cd backend
cp .env.example .env        # then set MONGO_URI (MongoDB Atlas) and JWT_SECRET
npm install
npm start                   # http://localhost:5000
```

On first start with an empty database, demo data is seeded automatically.
To seed again at any time: `npm run seed`.

**Mobile app**

```bash
cd frontend
npm install
npx expo start              # scan the QR code with Expo Go
```

The app uses the hosted backend (`https://sehatline-backend.onrender.com`) while
`USE_PRODUCTION = true` in `frontend/src/config/api.config.js`. Set it to
`false` to use a backend running on your own PC.

**DL triage service (optional)**

```bash
cd dl-service
pip install -r requirements.txt
python -m uvicorn server:app --host 127.0.0.1 --port 8000
```

If it is not running, the backend uses the clinical rule score instead.

## Deploy

**Backend (Render)**: push the repository to GitHub, then in Render choose
*New -> Blueprint* and select the repo. `render.yaml` creates the service.
Set `MONGO_URI` in the Render dashboard. Every push to the main branch
redeploys automatically.

**Android APK (EAS)**

```bash
cd frontend
npx eas build -p android --profile preview      # installable APK
npx eas update --branch preview -m "message"     # JS-only update (OTA)
```

OTA updates reach installed APKs with the same app version (`app.json`
`version`). Change the version only together with a new APK build.

## Demo logins

| Role | Email | Password |
|---|---|---|
| Admin | admin@sehatline.com | admin123 |
| Laboratory | laboratory@sehatline.com | laboratory123 |
| Pharmacy | pharmacy@sehatline.com | pharmacy123 |
| OPD doctors | e.g. opd.asthma.1@sehatline.pk, cardio.1@sehatline.pk | doctor@123 |
| Chronic doctors | e.g. chronic.endo@sehatline.pk | doctor@123 |

Patients sign up in the app (CNIC verified by scanning the QR code on the back
of the card). Change all demo passwords before real use.
