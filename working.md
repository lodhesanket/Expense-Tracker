# How Expense Tracker Works

This guide explains the app's React code, Android packaging, and where its data is stored. It is written as a technical tour for someone learning the project.

## 1. The big picture

The app has a web UI built with React and TypeScript. On Android, Capacitor puts that UI inside a native Android app and provides JavaScript-to-native plugins such as SQLite and filesystem access.

```text
React screens and components
          |
          v
TypeScript data functions in src/db/queries.ts
          |
          v
Capacitor SQLite plugin
          |
          v
SQLite database named "expenses" in Android app-private storage
```

There is no app server or hosted database in this setup. The app's working data is kept on the device. Email backup is an explicit export flow, not automatic cloud sync.

## 2. What the main technologies do

| Technology | What it does here |
| --- | --- |
| React | Builds the screen from reusable components. Component state controls what is displayed and responds to user actions. |
| React DOM | Mounts the React component tree into the HTML page. |
| TypeScript | Adds types to JavaScript values, component props, and database records. |
| Vite | Runs the development server and bundles the web app into `dist/` for production. |
| Capacitor | Wraps the built web app in an Android app and connects JavaScript to native Android capabilities. |
| `@capacitor-community/sqlite` | Provides SQLite database access from the app's TypeScript code. |
| `@capacitor/filesystem` | Writes exported backup files to the device cache. |
| `@capawesome/capacitor-mail-composer` | Opens a mail app with an exported backup attached; the user reviews and sends it. |
| Framer Motion | Animates screen transitions, menus, and other UI interactions. |
| `date-fns` | Formats dates and helps with date-based calculations. |

The installed package versions are listed in [package.json](./package.json).

## 3. How the app starts

1. The HTML page provides the root element in [index.html](./index.html).
2. [src/main.tsx](./src/main.tsx) imports the bundled Inter font and theme styles, initializes the saved theme, and calls React DOM's `createRoot`.
3. React renders `<App />` inside `<StrictMode>`.
4. [src/App.tsx](./src/App.tsx) checks for a saved login session, selects the current screen, and coordinates navigation, settings, and shared state.
5. The screen components under [src/screens/](./src/screens/) render the feature screens. Reusable UI such as the navigation drawer and settings sheet lives under [src/components/](./src/components/).

React concepts used in this app:

- **Components** are functions that return JSX, a syntax for describing UI. For example, a screen or a button can be its own component.
- **Props** pass data and callbacks from a parent component to a child. `App` passes the active username and photo to `SideDrawer`.
- **State** (`useState`) holds values that change while the app is running. Updating state causes React to render the affected UI again.
- **Effects** (`useEffect`) run work in response to a change or when a component is mounted, such as loading the saved profile when a session becomes active.
- **TypeScript interfaces** describe the shape of values, such as `UserProfile` and `Expense`, and help catch mismatches while building.

The app uses a hash in the browser URL for screen routes, for example `#/home` and `#/history`. `App` checks the active session and sends an unauthenticated user to the login screen.

## 4. How Android fits in

The Android project is in [android/](./android/). Its application ID is `com.sanket.expensetracker`.

- [capacitor.config.ts](./capacitor.config.ts) gives Capacitor the app ID, display name, and web build directory (`dist`).
- `npm run build` runs TypeScript's project build and then Vite, producing the web assets in `dist/`.
- `npx cap sync android` copies the web build and registered Capacitor plugin configuration into the Android project.
- [android/app/src/main/java/com/sanket/expensetracker/MainActivity.java](./android/app/src/main/java/com/sanket/expensetracker/MainActivity.java) extends Capacitor's `BridgeActivity`, which hosts the web UI and plugin bridge.
- [android/app/build.gradle](./android/app/build.gradle) configures the Android app and includes Capacitor Android and plugin dependencies.

The visible screens are still React running as a web app inside the Android WebView. When TypeScript needs a native capability, it calls a Capacitor plugin. For example, JavaScript database calls go through the SQLite plugin to SQLite on the device. [BudgetLockPlugin.java](./android/app/src/main/java/com/sanket/expensetracker/BudgetLockPlugin.java) is an example of a project-specific native plugin: it exposes Android biometric/device authentication to JavaScript.

## 5. Where data is stored

Different kinds of data use different local stores. They are not all in one place.

### SQLite database

[src/db/database.ts](./src/db/database.ts) creates a single shared database connection named `expenses`. All database access should go through `getDb()`. It opens or retrieves the connection once, applies the schema, and returns the same connection promise to callers.

The database uses the `no-encryption` mode in its connection configuration. On Android, its file is held in app-private storage managed by the SQLite plugin; the app accesses it by database name rather than by a hard-coded filesystem path. It is not a cloud database.

Tables created by the current schema:

