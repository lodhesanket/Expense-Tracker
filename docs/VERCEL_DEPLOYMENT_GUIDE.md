# Deploy Expense Tracker to Vercel

This guide covers deploying the current Vite app and its Vercel API foundation.
Important: the app screens still use local authentication and SQLite. Deploying this
code does **not** yet move existing phone data to Neon or make the screens use cloud
authentication. Keep exporting local backups until the client migration is finished.

## What goes to Vercel

Connect the GitHub repository to Vercel; do not upload individual files manually.
Vercel checks out the repository, installs dependencies from `package-lock.json`,
builds the Vite app, and deploys the Node API functions.

The relevant source is:

- `src/`, `public/`, `index.html`, `vite.config.ts`, and the TypeScript configuration
  for the web app.
- `api/` for the Vercel API routes.
- `server/` for shared server-only code used by those routes.
- `database/migrations/0001_cloud_schema.sql` for the Neon schema. Run this SQL in
  Neon; Vercel does not run it automatically.
- `package.json` and `package-lock.json` for the application and server dependencies.

You do not need to upload `node_modules/` or `dist/`; Vercel installs and builds them.
The Android project and `android/app/build/outputs/apk/debug/app-debug.apk` are not
used by the Vercel website deployment. The APK can remain in Git for Android sharing,
but Vercel does not publish it as part of the web app.

## Before starting

You need:

1. The repository pushed to GitHub. Vercel deploys committed code, not uncommitted
   files on your computer.
2. A Vercel account and access to the GitHub repository.
3. A Neon PostgreSQL database, either connected through Vercel Marketplace or an
   existing Neon project.
4. SMTP server details from your email provider. Do not put SMTP passwords, database
   URLs, or other secrets in Git or in this document.

## Step 1: Import the repository

1. In Vercel, choose **Add New Project** and import the Expense Tracker GitHub repo.
2. Set the **Root Directory** to the repository root, where `package.json` is located.
3. Let Vercel detect the Vite framework. Check these build settings:
   - Install command: `npm install`
   - Build command: `npm run build`
   - Output directory: `dist`
4. Leave the root `api/` directory included. It contains the Node.js API functions.
5. Deploy once to create the Vercel project and its default `*.vercel.app` domain.

The initial deployment can build without production environment variables. API routes
that need Neon or SMTP will not work until those variables are configured.

## Step 2: Connect Neon PostgreSQL

### Recommended: install Neon from Vercel Marketplace

1. Open the Vercel project and add the **Neon Postgres** integration from the Vercel
   Marketplace.
2. Create or connect a Neon project and connect it to this Vercel project.
   If setup offers optional Neon Auth, leave it disabled; this repository has its own
   email/password API.
3. Confirm that Vercel receives a `DATABASE_URL` environment variable for Production.
   If Vercel does not add it automatically, copy the **pooled** connection string from
   Neon and add it manually as `DATABASE_URL`.

If you already have Neon, use its existing project and add its pooled connection string
to the Vercel project instead of creating another database. Keep the database region
close to the Vercel Function region.

### Apply the database schema

1. Open the Neon SQL Editor for the correct production database/branch.
2. Open `database/migrations/0001_cloud_schema.sql` from this repository.
3. Run the entire file once.
4. Confirm the users, sessions, categories, expenses, income, budgets, shopping,
   tiffin, notes, token, and audit tables exist.

The migration creates tables and indexes; it does not import data from the phone.
Do not delete or reset the current SQLite database.

## Step 3: Add Vercel environment variables

In Vercel, open **Project Settings → Environment Variables**. Add the values for the
Production environment. Changes to environment variables take effect on a new
deployment, so redeploy after changing them.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string. Keep it server-side. |
| `APP_BASE_URL` | Your production app origin, such as `https://your-project.vercel.app`, with no trailing slash. |
| `APP_ORIGINS` | Comma-separated exact origins allowed to call the API. Example: `https://your-project.vercel.app,https://localhost,capacitor://localhost`. Do not include paths. |
| `INITIAL_ADMIN_EMAIL` | The email address that should receive the first admin role after email verification. Set before that account verifies. |
| `SMTP_HOST` | Hostname supplied by your SMTP provider. |
| `SMTP_PORT` | Usually `465` or `587`, according to your provider. |
| `SMTP_SECURE` | `true` for implicit TLS; use `false` for STARTTLS on port 587. Port 465 is treated as secure automatically. |
| `SMTP_USER` | SMTP username. |
| `SMTP_PASS` | SMTP password or provider app password. This is a secret. |
| `SMTP_FROM` | Approved sender address, optionally with a display name, such as `Expense Tracker <you@example.com>`. |

Use the actual assigned Vercel domain in `APP_BASE_URL` and `APP_ORIGINS`. If you add
a custom domain later, add its exact `https://` origin to `APP_ORIGINS` and update
`APP_BASE_URL`, then redeploy.

