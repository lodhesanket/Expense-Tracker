# Expense Tracker: build brief for the remaining phases

## Project state (already working, do not rebuild)
- Folder: D:\Expense-tracker\expense-tracker (Windows, PowerShell)
- Stack: Vite, React, TypeScript, Capacitor (Android), @capacitor-community/sqlite
- Current app screens store data on the phone in SQLite. Vercel and Neon backend foundations are being added, but cloud authentication and data storage are not yet connected to the app.
- Done: SQLite setup (src/db/database.ts), queries (src/db/queries.ts),
  Add expense screen (src/screens/AddExpense.tsx), rose wine styling (src/index.css)
- Existing tables: categories, expenses, income (see src/db/database.ts)
- The user already has real entries saved on the phone

## Hard rules (these come from problems already hit, do not undo them)
1. Never drop or recreate tables. Schema changes must be additive only
   (CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, or ALTER TABLE ADD COLUMN).
   Existing user data must survive every update.
2. Keep getDb() as the single shared promise in src/db/database.ts. Never open
   the database from anywhere else.
3. Money is stored as whole paise (integer). Convert to rupees only for display.
4. Deleting an expense is a soft delete (set deleted_at). Never run DELETE on expenses.
5. Use type-only imports for types, for example: import { type Expense } from '...'
   (the project has verbatimModuleSyntax enabled).
6. Keep cssMinify: false in vite.config.ts (the lightningcss binary is broken on this machine).
7. Do not upgrade or change versions of Capacitor, Vite, React or any existing package.
8. Do not show errors silently. Any failed database call must show a visible message.
9. Comment the code clearly, every function and every non-obvious line.
   Do not use icons, emoji or special symbols inside comments.
10. Avoid em dashes in any text shown in the app.
11. Do not test in the browser. SQLite only works on the device.

## Design
- Colours (CSS variables already in src/index.css):
  wine #8C2F4B, background #FBF4F4, ink #1D1D1B, muted #5E5B55, line #EBDADD
- Font: Inter, bundled with @fontsource/inter (do not load from the internet)
- Currency: rupees, format with toLocaleString('en-IN')
- Buttons and tap targets at least 44px tall
- Respect the phone's top and bottom safe areas
- Categories: Food, Shopping, Travel, Bills, Other (already seeded)

## Phase 3: App shell and shared period filter
- Bottom navigation with three tabs: Home, Add, History (wine colour for the active tab)
- Move screens into src/screens/ (Home.tsx, AddExpense.tsx, History.tsx)
- Create src/db/ranges.ts with:
    type RangeMode = 'month' | '2m' | '3m' | 'all'
    getRange(mode, anchor: Date) returning { from, to } as ISO strings, 'to' exclusive,
    both null for 'all'
- Keep one shared period state (mode + anchor month) at the top of App so Home and
  History always use the same filter. Default: mode 'month', anchor = current month.
- Remove the temporary "Recent" list from App.tsx.

## Phase 4: History screen
- Show expenses in the selected period, grouped by day, newest first
- Day header: "Today", "Yesterday", or "6 Dec", with that day's total on the right
- Each row: note, category and time, amount on the right
- Delete: tap a row to open a small sheet with Delete and Edit
- After delete, show a snackbar "Entry deleted" with an Undo button for 6 seconds.
  Undo clears deleted_at. Soft delete only.
- Edit: reuse the Add form, pre-filled, saving with an UPDATE
- Empty state message when the period has no entries

## Phase 5: Home screen
- Header:
  - Month mode: previous and next arrows with the month name, for example "December 2026".
    Next arrow disabled when the anchor is the current month.
  - 2 months, 3 months, All time: show a range label such as "Oct to Dec 2026" instead of arrows
- Filter chips under the header: Month, 2 months, 3 months, All time
- Summary card: Income, Spent, and Saved (Income minus Spent, large wine coloured number)
- Income: stored one row per month in the income table.
  Add CREATE UNIQUE INDEX IF NOT EXISTS idx_income_month_unique ON income(month, source)
  and use an upsert. A "Set income" button opens a small form (month and amount).
  Multi month ranges add up the income of every month in the range.
  All time adds up all income rows.
