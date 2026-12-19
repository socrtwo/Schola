# Schola 🎓

<!--PAGES_LINK_BANNER-->
> 🌐 **Live page:** [https://socrtwo.github.io/Schola/](https://socrtwo.github.io/Schola/)  
> 📦 **Releases:** [github.com/socrtwo/Schola/releases](https://github.com/socrtwo/Schola/releases)
<!--/PAGES_LINK_BANNER-->

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform](https://img.shields.io/badge/platform-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android%20%7C%20iOS-brightgreen.svg)

## Description

Schola is an administration and registration front end for continuing-education
programs: a large-type registration wizard, paper-form entry for the registrar,
class rosters with attendance, treasurer check-batch reports, financial reports,
posters, and reminders. It runs entirely on the device — in a browser, as an
installable PWA, or as a desktop/mobile app — and works offline.

> **Status: single-device demonstration.** There is no server, sign-in, or
> online payment yet. See [Current limitations](#current-limitations-) before
> using it with real registrations.

## Features ✨

- **📋 Registration wizard** – senior-friendly four-step flow (large type, 56 px
  fields, plain-language errors), running total, full-class blocking, printable
  receipt, pre-filled email/text confirmation
- **✉️ Mail-in paper forms** – printable Letter-size form generated from the
  catalog, plus a registrar entry mode that records check/cash, check number,
  and flags under- and over-payments to the cent
- **📍 Rosters & attendance** – per-session attendance (who was present), walk-in
  door counts, door revenue and donations, session history, printable sign-in
  roster with contact details, CSV export
- **💰 Check batches** – group paper registrations into a deposit batch and print
  a signed hand-off report for the treasurer
- **📊 Reports** – revenue by offering, attendance, donations, and a balances
  report (owed / credit) covering directory members and new registrants
- **📚 Offerings** – catalog list and weekly grid, editable descriptions, cover
  image, door price, dates; any-type file attachments per offering
- **🖨️ Posters** – print-ready publicity posters in 7 paper sizes and 7 themes
- **📣 Reminders** – weekly email/text reminder composer, imported walk-in
  contact list (CSV), sent log
- **👥 Directory & transactions** – searchable member directory and payment
  ledger with CSV export

## Current limitations ⚠️

- **No shared database.** Data lives in the browser storage of the device in
  use. A registration typed on one device is not visible on any other, so the
  "online" wizard is suitable for a staffed kiosk or registrar's computer, not
  for the public to register from home.
- **No sign-in.** Anyone who can open the app can open the admin screens.
- **No online payment.** Payments are recorded, not collected.
- **Sample catalog.** The directory, catalog, and ledger are bundled synthetic
  data; only some offering fields are editable in the app.
- **No backup/restore** of the stored data yet (CSV exports only).

## Supported Platforms 🖥️

One React/TypeScript code base, packaged for every platform (see [PLATFORMS.md](PLATFORMS.md)):

- **Web / PWA** – installable from the browser; live at [socrtwo.github.io/Schola](https://socrtwo.github.io/Schola/)
- **Windows** – NSIS installer and portable `.exe` (Electron)
- **macOS** – universal `.dmg` / `.zip` (Electron)
- **Linux** – AppImage, `.deb`, `.rpm` (Electron)
- **Android** – APK (Capacitor)
- **iOS / iPadOS** – Capacitor project; simulator build in each release, or install the PWA from Safari
- Responsive design for desktop, tablet and phone

## Technology Stack 💻

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Recharts
- **Desktop**: Electron + electron-builder
- **Mobile**: Capacitor (Android, iOS)
- **Data**: bundled synthetic sample data (`src/data/sampleData.ts`); browser `localStorage`/IndexedDB for entered data; CSV export throughout and CSV import of the walk-in contact list (PapaParse)

## Installation 📥

**Just want to use it?** Download an installer for your platform from the
[Releases](https://github.com/socrtwo/Schola/releases) page, or open the
[live app](https://socrtwo.github.io/Schola/) and choose *Install* in your browser.

**Run from source** (Node.js ≥ 22):

1. Clone the repository:
   ```bash
   git clone https://github.com/socrtwo/Schola.git
   cd Schola
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Production web build (output in `dist/`):
   ```bash
   npm run build:web
   ```

Native desktop and mobile builds are documented in [PLATFORMS.md](PLATFORMS.md).

## Usage 📖

1. Open the app (it starts on the admin dashboard with sample data)
2. *Offerings* – adjust descriptions, door prices, and dates; attach handouts
3. *Walk-in / online registration* or *Enter mail-in paper form* – record registrations
4. *Class Rosters* – take attendance each session and record door income
5. *Check Batches* and *Reports* – hand deposits to the treasurer and review the term

## Sample Data 🔒

The application ships with **fully synthetic** demo data (`src/data/sampleData.ts`)
and example import files (`samples/`). Every name, address, email, and phone
number is randomly generated fiction — no real personal information is stored in
this repository. Phone numbers use the reserved 555 prefix and email addresses
use reserved `example.com` domains.

## License 📄

MIT License - See [LICENSE](LICENSE) for details

## Credits 🙏

Developed by Paul Pruitt (socrtwo)