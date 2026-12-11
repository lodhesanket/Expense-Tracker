# Vercel and Neon backend foundation

For repository upload, deployment, environment setup, and step-by-step verification,
see the [Vercel deployment guide](./VERCEL_DEPLOYMENT_GUIDE.md).

This is the first backend phase. It adds server-side account, session, verification,
password-reset, admin-role, and database foundations. The current app screens still use
local SQLite and local authentication; they are not yet reading or writing cloud data.
Do not treat the cloud database as the active source of truth until the client migration
and data import phases are complete.

## Database

1. Create a Neon PostgreSQL project.
2. Copy its pooled connection string into Vercel as the `DATABASE_URL` environment
   variable. Never commit the connection string.
3. Run [`database/migrations/0001_cloud_schema.sql`](../database/migrations/0001_cloud_schema.sql)
   once in the Neon SQL editor.

The schema includes user-owned categories, expenses, income, budgets, shopping items,
tiffin logs and rates, notes, sessions, verification/reset tokens, and admin audit logs.
Amounts remain integer paise. Existing phone data is not automatically copied by this
schema; a later migration flow must transfer and verify it before cloud-only use.

## Vercel environment

Deploy the repository as a Vercel project. Vercel discovers the API functions under
`api/`. Configure these environment variables in the Vercel project settings:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string |
| `APP_BASE_URL` | HTTPS URL of the deployed app, without a trailing slash |
| `APP_ORIGINS` | Comma-separated allowed origins, including the deployed app and Capacitor origins |
| `INITIAL_ADMIN_EMAIL` | Email address that receives the first admin role after verification |
| `SMTP_HOST` | Custom SMTP server hostname |
| `SMTP_PORT` | SMTP port, commonly `465` or `587` |
| `SMTP_SECURE` | Set to `true` for implicit TLS; port 465 is always treated as secure |
| `SMTP_USER` | SMTP account name |
| `SMTP_PASS` | SMTP password or provider app password |
| `SMTP_FROM` | Approved sender address and optional display name |

For `APP_ORIGINS`, include the production website origin and the Android Capacitor
origins, for example `https://your-project.vercel.app,https://localhost,capacitor://localhost`.
Use the actual Vercel domain for your deployment. Do not include paths in these origins.

Set `INITIAL_ADMIN_EMAIL` before the first account verifies its email. Public sign-up
always creates a regular user; only the configured, verified address can become the
first admin. Users cannot select their own role. The admin role-management endpoint
records role changes in `admin_audit_logs` and prevents demoting the last admin.

SMTP credentials belong only in Vercel environment variables. Email verification and
password reset links are single-use, expire, and are stored as hashes in the database.
The app must never send SMTP credentials or database connection strings.
Before enabling public sign-up, also configure Vercel Firewall or an equivalent
rate-limit rule for `/api/auth/register`, `/api/auth/login`, and
`/api/auth/forgot-password`. Verification resends are limited per account, but
serverless endpoints still need perimeter abuse protection.

## Auth API routes

- `POST /api/auth/register`
- `GET /api/auth/verify-email?token=...`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/change-password`
- `GET /api/admin/users`
- `PATCH /api/admin/users`

Authenticated routes use an HTTP-only, secure, 30-day session cookie. The admin API
checks the role on the server for every request. Browser and Capacitor requests must
come from an origin listed in `APP_ORIGINS`.

## Current phase boundary

The backend endpoints and cloud schema are foundations only. Client-side login,
session hydration, user-specific data APIs, admin data screens, and the one-time SQLite
to PostgreSQL transfer are still required before switching the app to cloud-only data.
Keep the existing local database intact until that transfer is implemented and its
record counts are verified.