- "Where it went": one bar per category, sorted largest first, showing the amount and
  bar width as a share of total spent in the period
- Queries go in src/db/queries.ts: summaryForRange, spendByCategory, incomeForRange.
  Skip rows where deleted_at is not null.
- Empty state when there is no spending in the period

## Phase 6: Backup (export and import)
- First run: npm ls @capacitor/core to see the installed major version, then install
  @capacitor/filesystem and @capacitor/share at the SAME major version
  (the latest versions broke the Android build before). Run npx cap sync android after.
- Export: build a JSON file with { app: 'expense-tracker', version: 1, exportedAt,
  categories, expenses (include soft deleted rows), income }, save it to the cache
  directory as expense-backup-YYYY-MM-DD.json, ask for a recipient email address, and
  open a native email draft with the JSON attached. The user reviews and sends it;
  the app never sends email in the background. Use the approved
  @capawesome/capacitor-mail-composer@0.2.2 dependency and run npx cap sync android.
- Import: an <input type="file" accept=".json"> that reads the file with FileReader
  - Validate the structure and version before touching the database
  - Ask for confirmation, then choose one of two modes: Merge (skip entries that already
    exist, matched by amount, note, category and spent_at) or Replace everything
  - Run the whole import inside one transaction so a failure changes nothing
  - Show how many entries were imported
- Put Export and Import buttons on a small Settings or More section on the History tab
- Remind the user to export on the 1st of each month (a simple note in the screen is enough)

## Phase 7: Polish
- Input validation (amount over zero, sensible maximum, trim notes)
- Loading and error states on every screen
- App name "Expense Tracker", wine coloured status bar, and a simple app icon
- Review all code for missing comments

## Phase 8: Branding, header and motion

### Header (same component on every screen)
- Create src/components/AppHeader.tsx, used by Home, Add and History
- Wine (#8C2F4B) header with white text, rounded bottom corners (24px),
  top padding that respects the phone status bar safe area
- Left: the small logo mark (inline SVG: blush coin with three rising wine bars),
  then the screen title and a one line subtitle
  (Home: the selected period, Add: today's date, History: entry count)
- Right: one action slot per screen (Home: set income, History: export backup)
- The header stays fixed at the top while the content scrolls underneath
- Make the Android status bar wine coloured by setting it in the Android
  styles and theme XML. Do NOT install @capacitor/status-bar. The mail composer
  is the sole approved Capacitor plugin addition for email backup.

### Motion
- Library: install framer-motion at an exact pinned version. It is a web
  package only, so it does not affect the Android build. Do not add any
  other packages.
- Screen change: new screen fades and slides in 16px, 220ms
- Bottom tabs: the active indicator pill slides between tabs (shared layout animation),
  tapped tab icon does a small spring bounce
- Home: Saved amount counts up from 0 to its value, category bars grow from 0 width
  one after another (60ms stagger), summary card fades up on load. The same
  animations replay when the period filter changes.
- Period filter chips: the selected chip background slides to the new chip
- History: rows fade up with a short stagger on first load only, deleting a row
  collapses its height and fades out, the Undo snackbar slides up from the bottom
- Add: tapping Save shows a short check mark animation on the button,
  then the form clears. Category chips scale slightly when pressed.
- Loading: use a shimmer skeleton instead of plain text
- Press feedback: all buttons scale to 0.97 while pressed
- Performance rules: animate only transform and opacity, keep every animation
  between 150ms and 400ms, no looping animations
- Respect prefers-reduced-motion: when it is on, turn every animation off
  and show final states immediately
- All existing behaviour, data handling and the rules above must stay unchanged

## How to work
- Do ONE phase per request. After each phase:
  1. Run npm run build and fix every error
  2. List the files you changed
  3. Tell me the exact steps to test on the phone, then stop and wait
- The user installs on the phone with:
  npm run build
  npx cap sync android
  cd android; .\gradlew assembleDebug; cd ..
  adb -s 10BE4C0BYA000JE install --no-streaming -r "D:\Expense-tracker\expense-tracker\android\app\build\outputs\apk\debug\app-debug.apk"
- Never combine phases, and never refactor working code unless the phase needs it.