# Nemo Backend — Render Free Web Service Deployment Guide

## 1. Service Configuration (`render.yaml`)

- **Service Type:** Web Service (`node`, `plan: free`)
- **Build Command:** `npm --prefix backend install && npm --prefix backend run build`
- **Start Command:** `npm --prefix backend start`
- **Health Check Path:** `/health`
- **Bind Address & Port:** `0.0.0.0` on Render-injected `PORT` (`backend/src/index.ts`)
- **Graceful Shutdown:** `SIGINT` and `SIGTERM` close the HTTP server and drain `pg.Pool`.

---

## 2. Environment Variables (Names Only)

Configure these in the Render Dashboard (never commit `.env` or secret values):

### Required
- `NODE_ENV` (`production`)
- `SUPABASE_URL` (`https://...`)
- `SUPABASE_ANON_KEY`
- `DATABASE_URL` (`postgresql://...` — Supabase pooler/session connection string)
- `INTERNAL_CRON_SECRET` (minimum 16 characters)

### AI Provider & Optional
- `NEMO_ONBOARDING_PROVIDER` (`gemini` or `groq`, default `gemini`)
- `GEMINI_API_KEY` (required when using `gemini`)
- `GROQ_API_KEY` (required when using `groq`)
- `ALLOWED_ORIGINS` (comma-separated origins for web clients)
- `PG_POOL_MAX` (default `10`), `PG_IDLE_TIMEOUT_MS` (default `30000`), `PG_CONNECT_TIMEOUT_MS` (default `5000`)

---

## 3. Database & Persistence Requirements

- The backend is **stateless apart from PostgreSQL**.
- On startup, `createLangGraphCheckpointer(pool)` runs `PostgresSaver.setup()` to ensure LangGraph checkpoint tables exist.
- `createPgPool` enables `ssl: { rejectUnauthorized: false }` for non-local `DATABASE_URL` hosts.

---

## 4. Render Free-Tier Constraints

- **Inactivity Spin-Down:** Free web services spin down after ~15 minutes of inactivity.
- **Cold-Start Latency:** The first request after spin-down incurs cold-start latency (Node.js boot + `PostgresSaver.setup()` + `SELECT 1`).
- **Resource Limits:** Free instances have limited CPU and 512 MB RAM; keep `PG_POOL_MAX` conservative (e.g. `5`–`10`).
- **Billing:** Upgrading to a paid instance or adding paid Render databases/add-ons incurs charges.

---

## 5. Manual Deployment & Verification Steps

1. Connect the GitHub repository in Render and select **Blueprint** (`render.yaml`) or create a **Web Service** with the build/start commands above.
2. Set the required environment variables in Render.
3. Verify `GET https://<your-service>.onrender.com/health` returns `200`.
4. Update `EXPO_PUBLIC_NEMO_BACKEND_URL` in the mobile `.env` to `https://<your-service>.onrender.com` and rebuild the Android release APK.
