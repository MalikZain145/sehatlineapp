# SehatLine Backend

Node.js + Express + MongoDB REST API with Socket.IO for live queues.

```bash
cp .env.example .env    # set MONGO_URI and JWT_SECRET
npm install
npm start               # or: npm run dev (auto-reload)
npm run seed            # (re)seed demo data
npm run delete-patients # delete all patient accounts (add -- --yes)
```

Health check: `GET /api/health`. See the root README for structure and deployment.
