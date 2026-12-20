# Changelog

All notable changes to Schola are listed here, newest first.

## [1.4.0] - unreleased

### Fixed
- **Reports reconcile with the ledger.** The demonstration ledger holds $2,280.00, of which $1,895.00 is course fees; Reports showed $2,005.00. Course fees are now matched to offerings by id (the Technology class showed $0), and memberships, materials and fees are included in *Total received*.
- **People who share a name are no longer merged.** Two registrants are treated as the same person only when the name *and* an email address or phone number match. Previously two different people with the same name shared one roster line, one seat, one attendance mark and one balance row. Saved attendance records keep working.
- **Registrations count toward class capacity** and appear on class rosters, reminder recipients and the Balances report.
- **Attendance keeps who was present** and can be reopened and corrected; saving the same class and date again corrects it rather than adding a second record.
- **No false "Saved" messages.** When the device refuses to store a change (storage full or blocked), Schola shows a warning instead of a success message. A deposit batch that could not be stored no longer hides its checks from the "not yet deposited" list.
- Paper-entry mode no longer demands a date of birth, email, phone, city or ZIP that a mailed form may lack; only a name and one offering are required. The date of birth and address the wizard collects are now kept.
- Impossible dates are rejected; payments are compared in whole cents; session dates use the local calendar day.
- Spreadsheet exports open correctly in Excel (byte-order mark, CRLF) and text that starts with `=`, `+`, `-` or `@` cannot run as a formula.
- "Send both" reminders logs once.
- Desktop app: in-app pages (public registration) open in an app window; only web, email, text-message and phone links are handed to the system.

### Security
- Capacitor 6.2.4 (Android/iOS): fixes a critical advisory that let remote content load at the app's origin.
- react-router-dom 6.30.6 and lodash 4.18.1: fix open-redirect and code-injection advisories. Four further react-router advisories are fixed only in version 7; they concern server rendering, data-loader redirects and user-built links, none of which Schola uses.

### Release process
- Linux `.rpm` builds again: the Linux job runs on Ubuntu 24.04, because the RPM tool on Ubuntu 26.04 (rpm 6) rejects packages built by electron-builder 24.
- A release whose version already matches `package.json` no longer fails with "npm error Version not changed".
- electron-builder can no longer publish on its own; releases are created only by the final workflow job, as a **draft** for review, with a `SHA256SUMS.txt` checksum file.
- The Android APK carries the real version (versionName 1.4.0, versionCode 1004000) instead of "1.0" / 1, and a failed release build is never replaced by a debug build.
- `package.json` and `package-lock.json` agree on the version.

### Known limitations
- Records are kept on each device only: there is no shared database, no syncing between devices and no sign-in.
- Windows builds are signed only when the Azure signing variables are configured (see SIGNING.md); macOS builds are not signed or notarized; the iOS build runs only in the simulator.
- Android releases are signed with the release key only when the `ANDROID_KEYSTORE_*` secrets are set. Without them the APK is a debug build that cannot update an earlier install. All Android releases up to 1.3.5 were debug builds, so installing 1.4.0 signed with the release key requires uninstalling the old app first, which erases the records stored in it. Export what you need (CSV buttons) before uninstalling.