Set `INITIAL_ADMIN_EMAIL` before creating accounts. Public registration creates
regular users; the matching address becomes the first admin only after its owner
verifies that email. Never put an admin role or SMTP credential in client-side Vite
variables.

For Preview deployments, use a separate Neon branch/database where possible. Do not
point previews at production data just to make preview builds work.

## Step 4: Protect public auth endpoints

Self-registration and password-reset routes can send email. Before sharing the URL:

1. Configure Vercel Firewall or an equivalent rate-limit rule for
   `/api/auth/register`, `/api/auth/login`, and `/api/auth/forgot-password`.
2. Review Vercel Function logs after test requests.
3. Keep `APP_ORIGINS` limited to the deployed app and the required Capacitor origins.
4. Use a strong SMTP app password and rotate it if it is ever exposed.

The application currently stores SMTP and database credentials only in Vercel
environment variables. Never add real values to `.env.example`, source files, commits,
or chat messages.

## Step 5: Redeploy and check the API

After adding the environment variables and applying the Neon migration:

1. Open **Deployments** in Vercel and redeploy the latest commit to Production.
2. Visit `https://your-project.vercel.app/api/auth/me` while signed out. A `401`
   response saying sign-in is required is expected; it confirms the function is
   responding.
3. Register a test account through `POST /api/auth/register`, then verify the message
   arrives and its link opens successfully.
4. Sign in through `POST /api/auth/login`. The response should set an HTTP-only
   session cookie.
5. With that cookie, `GET /api/auth/me` should return the email and role.
6. Verify that the configured admin email receives `admin` after verification, and
   that a normal account remains `user`.
7. Test logout, password reset, and `GET /api/admin/users` with both roles. A normal
   user must receive `403` from the admin endpoint.

For a quick API smoke test from Windows PowerShell, replace the domain and test email.
Use a temporary test password rather than your SMTP or Neon password:

```powershell
$base = 'https://your-project.vercel.app'
curl.exe -i "$base/api/auth/me"

$registration = @{
  email = 'your-test-email@example.com'
  password = 'Replace-this-with-a-temporary-test-password'
} | ConvertTo-Json
Invoke-RestMethod -Uri "$base/api/auth/register" -Method Post `
  -ContentType 'application/json' -Body $registration
```

After clicking the verification link in the mailbox, test login and the session using
one PowerShell web session:

```powershell
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$login = @{
  email = 'your-test-email@example.com'
  password = 'Replace-this-with-a-temporary-test-password'
} | ConvertTo-Json
Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post `
  -ContentType 'application/json' -Body $login -WebSession $session
Invoke-RestMethod -Uri "$base/api/auth/me" -Method Get -WebSession $session
```

The first request to `/api/auth/me` should fail with `401` because it is
unauthenticated; that is expected.

Available routes:

- `POST /api/auth/register`
- `GET /api/auth/verify-email?token=...`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/change-password`
- `GET` and `PATCH /api/admin/users`

The current React login screen is not connected to these endpoints yet, so these checks
are API checks only. The app will continue to show its existing local login and local
data until the next migration phases connect the client.

## Step 6: Confirm what is not migrated yet

The current deployment provides the static Vite app and auth API foundations. It does
not yet:

- Replace the app's local login with cloud sign-up/sign-in.
- Read or write expenses, income, budgets, shopping items, tiffin records, or notes
  through Neon.
- Give admins a screen to manage or inspect all users' financial records.
- Transfer data already saved in SQLite on the phone.
- Send backup JSON directly through SMTP; the current backup action still opens a
  native email draft.

These are later implementation phases. Before switching to cloud-only data, the app
needs authenticated user-scoped data APIs, admin authorization for cross-user access,
and a tested one-time SQLite migration that verifies record counts and keeps the local
copy until the cloud copy is confirmed.

## Troubleshooting

- **Build fails:** check Vercel build logs; confirm the root directory contains
  `package.json` and `package-lock.json`, and use `npm run build` with `dist`.
- **API returns 500:** confirm `DATABASE_URL` and SMTP variables are present in the
  correct Vercel environment, and verify the SQL migration ran against that database.
- **API returns 403:** check that the browser or Capacitor origin exactly matches an
  entry in `APP_ORIGINS` (scheme and hostname matter; no path).
- **Verification link is wrong:** set `APP_BASE_URL` to the deployed HTTPS origin with
  no trailing slash, then redeploy.
- **Email is not sent:** verify the SMTP host, port, TLS mode, username, password, and
  provider-approved sender address in Vercel. Check Function logs without logging
  message bodies or credentials.
- **Database connection fails:** use Neon's pooled connection string and confirm the
  Neon project/branch is active.

## Official references

- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js)
- [Neon and Vercel integration options](https://neon.com/docs/guides/vercel-overview)
- [Neon Vercel-managed integration walkthrough](https://neon.com/docs/guides/vercel-managed-integration)
