# Expense Tracker - Project Summary

## Overview

Expense Tracker is an Android-focused personal finance app built with React, TypeScript, Vite, Capacitor, and SQLite. The current app screens still use on-device data; a separate Vercel and Neon backend foundation is being prepared for the cloud migration.

The app is packaged as an Android application and is styled for mobile use with safe-area support, large tap targets, an offline bundled font, and a wine-themed visual system.

## Main Features

### Authentication

- Local username and password login.
- Demo credentials are available in development/demo mode.
- Passwords are salted and hashed with the Web Crypto SHA-256 API; plaintext passwords are never stored.
- Sessions can be remembered for 30 days or kept for the current browser tab.
- Login, password setup, password update, session validation, and logout are implemented.
- Protected routes redirect unauthenticated users to the login screen.
- Account settings allow the signed-in user to change passwords and log out.
- Cloud authentication API foundations are documented below but are not yet connected to the app screens.

### Expense Management

- Add an expense with amount, note, category, date, time, and optional details.
- Edit existing expenses.
- Soft delete expenses by setting `deleted_at`; expense rows are not physically deleted.
- Undo a deleted expense for six seconds.
- Validate amounts and notes before saving.
- Add expenses directly from the shopping list or tiffin tracker.
- Store all money amounts in whole paise and convert to rupees only for display.
- Format currency with Indian locale formatting.

### Home Dashboard

- Month, 2-month, 3-month, and all-time financial views.
- Month and date navigation with disabled future-month navigation.
- Income, spending, and savings summary cards.
- Monthly income entry with upsert support.
- Category spending bars sorted from largest to smallest.
- Daily spending and the user's recent spending overview.
- Budget progress for the selected month.
- Daily tiffin tracking card; Shopping List and Tiffin Tracker are available from the navigation drawer.
- Shimmer loading states, visible errors, count-up animations, bar growth, and reduced-motion support.

### History

- Daily, monthly, and yearly history views.
- Expenses grouped by day with Today and Yesterday labels.
- Day, month, and year navigation.
- Search and filtering for transaction rows.
- Monthly and yearly totals and grouped summaries.
- Edit and delete actions for existing transactions.
- Empty states and visible loading/error handling.

### Reports

- Monthly reports with daily spending chart.
- Yearly reports with monthly breakdown and year navigation.
- Monthly and yearly income-versus-expense comparisons.
- Category donut charts with amounts and percentages.
- Monthly budget management.
- Budget copying from the previous available month.
- Overall and category-level budget limits.
- Visual budget status for under-budget, near-limit, and over-budget conditions.

### Shopping List

- Add, edit, complete, reopen, and delete shopping items.
- Shopping categories and priority levels: High, Medium, and Low.
- Optional expected purchase date and notes.
- Pending and purchased views.
- Shopping summary counts.
- Link a purchased item to an expense.
- Convert a shopping item into a prefilled expense entry.

### Tiffin Tracker

- Track morning, evening, and extra tiffins.
- Separate half-tiffin and full-tiffin entries.
- Configurable half-tiffin and full-tiffin rates.
- Monthly tiffin calendar and summary.
- Totals by meal slot and tiffin type.
- Delete tiffin log entries.
- Convert a monthly tiffin bill or extra tiffin entry into expense prefill data.
- Persist configured rates locally.

### Notes

- Create notes with a title and detailed text.
- View the full note, edit it, and confirm before deleting.
- Search saved notes by title or content.
- Store notes locally in SQLite and include them in backup export and restore.

### Backup and Restore

- Export a versioned JSON backup containing categories, expenses, income, budgets, shopping items, tiffin logs, and notes.
- Include soft-deleted expense rows in exported backups.
- Ask for an email address, save the backup to the Capacitor cache, and open a prefilled email draft with the JSON attached.
- Leave sending to the user in their mail app; the app does not send emails in the background.
- Import JSON files from the device using a file picker.
- Validate backup structure and version before database changes.
- Offer merge mode, which skips duplicate expenses and duplicate income entries.
- Offer replace mode, which replaces existing application data.
- Run database imports in a transaction so a failure makes no partial changes.
- Show imported and skipped entry counts.
- Remind the user to export on the first day of each month.

