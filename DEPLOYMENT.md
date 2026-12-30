# Vortex Standalone Deployment Guide (Option A — Zero AI Studio Branding)

Hii ni hatua kwa hatua ya kuiweka **Vortex Premium Market** (App + Admin + Server pamoja) kwenye host huru kama **Render (Free $0)** bila nembo ya Google AI Studio.

---

## Hatua ya 1: Weka Code Kwenye GitHub
1. Tumia kitufe cha **GitHub** ndani ya AI Studio kusukuma mradi huu kwenda repository yako ya GitHub.
2. Hakikisha mafaili haya yapo kwenye repo: `render.yaml`, `Dockerfile`, `package.json`, `server.ts`, `firebase-applet-config.json`.

---

## Hatua ya 2: Deploy Kwenye Render (Bure $0, Bila Kadi)
1. Fungua [dashboard.render.com](https://dashboard.render.com) na ingia na **GitHub**.
2. Bofya **New +** → **Blueprint** (au **Web Service** ukichagua repo yako moja kwa moja).
3. Chagua repository yako ya Vortex. `render.yaml` itajaza kila kitu yenyewe:
   - **Plan:** `Free` ($0)
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check:** `/api/health`
4. Bofya **Apply / Create Web Service** — Blueprint itaanza kujenga app mara moja bila kukulazimisha kujaza secrets zote hapo hapo.
5. Ukimaliza kuunda service, fungua **Environment** (kwenye menu ya kushoto ya Render) kisha ongeza **Environment Variables** zile tu unazotumia kutoka AI Studio:
   - `INFINITYPAY_API_KEY` *(muhimu kwa malipo halisi — copy kutoka AI Studio Secrets au InfinityPay Dashboard)*
   - `STORAGE_POOL_JSON` *(muhimu kama unatumia Cloudflare R2 kuhifadhi APK/picha)*
   - `INFINITYPAY_WEBHOOK_SECRET` *(hiari — kama uliiweka kwenye InfinityPay)*
   - `GEMINI_API_KEY` *(hiari — kwa BlizzBot AI pekee)*
   - `FIREBASE_SERVICE_ACCOUNT_JSON` *(hiari — Firebase client config tayari ipo kwenye `firebase-applet-config.json`)*
   - `RESEND_API_KEY` *(hiari — kama unatumia email notifications/OTP)*
   - *(Secrets za `DOWNLOAD_TOKEN_SECRET`, `VIP_RECEIPT_SECRET`, na `ADMIN_OTP_SECRET` zinajitengeneza zenyewe moja kwa moja.)*

---

## Hatua ya 3: Unganisha Domain Yako Mpya (Muhimu!)
Ukishapata link yako mpya (mfano `https://vortex-premium-market.onrender.com`):

1. **Firebase Authorized Domains:**
   - Nenda [Firebase Console](https://console.firebase.google.com) → Project `regal-fulcrum-w4flp` → **Authentication** → **Settings** → **Authorized domains** → **Add domain**.
   - Ongeza domain yako mpya (mfano `vortex-premium-market.onrender.com`).
2. **InfinityPay Webhook URL:**
   - Ingia **InfinityPay Dashboard** → Webhooks → Badilisha URL iwe:
     `https://<domain-yako-mpya>/api/payments/infinitypay/webhook`
3. **Admin Console Link:**
   - Storefront: `https://<domain-yako-mpya>/`
   - Admin Console: `https://<domain-yako-mpya>/vortex-ops-7d91c4e8b2f64a1f`

---

## Kidokezo cha Free Tier (Kuzuia Server Isilale)
Render Free huzima server baada ya dakika 15 bila mtu kuitembelea. Ili iwe macho 24/7 bure:
- Fungua akaunti ya bure kwenye [cron-job.org](https://cron-job.org) na weka job ya kupiga `GET https://<domain-yako-mpya>/api/health` kila **dakika 10**.

---

## Mbadala (Docker: Cloud Run / Railway / Fly.io / VPS)
Mradi pia una `Dockerfile` tayari:
```bash
docker build -t vortex-market .
docker run -p 3000:3000 --env-file .env vortex-market
```
