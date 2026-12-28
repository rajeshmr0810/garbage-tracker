# CleanWard Cloud Deployment Guide

Your repository is already configured with [render.yaml](file:///D:/new_proj/render.yaml) to deploy **one live Node.js server** (serving React UI + REST API + Socket.IO + Uploads) plus **managed PostgreSQL**.

## Option 1 — Render (1-Click Blueprint)
1. Go to https://dashboard.render.com → **New → Blueprint**.
2. Select your GitHub repository: **`rajeshmr0810/garbage-tracker`**.
3. Render automatically creates:
   - **`cleanward-postgres`** (PostgreSQL 16 database)
   - **`cleanward-garbage-tracker`** (live Node.js server running `db:migrate` on start)
4. In Render **Environment Variables**, optionally add:
   - `RESEND_API_KEY` + `EMAIL_FROM` (free Admin email OTPs)
   - `REDIS_URL` (e.g., from free Upstash Redis)
   - `SMS_PROVIDER` (`twilio` / `fast2sms` / `msg91`) + provider keys
   - `AI_SERVICE_URL` (if hosting `ai-service/` separately)
5. Click **Apply** and share your public `https://*.onrender.com` URL!
   - Resident Portal: `/resident`
   - Driver Portal: `/driver`
   - Admin Portal: `/admin`

## Environment Safety
- **Never commit `.env`** — always set secrets in the cloud dashboard.
- Keep `DEMO_OTP_ENABLED=false` in production.