| Table | What it stores |
| --- | --- |
| `user_profile` | One local profile row: username and photo data. The row has a fixed ID of `1`. |
| `categories` | Spending categories, colors, and optional parent category IDs. |
| `expenses` | Expense amount, note, category, date/time, optional details and payment mode, and soft-delete timestamp. |
| `income` | Income amount, month, and source. |
| `budgets` | Monthly budget amounts, optionally associated with a category. |
| `shopping_items` | Shopping list entries, status, priority, notes, and related dates/expense. |
| `tiffin_logs` | Tiffin date, meal slot/type, price, and note. |
| `tiffin_advances` | Legacy monthly advance values. |
| `tiffin_advance_entries` | Individual dated tiffin advance payments. |
| `notes` | Note title and content. |
| `expense_templates` | Saved expense-entry shortcuts. |
| `activity_logs` | A record of selected actions in the app. |

The schema uses `CREATE TABLE IF NOT EXISTS` and indexes. The opening code also checks for a few older columns and adds them when needed. This is an additive migration approach: it is intended to keep existing records when the app is upgraded.

### Amounts and deletion

Money values are stored as whole **paise** in integer columns (100 paise = 1 rupee). The UI converts these values for display. Storing integers avoids floating-point rounding errors in calculations.

Deleting an expense normally sets `deleted_at`; it does not immediately erase the row. Regular expense queries can exclude deleted rows, while a full backup includes them.

### Profile photo

When a photo is selected in Settings, the browser's `FileReader` loads it and a canvas resizes it to fit within 256 by 256 pixels. It is encoded as a JPEG data URL and saved in the `photo` column of `user_profile`. A data URL is text that includes both the image format and the encoded image bytes.

The profile is a single local profile, not a collection of server accounts. Its username and photo are loaded from SQLite and shown in the drawer. The username is also synchronized with the local login identity when changed.

### Browser storage (WebView storage)

Some small settings and authentication values use the WebView's browser storage instead of SQLite:

- The local credential record is stored in `localStorage` under `expense_tracker_auth_cred_v1`. It contains the username, salt, and password hash, not the plaintext password.
- The active session is stored under `expense_tracker_auth_session_v1` in either `sessionStorage` or `localStorage`, depending on the Remember Me choice. It includes a random token and expiry time.
- Tiffin rates, the color theme, appearance mode, and Budget PIN data are also stored in local storage by their respective modules.

`localStorage` generally persists across app restarts; `sessionStorage` is intended to last for the current WebView session. These are device-local values, not a server login. The app hashes passwords with salted SHA-256 in its client code; this local login is not a replacement for server-side account security. The SQLite database is configured without database encryption.

### Backups and other files

The backup code in [src/db/backup.ts](./src/db/backup.ts) reads application tables from SQLite and builds a JSON file. It writes the file into Capacitor's app cache and asks the mail-composer plugin to open a draft with that file attached. The user must send the email themselves.

The current backup payload includes categories, expenses, income, budgets, shopping items, tiffin records/advances, notes, and expense templates. It does **not** include the `user_profile` row, login credential/session values, theme settings, or other WebView local-storage settings. A backup is a copy of the selected app data; it is not continuous sync.

## 6. How a database feature is wired

For a typical feature, follow this sequence:

1. A component in `src/screens/` gathers input and validates it.
2. The component calls a typed function in [src/db/queries.ts](./src/db/queries.ts).
3. The query function calls `getDb()` and executes SQL with bound parameters.
4. SQLite returns rows or a write result.
5. The component updates React state and displays the new data or a visible error.

For example, saving a profile calls `saveUserProfile(username, photo)`. That function uses an SQLite insert with `ON CONFLICT(id) DO UPDATE`, so the fixed profile row is inserted the first time and updated on later saves.

`queries.ts` is the app's data-access layer. Keeping SQL there means screens can focus on UI and user interaction instead of each opening its own database connection.

## 7. Build and run on Android

From the project root in PowerShell:

```powershell
npm install
npm run dev
```

The development server is useful for working on the UI. Native-only behavior, especially the SQLite plugin, should be verified in the Android app.

To build and install a debug APK:

```powershell
npm run build
npx cap sync android
Set-Location android
.\gradlew assembleDebug
Set-Location ..
```

The generated APK is normally at:

```text
android\app\build\outputs\apk\debug\app-debug.apk
```

If Android SDK/Gradle requirements are met and `adb` can see the device, install or update the app with:

```powershell
adb install -r "android\app\build\outputs\apk\debug\app-debug.apk"
```

Useful project commands are in [package.json](./package.json):

- `npm run build` - TypeScript build/type-check followed by Vite production build.
- `npm run lint` - ESLint checks.
- `npm run preview` - serves the production build locally for UI inspection.

## 8. Safe changes to the data layer

- Do not drop and recreate tables to change the schema. Add tables with `CREATE TABLE IF NOT EXISTS`, or add columns with a checked `ALTER TABLE ... ADD COLUMN`.
- Keep `getDb()` as the single shared connection entry point.
- Use SQL parameters (`?`) for values rather than building SQL strings from user input.
- Store money as integer paise and convert only when displaying or accepting a rupee value.
- Keep normal expense queries consistent with soft deletion (`deleted_at IS NULL`).
- When changing backup data, update both export and validation/import logic as needed.
- Run `npm run build` after TypeScript or UI changes. For native/plugin changes, also run `npx cap sync android` and build/test the Android app.

