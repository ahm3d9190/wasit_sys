# WASIT ERP — Production Deployment Guide / دليل النشر للإنتاج

> **Single-Process Architecture Notice / تنبيه البنية التشغيلية:**
> WASIT ERP runs as a **single Node.js process** (Express + Vite/static SPA + Baileys WhatsApp socket + Living Supervisor). Do **not** run multiple PM2 cluster instances (`instances: 1`, `exec_mode: "fork"`), because Baileys WhatsApp sessions and in-memory SSE streams require single-process ownership.

---

## 1. Prerequisites / المتطلبات الأساسية

- **Node.js**: `v20.x` or `v22.x` LTS
- **PostgreSQL**: `v15+` or `v16+` (recommended for production persistence; falls back to `storage/store.json` + WAL only when `DATABASE_URL` is unset)
- **PM2**: `npm install -g pm2`
- **Nginx**: Reverse proxy with TLS/HTTPS (Certbot / Let's Encrypt)
- **Disk & Memory**: Minimum 2 vCPU, 2 GB RAM, 20 GB SSD (for PDF/document uploads, WAL, and backups)

---

## 2. Environment Variables / متغيرات البيئة

Create `.env` (or `.env.local` for overrides) in the project root. **Never commit `.env` or `.env.local` to Git.**

| Variable | Required | Description (EN) | الوصف (AR) |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | Must be `production` | يجب أن تكون `production` |
| `PORT` | Yes | HTTP port (default `3000`) | منفذ الخادم (الافتراضي `3000`) |
| `DATABASE_URL` | Prod PG | PostgreSQL connection string (`postgresql://user:pass@host:5432/wasit_erp?sslmode=require`) | رابط اتصال قاعدة بيانات PostgreSQL |
| `SESSION_SECRET` | Yes | 64+ hex chars for AES-256-GCM field encryption & sessions | مفتاح سري بطول 64+ خانة للتشفير والجلسات |
| `JWT_SECRET` | Recommended | Signing key for auth tokens (falls back to `SESSION_SECRET` if configured) | مفتاح توقيع رموز المصادقة |
| `STORAGE_DIR` | Optional | Directory for `secure_vault/`, backups, and local store/WAL | مسار مجلد التخزين والنسخ الاحتياطي |
| `ENFORCE_FRAME_DENY` | Prod | Set `true` to emit `X-Frame-Options: DENY` | تعيين `true` لمنع تضمين النظام في `iframe` |
| `ENABLE_DEMO_ACCOUNTS` | Prod | Must be `false` in production | يجب أن تكون `false` في الإنتاج |
| `FRESH_OFFICE_SETUP` | Optional | `true` only for brand-new office wizard | `true` فقط عند التأسيس الأول للمكتب |
| `GEMINI_API_KEY` | Optional | Google Gemini API key (if AI cloud mode is enabled) | مفتاح Gemini API في حال تفعيل الذكاء السحابي |
| `APP_URL` | Prod | Public HTTPS URL (e.g. `https://erp.example.com`) | الرابط العام للنظام عبر HTTPS |
| `DEV_PORTAL_EMAIL` | Optional | Isolated `/dev-console` email | بريد بوابة المطورين المعزولة |
| `DEV_PORTAL_PASSWORD_HASH` | Optional | `sha256$<saltHex>$<hashHex>` | تجزئة كلمة مرور بوابة المطورين |
| `DEV_VAULT_SECRET` | Optional | Zero-Trust Vault Key for `/dev-console` | مفتاح الخزنة لبوابة المطورين |
| `DEV_MASTER_RECOVERY_KEY` | Optional | Master recovery key for `/dev-console` | مفتاح الاسترداد الرئيسي لبوابة المطورين |
| `WASIT_ALLOW_PG_CLEAN` | Reset only | Must be `true` only when running `reset-production-clean.ts --include-postgres` | يُفعّل فقط مؤقتاً عند تنظيف قاعدة بيانات الإنتاج |

---

## 3. PostgreSQL Setup / إعداد قاعدة بيانات PostgreSQL

### 3.1 Create Database & Least-Privilege User / إنشاء القاعدة والمستخدم

```sql
-- Run as postgres superuser
CREATE USER wasit_app WITH PASSWORD 'REPLACE_WITH_STRONG_RANDOM_PASSWORD';
CREATE DATABASE wasit_erp OWNER wasit_app ENCODING 'UTF8' LC_COLLATE 'C.UTF-8' LC_CTYPE 'C.UTF-8';
GRANT ALL PRIVILEGES ON DATABASE wasit_erp TO wasit_app;
```

### 3.2 Connection String & Fail-Closed Behavior / رابط الاتصال وسلوك الفشل الآمن

Set `DATABASE_URL` in `.env`:

```env
DATABASE_URL="postgresql://wasit_app:REPLACE_WITH_STRONG_RANDOM_PASSWORD@127.0.0.1:5432/wasit_erp"
```

> [!IMPORTANT]
> When `DATABASE_URL` is set, `initializeStorageBackend()` validates PostgreSQL connectivity and runs migrations at startup. If PostgreSQL is unreachable, the server **fails fast** and refuses to start rather than silently falling back to `storage/store.json`.

---

## 4. Database Migrations / ترحيل الجداول

Migrations run automatically and idempotently on server startup via `initializeStorageBackend()`:
- Uses additive `CREATE TABLE IF NOT EXISTS` statements.
- Tracks applied versions in `schema_migrations`.
- Never drops tables or destructively alters existing production data.

---

## 5. Storage Health Verification / فحص صحة التخزين

After starting the server, verify the active storage backend via:

```bash
curl -s -H "Authorization: Bearer <OWNER_OR_GM_TOKEN>" https://erp.example.com/api/system/storage-health
```

- **Access Control**: `OWNER` and `GENERAL_MANAGER` only (`403 Forbidden` for all other roles).
- **Expected Response**:
  - `backend`: `"POSTGRESQL"` (or `"LOCAL_JSON_WAL"` if `DATABASE_URL` is not set)
  - `connected`: `true`
  - `migrationVersion` / `migrationStatus`
  - `counts`: table/collection record counts
  - **Security**: Never exposes connection strings, credentials, or filesystem paths.

---

## 6. Clean Production Initialization / تهيئة بيئة إنتاج نظيفة

Use `scripts/reset-production-clean.ts` to safely inspect and clean verified test-generated artifacts while preserving legitimate data and the `OWNER` account.

### Step 1: Read-Only Dry Run / الفحص التجريبي (بدون تعديل)

```bash
npx tsx scripts/reset-production-clean.ts --dry-run
# Or including PostgreSQL counts:
npx tsx scripts/reset-production-clean.ts --dry-run --include-postgres
```

Review the output carefully:
- Total store records vs. verified test-generated records vs. preserved records
- Ambiguous records (preserved automatically for manual review)
- WAL entry count and byte size
- Owner preservation / bootstrap plan

### Step 2: Confirmed Clean Reset / التنفيذ الفعلي مع النسخ الاحتياطي التلقائي

```bash
# Local JSON + WAL only:
npx tsx scripts/reset-production-clean.ts --confirm-clean-production

# Including PostgreSQL (requires explicit WASIT_ALLOW_PG_CLEAN=true):
WASIT_ALLOW_PG_CLEAN=true npx tsx scripts/reset-production-clean.ts --confirm-clean-production --include-postgres
```

- Automatically creates a verified backup in `storage/backups/pre-clean-<YYYYMMDD-HHmmss>/` with SHA-256 checksums before any mutation.
- Seeds clean baseline defaults: `ROLE_DEFAULT_PERMISSIONS` (7 roles), Arabic WhatsApp templates, slash shortcuts, 5 finance tags (`أتعاب استقدام`, `رسوم تأشيرة`, `تذكرة طيران`, `فحص طبي`, `رسوم مساند`), and AI pilot mode `OBSERVE_ONLY`.

---

## 7. Build & PM2 Deployment / البناء والتشغيل عبر PM2

### 7.1 Build Frontend Assets / بناء الواجهة الأمامية

```bash
npm ci --omit=dev
npm run build
```

### 7.2 PM2 Configuration (`ecosystem.config.cjs`)

```javascript
module.exports = {
  apps: [
    {
      name: "wasit-erp",
      script: "node_modules/.bin/tsx",
      args: "server.ts",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "1500M",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
      error_file: "./logs/pm2-error.log",
      out_file: "./logs/pm2-out.log",
      merge_logs: true,
      time: true,
    },
  ],
};
```

Start & persist across reboots:

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

---

## 8. Backups & Disaster Recovery / النسخ الاحتياطي والاسترداد

### 8.1 Daily PostgreSQL + Vault Backup Script

```bash
#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="/var/backups/wasit-erp/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

# 1. PostgreSQL compressed custom dump
pg_dump "$DATABASE_URL" --format=custom --file="$BACKUP_DIR/wasit_erp.dump"

# 2. WhatsApp Baileys auth & secure vault
tar -czf "$BACKUP_DIR/storage_vault.tar.gz" -C /opt/wasit-erp storage/secure_vault storage/whatsapp_auth 2>/dev/null || true

# 3. Generate SHA-256 checksums
(cd "$BACKUP_DIR" && sha256sum * > SHA256SUMS.txt)
```

### 8.2 Restore Procedure / الاسترداد

```bash
pg_restore --clean --if-exists --dbname="$DATABASE_URL" /var/backups/wasit-erp/<TIMESTAMP>/wasit_erp.dump
```

---

## 9. Nginx Reverse Proxy, HTTPS & SSE / إعداد Nginx و HTTPS و SSE

WASIT ERP uses **Server-Sent Events (SSE)** for real-time updates (`/api/events/stream`, `/api/bot/*` streams). Nginx **must** disable buffering on SSE routes and set long read timeouts.

```nginx
server {
    listen 80;
    server_name erp.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name erp.example.com;

    ssl_certificate     /etc/letsencrypt/live/erp.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/erp.example.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    client_max_body_size 50M;

    # Security headers (complementing Express serverHardening)
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # SSE endpoints: disable buffering & extend timeout
    location ~ ^/api/(events/stream|bot/.*/stream|notifications/stream) {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }

    # Standard API & SPA routes
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

Reload Nginx after testing:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 10. Pre-Launch Verification Checklist / قائمة التحقق قبل الإطلاق

1. `npm run lint` passes with exit code `0`.
2. `npm run build` completes cleanly.
3. `npx tsx scripts/verify-phase10-production.ts` passes all groups (A, B, C).
4. `GET /api/system/storage-health` returns `POSTGRESQL` + `connected: true` for `OWNER` / `GENERAL_MANAGER` and `403` for lower roles.
5. `ENABLE_DEMO_ACCOUNTS=false`, `ENFORCE_FRAME_DENY=true`, and strong `SESSION_SECRET` / `DATABASE_URL` are set.
6. Automated `pg_dump` + vault backup cron job is active and tested.
