# deploy.ps1
# Builds the app and installs it on the phone in one go.
# Run it from the project root with:  .\deploy.ps1

# Serial number of your phone (from adb devices)
$device = "10BE4C0BYA000JE"

# Location of the APK that Gradle produces
$apk = "$PSScriptRoot\android\app\build\outputs\apk\debug\app-debug.apk"

# Stop the script as soon as any step fails
$ErrorActionPreference = "Stop"

# Build the web app
npm run build

# Copy the web build into the Android project
npx cap sync android

# Build the APK
Push-Location android
.\gradlew assembleDebug
Pop-Location

# Push the APK to a temporary folder on the phone
adb -s $device push $apk /data/local/tmp/expense.apk

# Install on the phone, replacing the old version and keeping saved data
adb -s $device shell pm install -r /data/local/tmp/expense.apk

# Remove the temporary file
adb -s $device shell rm /data/local/tmp/expense.apk