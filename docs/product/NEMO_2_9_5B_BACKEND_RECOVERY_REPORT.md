# Nemo 2.9.5B — Render Backend Recovery & APK Connectivity Report

**Date:** 2026-12-19  
**Backend URL:** `https://nemo-nha3.onrender.com`  
**Deployed Commit:** `d5df6a4` (repository `origin/master`)  
**Scope:** Backend recovery verification and APK connectivity status (no secrets or connection strings included).

---

## 1. Phase 1 & 2 — Diagnosis & Recovery Status

- **Prior Failures:**
  1. `ENETUNREACH` (IPv6): Supabase Direct Connection resolved to IPv6, unsupported on Render Free Web Services.
  2. `28P01` (`password authentication failed for user "postgres"`): Required the Supabase Session Pooler URI with `postgres.<project-ref>` and the Supabase database password.
- **Current Status:** **Resolved on Render.** No additional backend code change was required.
- **Database Pool & SSL ([pool.ts](file:///c:/Projects/Nemo/backend/src/db/pool.ts)):** Uses `pg.Pool` with `ssl: { rejectUnauthorized: false }` for non-local hosts and `SELECT 1` in `checkDatabaseHealth`.

---

## 2. Phase 3 — Live Deployment Verification

### `GET https://nemo-nha3.onrender.com/health`
- **HTTP Status:** `200` (31s including Render free-tier cold start)
- **Response Body:**
  ```json
  {
    "status": "ok",
    "service": "nemo-backend",
    "database": { "ok": true, "latencyMs": 215 },
    "graphStateVersion": "2026-12-17.v1",
    "sharedDomainCheck": { "inrMinorSample": 100 },
    "correlationId": "5c843fc8-e9e3-44df-869a-103043da732c"
  }
  ```
- **Assessment:** HTTP `200` with `database.ok === true` confirms live PostgreSQL connectivity (not merely process liveness).

### `POST https://nemo-nha3.onrender.com/v1/agent/turn` (Unauthenticated)
- **HTTP Status:** `401` (18s)
- **Response Body:**
  ```json
  {
    "error": "Unauthorized",
    "correlationId": "f7830485-dfe4-4e57-94b5-6a1821a7fa0b"
  }
  ```
- **Assessment:** Authentication boundary rejects unauthenticated requests as expected.

---

## 3. Phase 4 — Android APK Connectivity Status

- **Bundled Backend URL (`.env`):** `Scheme=https`, `Host=nemo-nha3.onrender.com`, `Port=443` — matches the live Render deployment. No APK rebuild required.
- **Device:** `emulator-5554` (`device`) attached with the latest `app-release.apk` installed.
- **Checklist:**
  - Backend `/health` & DB connectivity (`ok: true`): **PASS**
  - Unauthenticated `/v1/agent/turn` (`401`): **PASS**
  - Authenticated typed Nemo message → backend response & persistence: **Not tested in this run** (requires interactive sign-in on device/emulator).
  - Microphone permission & native recording (`expo-audio`): **Not tested in this run** (requires physical/emulated mic input).
  - Voice transcription (`transcribe-audio` Edge Function): **Not tested in this run**.
  - Reviewed voice transcript → `/v1/agent/turn`: **Not tested in this run**.

---

## 4. Unresolved Risks & Evidence Limitations

- Render Free Web Service spins down after inactivity; cold-start requests can take 20–50+ seconds (as observed: 31s on `/health`).
- Note that `backend/src/index.ts` initiates `checkpointerPromise` asynchronously without a top-level `.catch(...)`; if DB credentials ever regress, Node exits on unhandled rejection and Render restarts the instance (fail-closed behavior).
- Authenticated on-device typed and voice end-to-end tests should be executed manually on the phone/emulator now that Render is live.