### Cloud Backend Foundation

- Add Vercel serverless API routes backed by Neon PostgreSQL.
- Create cloud tables for users, sessions, and all current finance and utility data.
- Support email verification, password reset, secure cookie sessions, and user/admin roles.
- Assign the first admin only to the verified address configured by the server.
- Keep SMTP and database credentials in server-side environment variables.
- Use SMTP for account verification and password-reset messages.
- The app still uses local authentication and SQLite; cloud login, data APIs, and migration are future phases.
- See the [Vercel deployment guide](docs/VERCEL_DEPLOYMENT_GUIDE.md) for step-by-step setup.

## Architecture

### Application Structure

- `src/App.tsx` owns authentication, route state, shared month/year anchors, expense prefill state, and data refresh version.
- `src/screens/` contains Login, Home, Add Expense, History, Reports, Shopping List, Tiffin Tracker, and Notes screens.
- `src/components/` contains shared icons, charts, settings, and transaction UI components.
- `src/auth/authService.ts` handles credential and session storage.
- `src/db/database.ts` creates and opens the single shared SQLite connection.
- `src/db/queries.ts` contains typed database operations and domain interfaces.
- `src/db/ranges.ts` contains date range, month range, year range, and currency helpers.
- `src/db/backup.ts` validates backup files and exports/imports through Capacitor plugins.
- `src/index.css` contains the global theme and mobile layout.

### Navigation

- Hash-based protected routes for Home, Add, History, Reports, Shopping, Tiffin, and Login.
- Four-item bottom navigation for Home, Add, History, and Reports.
- A left-side navigation drawer links to all sections, including Notes.
- Settings and logout are available from the drawer; Settings is reserved for backup, import, and account actions.
- Active navigation indicator and selected-screen motion.
- Shared state is preserved while navigating between screens.

### Database

The app uses `@capacitor-community/sqlite` with a database named `expenses`.

Tables include:

- `categories`
- `expenses`
- `income`
- `budgets`
- `shopping_items`
- `tiffin_logs`
- `notes`

Database rules implemented in the project:

- Schema changes are additive with `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`.
- Existing data is not dropped or rebuilt.
- `getDb()` is the only shared database connection entry point.
- Expenses use soft deletion and are skipped from normal summaries with `deleted_at IS NULL`.
- Amounts are stored as integers in paise.
- Database writes show visible success or error feedback.
- Loading and database failures do not fail silently.

## Technology Stack

- React 19
- React DOM 19
- TypeScript
- Vite
- Capacitor 9
- Capacitor Community SQLite
- Capacitor Filesystem
- Capacitor Share
- Framer Motion
- date-fns
- Inter local font files

## Mobile and UI Implementation

- Wine primary colour and blush/neutral mobile theme.
- Fixed header areas and bottom navigation.
- Android status bar styling.
- Android edge-safe layout support.
- Minimum 44-pixel tap targets for primary actions.
- Framer Motion screen transitions and press feedback.
- Shared-layout bottom navigation indicator.
- Reduced-motion support through `MotionConfig` and `useReducedMotion`.
- Skeleton loading states instead of plain loading text.
- Snackbar undo, modal sheets, animated charts, and staggered row transitions.

## Build and Android Packaging

- Vite builds the web application into `dist`.
- Capacitor sync copies the web build and plugins into the Android project.
- The Android app ID is `com.sanket.expensetracker`.
- The Android app name is `Expense Tracker`.
- Capacitor Android configuration and Gradle build files are included.
- The project uses an app icon and splash assets.

## Available Commands

- `npm run dev` - start the Vite development server.
- `npm run build` - type-check and build the web application.
- `npm run lint` - run ESLint.
- `npm run preview` - preview the production build.
- `npx cap sync android` - synchronize web assets and Capacitor plugins with Android.
- `cd android && .\gradlew assembleDebug` - build a debug Android APK.
