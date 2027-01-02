# Schola 🎓

<!--PAGES_LINK_BANNER-->
> 🌐 **Live page:** [https://socrtwo.github.io/Schola/](https://socrtwo.github.io/Schola/)  
> 📦 **Releases:** [github.com/socrtwo/Schola/releases](https://github.com/socrtwo/Schola/releases)
<!--/PAGES_LINK_BANNER-->

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform](https://img.shields.io/badge/platform-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android%20%7C%20iOS-brightgreen.svg)

## Description

Schola runs the administration of a continuing-education program: terms and
offering numbers, the catalog and online registration, mail-in and door
registrations, people, payments and deposits, rosters and attendance,
publicity, and reports. It is built for older students and volunteer staff:
large type, big buttons, plain language, larger-text and high-contrast settings.

One code base runs in a browser (installable as an app), as a Windows, macOS or
Linux desktop app, and on Android and iOS.

> **Status: Schola 2 is in development.** It replaces the single-device 1.x
> demonstration. What works today and what is still to come are listed below.

## Features ✨

- **Setup wizard or manual setup** – two, three or four terms a year (with
  summer), quarters, your own terms, or no terms; registration deadlines per
  term, per offering, or none; any offering-number scheme (running numbers,
  year-first, department codes, or patterns such as 100–135 for events and
  150–160 for courses).
- **Where the records live** – in this device's browser, or online in your own
  Supabase project for several staff and public registration from home (see
  [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md)). Records can be moved from
  one place to the other later; nothing is deleted from the old place.
- **One address for everybody** – a published website can be connected to the
  school's online records, so visitors see the school without setting anything
  up (Part 7b of the same guide).
- **Backups** – one backup file for every mode, checked with record counts and
  a checksum on restore; import of data saved by Schola 1.x.
- **Staff roles and sign-in** at `#/admin` – administrator, information
  manager, president, secretary, registrar, assistant registrar, treasurer,
  program chair (dean), curriculum committee, room setups, catalog editor,
  cover editor, publicity, awards committee, reports, presenter, door volunteer
  and executive. [docs/JOB-ROLES.md](docs/JOB-ROLES.md) says which role suits
  which job. Online, the server enforces them; on a single device the sign-in is
  a lock, and Schola says so.
- **The school's website** – a welcome page, your own pages, officers and
  committees, directions, recordings, the awards program, news, links to
  documents, a page on giving, and what is called off today, next to the
  offerings and registration.
- **Pictures on the website** – one for every class and event (many at once from
  a ZIP file, or a drawing that fits the subject), four color schemes, and the
  cover of the catalog as the first page of registration
- **The council's work** – a booking grid for presenters and dates, room
  setups, calling classes off for snow, minutes and other records, the
  treasurer's report by fund with a budget, thank-you letters to donors, award
  applications, poster approval, mealtime announcements, and the approval of
  staff accounts.
- **Public catalog and online registration** (`#/`, `#/register`) for phones
  and tablets, with offering and presenter photos, places left, waitlists,
  late fees and member prices.
- **Registering from the school's own list** (optional) – find yourself by name,
  or by building and unit, confirm, tick what you want in one table (with lines
  such as *001 All lectures* that tick a whole group), check, and enroll.
  Contact details are partly hidden; the school can ask for the last four digits
  of the phone number, and leaves out whoever does not want to be found.
- **Mail-in, phone and door registrations** entered by staff, and a printable
  mail-in form with your policy pages.
- **People** – directory, custom fields, CSV import and export, duplicate
  review. Two people who share a name are never treated as one; merging is
  always a staff decision.
- **Money** – payments and refunds (mistakes corrected by an offsetting entry,
  never by editing history), deposit batches with counting and closing,
  expenses, and presenter yearly totals with a W-9 flag.
- **Offerings** – one-time events and weekly, monthly or listed-date courses,
  presenters, hosts and venues, a week/month schedule with room-clash
  warnings, and a grid for Excel (number, title, description, presenter and
  biography, host, image link, cost, presenter pay, registered, maximum, door
  payers, door price, total attending, profit or loss).
- **Rosters and attendance** – sign-in sheets with address, phone, email and
  your own extra columns; attendance and walk-ins per meeting.
- **Printed catalog** – sections in any order: your own pages of text, officers,
  directions, dates at a glance, presenters, the registration form, and the
  offerings from the records. A contents page and page numbers by themselves, a
  list of things to check, limits for each editor, and a PDF in normal or large
  print or as a folded booklet. The finished copy is kept, can be offered on the
  website, and Schola lists what changed since.
- **Catalog cover** – an editor for the front and the back (text, pictures,
  shapes, a cloud of words, many pictures, QR codes), and a wizard that proposes
  covers to choose from and change. Last term's cover can be taken over in new
  colors.
- **Pictures** for offerings, presenters, the logo and the cover, uploaded or by
  their web address.
- **Publicity** – a poster for each one-time event, for the coming week or the
  whole term, printed or as PDF files; sent to the print shop by email, if you like.
- **Emails and letters** – a confirmation for everybody who registers, by email
  and, for those who registered on paper, by phone or in person, as a printed
  letter for a window envelope; the weekly "this week at…" email; reminders;
  notices of classes called off; letters to a class or to the whole mailing list.
  With Supabase, Schola sends them from the school's own email account.
  Otherwise it prepares them for your email program.
- **Reports** – 38 ready-made ones and a builder for any field Schola keeps, with
  conditions, groups, totals and charts; terms or fiscal years side by side;
  PDF, Excel and CSV files. *Things to check* finds likely slips in the records.
- **Calendar files** (.ics) for Google Calendar, Outlook, Thunderbird, Apple
  Calendar and others: every class, one class, or one's own after registering.
- **Paper** – address labels (Avery 5160), name tags (Avery 5395), sign-in
  sheets and the mail-in form. **Copy a whole term** starts the next one.
- **Audit trail** of who changed what.

## Not built yet ⚠️

- Sending emails where the records are kept in a browser: there is no server, so Schola prepares them and you send them.
- Text messages.
- Uploading recordings (the website shows those kept elsewhere, by their web address).
- Online payment (card, PayPal, Stripe, Google Pay). Payments are recorded, not collected.
- Storage in Google Sheets, a Schola database file, MySQL/MariaDB, PostgreSQL or Microsoft Access.
- Sign-in sheets and the mail-in form become PDFs through the print window's "Save as PDF".
- Calendars that follow changes by themselves (a calendar file holds the dates of the day it was made).

## Supported Platforms 🖥️

One React/TypeScript code base, packaged for every platform (see [PLATFORMS.md](PLATFORMS.md)):

- **Web / PWA** – installable from the browser; live at [socrtwo.github.io/Schola](https://socrtwo.github.io/Schola/)
- **Windows** – NSIS installer and portable `.exe` (Electron). They are not
  signed at the moment, so Windows may show "Windows protected your PC": choose
  **More info**, then **Run anyway**. `SHA256SUMS.txt` in each release lets you
  check the download first.
- **macOS** – universal `.dmg` / `.zip` (Electron)
- **Linux** – AppImage, `.deb`, `.rpm` (Electron)
- **Android** – APK (Capacitor)
- **iOS / iPadOS** – Capacitor project; simulator build in each release, or install the PWA from Safari
- Phone, tablet and desktop layouts, chosen by the width of the screen; every
  page is checked at six phone and tablet sizes (`npm run check:screens`)

## Technology Stack 💻

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Recharts
- **Desktop**: Electron + electron-builder
- **Mobile**: Capacitor (Android, iOS)
- **Data**: one storage contract (`src/core/store.ts`) with IndexedDB in the browser and Supabase (PostgreSQL with row-level security) online; CSV import and export (PapaParse). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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

1. Open the app. The first time, staff choose **Finish setting up**, which opens
   the setup wizard (`#/setup`). To look around first, choose *Load the
   demonstration school* at the wizard's data step.
2. Staff screens are at `#/admin`; the public catalog is at `#/` (or `#/classes`,
   once the school has a welcome page) and online registration at `#/register`.
3. Make a backup regularly from *Data & storage*.

## Sample Data 🔒

To look around without setting anything up, open
[socrtwo.github.io/Schola/main/?demo](https://socrtwo.github.io/Schola/main/?demo):
a made-up school, kept only in that window. Nothing is sent or stored.

The demonstration school (`src/storage/demo.ts`) and every test file use
made-up people only: `example.org` email addresses and 555-01xx phone numbers.
The Schola 1.x sample directory is kept as a test fixture
(`tests/fixtures/v1SampleData.ts`, `example.com` addresses) so the 1.x import
can be checked. No real personal information is stored in this repository.

## License 📄

MIT License - See [LICENSE](LICENSE) for details

## Credits 🙏

Developed by Paul Pruitt (socrtwo)