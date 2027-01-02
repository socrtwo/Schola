# Changelog

All notable changes to Schola are listed here, newest first.

## [2.0.0] - unreleased

Schola 2 is a rebuild. The 1.x screens are replaced; data saved by 1.x in a
browser can be imported from *Data & storage* or the setup wizard.

### Added
- Setup wizard and manual setup: term systems (two, three or four terms, quarters, custom, none), registration deadlines (none, per term, per offering), late fees, waitlists, offering kinds, subjects, custom fields and policy pages.
- Offering numbers from configurable series: running numbers, year-first, department codes, or patterns such as 100–135 and 150–160.
- Storage modes behind one contract: this device's browser (IndexedDB) and Supabase online. Moving between modes copies and verifies every record; the old place is not changed.
- Backup files with record counts and a checksum, checked on restore; failed restores put the earlier data back.
- Staff roles (eighteen, plus two add-ons, for catalog editors and for reports; `docs/JOB-ROLES.md` says which suits which job) with sign-in at `#/admin`; in single-device modes the sign-in is a lock and is labelled as one. Users & roles screen and an audit trail.
- Public catalog and online registration for phones and tablets; staff entry of mail-in, phone and door registrations; printable mail-in form.
- People with custom fields, CSV import and export, and duplicate review where merging is always a staff decision.
- Payments and refunds with offsetting corrections, deposit batches, expenses, presenter yearly totals with W-9 flag.
- Offerings with weekly, monthly, listed-date and one-time schedules; presenters; hosts and venues; schedule calendar with room-clash warnings; Excel-ready offerings grid.
- Rosters and sign-in sheets with custom columns, attendance and walk-ins; posters per one-time event for a week or a term; weekly email composer; term reports with a two-term comparison.
- Larger-text and high-contrast settings.
- Publicity sees people's email addresses (for the weekly email) and no other contact details, on screen, in exports and online in the database.
- Registrars can add people from a CSV file (new permission *Add people from a CSV file*); restoring backups and loading sample data stay with administrators.
- Catalog editors can correct an offering's title and its catalog text (subtitle, description, short catalog text, picture, picture credit, position, featured) from the Offerings screen.
- By default catalog editors cannot change prices, dates and times, class sizes or offering numbers. An administrator can allow it for each editor separately: the *Catalog prices and dates* tick-box under *Catalog editor* on Users & roles. Presenter pay, other costs, status, venue, host and presenters stay with the program chair either way. Online, the database checks the same rule, and the audit trail records the old and new prices, class size and number.

- Roles for the jobs of a school's council: information manager, president, secretary, curriculum committee, room setups and awards committee. The program chair (dean) now also decides on bookings and approves posters.
- The school's website: a welcome page, the school's own pages, officers and committees, directions, recordings, the awards program and a notice of what is called off. Staff edit it under *Website*, behind the sign-in; without a welcome page the site opens with the offerings as before.
- *Booking grid*: presenters and dates are proposed, reserved and accepted; it shows what is still missing, clashes on the same day, and whether the presenter's pay is authorized. Accepting makes a draft offering.
- *Room setups*: chairs, tables, equipment and confirmation per offering, as a list by day to print or download.
- *Snow & emergencies*: calls off a day's classes together; the website, the weekly email and the announcements show it, and Schola lists the people to tell.
- *Mealtime announcements*: short texts to read aloud, and a large-type print.
- *Council records*: minutes, agendas, notices, bylaws, job descriptions, past catalogs and filed reports.
- *Treasurer's report* by fund with opening balances, moves between funds, a budget, and which account each payment belongs to; it can be printed, downloaded and filed in the council's records. Optionally an invoice date is needed before an expense is marked as paid.
- *Thank donors* (from an amount you choose), *Awards* (private to the awards committee and administrators), approval of posters, and *Approve access* for the council's approval of each account.
- Registrar: an overpayment can be recorded as given to the school instead of refunded.
- Registering by finding yourself in the school's list (*Settings → Registration list*, off for a new school): people search by first and last name, or by building and unit; click the circle beside their name; see what they are registered for; tick events and classes in one table; check the payable details; and enroll. The person on file is used and never changed, so nothing is typed twice. Email addresses, phone numbers and units are partly hidden on these pages, and a school can also ask for the last four digits of the phone number. Whoever does not want to be found is left out (tick-box on the person's record).
- Lines that tick a whole group of events, such as *001 All lectures and performances*, on the registration list, on the printed form and in the box for offering numbers under *Enter paper form*. They cost what the events cost together; 001 rules out 002 and 003, which it contains.
- People have a student ID, a building and unit, and a cell phone: on their record, in search, duplicate review, CSV import and export. *Give them student IDs* numbers everybody who has none, following the school's pattern.
- A published website can be connected to a school's Supabase project (two repository variables on GitHub Pages, or the file `schola-connection.json` on any web server). Visitors then see the school at once instead of "This school hasn't finished setting up yet". A choice made on a device is never replaced, and a browser with records of its own keeps showing them until asked.
- First page of the website: news lines, a large picture, the name of the term, small print on every page, links to documents and other sites in the menu, and a *Donate* button and page (it explains how to give and links to the school's own payment page; Schola does not take the money). *Website → First page & menu*.
- The public website has a new look: a picture on every class and event, a headline typeface (Fraunces), and a choice of four color schemes under *Website → First page & menu*. Classes are listed by month with the date on a calendar leaf, and can be narrowed down by kind, subject, day and term. What was chosen and what it costs stays at the bottom of the screen. On a phone the heading takes a few lines instead of a third of the screen.
- Where an offering has no picture, the website shows a drawing that fits its subject (music, painting, history, nature, space, books, travel and others).
- Registration opens with the cover of the catalog, until when one can register, and the steps ahead. The cover is the large picture of the website: upload one, or press *Use the cover of the … catalog*, which draws the cover made in Schola.
- *Website → Pictures → Add many pictures at once*: choose the files, or one ZIP file, named after the numbers of the offerings (`201.jpg`; `cover.jpg` for the website). Every picture is shown beside the offering it goes to before anything is saved.
- The registration list shows the picture of each offering, can be searched, and is ticked by tapping anywhere on a row.
- A demonstration for anybody: the website's address followed by `?demo` opens a made-up school, kept only in that window. It sends nothing, keeps nothing, and leaves the school the device is connected to as it is.
- Printed registration form: the 001–003 lines, events and classes in separate sections, building, unit and student ID, a reminder to use a separate form and check for each person, and a second *Copy for your records*.
- An information manager may add staff but cannot become an administrator, hand out that role or change an administrator's account; the screens, the device lock, the database and the `admin-users` function all check it.

- *Reports* on any field Schola keeps, including a school's own fields: 38 ready-made ones (registrations, attendance, money, people, presenters, places), and *Build a report* for one's own, with columns, conditions, groups, counts, totals and averages, running totals and charts. Terms or fiscal years can be put side by side. A report can be kept for oneself or shared with everybody who sees reports.
- Every report, the treasurer's report and the offerings grid as an Excel workbook with real numbers, dates, formulas and Excel's own charts; reports and the treasurer's report also as a PDF, and all of them as CSV. PDFs carry their own letters, so accented names print right.
- Reports show only what the account may see anyway. Somebody with the *Reports* role sees no phone numbers, addresses, birth dates or accessibility needs unless an administrator ticks *Private details in reports* for them under Users & roles. Every report file that is made is noted in the audit trail.
- *Reports → Things to check* compares the records with each other and lists likely slips: two classes in one room, missing dates or presenters, a number given twice, a free place while somebody waits, a person in two classes at once, attendance not taken, a payment that may be entered twice, checks not deposited. Nothing is changed by it.
- Calendar files (.ics) to import into Google Calendar, Outlook, Thunderbird, Apple Calendar and others: all classes, those found, or one on the website; one's own classes after registering; and the term's schedule for the staff. The steps for each program are beside the button. Meetings called off are left out.
- *Copy a whole term* on Offerings: all or some offerings to another term as drafts, on the same days of the week. The numbers are the next ones of the series, or the old ones with some characters changed: tap the places that change (a prefix, a suffix, or any others) and type what they become, so that 101, 102, 150 turn into 201, 202, 250. What stands for the old term in most numbers is marked to begin with: its number, code or year, or its season in any usual spelling (Spring, Sprg, Spr, Sp), which becomes the new season in the same style. Numbers with something else in those places stay as they are. Every new number is shown first, and one that is taken or given twice is not accepted. Everything is copied or nothing.
- The number of a term may be the same every year: 1 for each fall and 2 for each spring gives 101, 102 … every fall and 201, 202 … every spring. *Add next term* suggests the number the same season had before; a school that has counted on so far (1, 2, 3, 4) goes on counting. Terms are listed and compared by their dates, no longer by their numbers. No database update is needed.
- *Catalog*: builds a term's printed catalog. Sections in any order: title page, contents, pages of the school's own text, officers and committees, offerings by kind, dates at a glance, presenters, directions and the registration form. Offerings, presenters, rooms and the form come from the records each time. The contents page and page numbers are made by themselves. A new catalog can begin with the sections and texts of an earlier one, to be read again.
- The catalog as a PDF: normal, *Large print*, or *As a booklet* to fold. The pages on the screen are the pages of the PDF.
- *Things to check* in the catalog: missing texts, presenters and pictures; numbers used twice; two offerings in one room at the same time; weekdays that do not fit the date; meetings on a holiday or a day off; terms and years left over from an older catalog; pictures too small to print; letters the typeface does not have; drafts that would be left out.
- *Finish the catalog* keeps the PDF as it was printed. It can be offered to visitors of the website as a download. Afterwards Schola lists what is new, cancelled or different from the printed copy.
- Several people can work on a catalog at once: two sections are saved side by side, and nobody's change to the same section is overwritten without a word. An administrator can limit a catalog editor to certain sections and kinds of offerings (Users & roles); the database checks it too.
- *Catalog cover*: an editor for the front and the back with text, pictures, colored boxes and circles, the logo, a cloud of words from the term's titles, many small pictures, and QR codes. Drag things or move them with the arrow keys, line them up, undo and redo. Name of the school, term and address fill themselves in. It says what would look wrong on paper, such as pale letters or a picture that is too small.
- *Cover wizard*: choose what the cover shows, the colors and the letters, and take one of six proposals, or *Show others*. What comes out can be changed in the editor.
- *New colors for the whole cover* on Catalog cover: last term's cover in one of eight sets of colors with one press. Every color keeps its brightness, so the text stays as easy to read; pictures are not changed. *Undo* takes it back.
- Offerings with *No meetings*, such as a textbook that is ordered with the registration form. They no longer count as "to be announced", and nothing asks for their dates, room or presenter. They leave the website when registration closes or their term is over.
- The same event on two evenings, with the same text, is printed once in the catalog with both numbers and dates ("124/125"). The registration form still lists each one.
- Lines that tick several events at once, such as "All evening performances (7)": the number in brackets at the end of the title follows the term.
- Pictures can be uploaded for offerings, presenters, the school's logo and the cover, or chosen from those used before; web addresses still work. They are made smaller, and the place and time a phone writes into a photo are taken out. The logo stands on the website, too.
- Posters as files: all as one PDF, or a PDF for each in one zip file. With a QR code to the registration page where there is one.
- *Days off* under Terms & numbering, and public and religious holidays: a meeting that falls on one is pointed out while the dates are entered.
- What each meeting is about, and the fewest people an offering needs, for each offering.
- *Address labels* on People (30 to a sheet, Avery 5160), one label for people in the same home if wanted, and *Name tags* on Rosters (8 to a sheet, Avery 5395).
- In the Android and iPhone apps a file opens the phone's share window, where it is saved or sent; before, nothing arrived.
- *Confirmations*: an email for everybody who registers, also on paper or by phone, with what they have, what it costs, how to pay and a calendar file; and a printed letter for everybody who did not register online or cannot be emailed. All letters come as one PDF. The address shows through the window of a #10 envelope, and a slip at the foot goes with the check. Each registration notes when its confirmation was emailed, mailed or printed. The dashboard counts the letters still to be mailed.
- Sending emails from the school's own email account, in the online (Supabase) mode: an administrator sets up the function `school-mail` (guide, Part 4b) and switches sending on under *Settings → Email*, where a test can be sent first and Schola lists what will go out by itself. It is off to begin with, and off again after a backup is restored. In the other modes Schola prepares each email for one's own email program and never claims to have sent it.
- The weekly email goes out by itself on the day and at the time the school chooses, with a note on top if wanted. In a week without meetings it is left out.
- *Emails* (before: *Weekly email*): this week's email, *Write to a group* (the mailing list, a term, certain classes with or without their waitlist, or the presenters), and *Sent and waiting*: who got each email, who did not and why, with *Try the others again* and *Stop*.
- Emails to the people concerned when a day is called off, a place or a whole offering is cancelled, or somebody gets a place from the waitlist. Schola offers them, and staff press the button.
- Reminders before each meeting (off to begin with): the day before, or 2, 3 or 7 days before.
- *Enter paper form* emails the confirmation to everybody whose email address is typed in, without a further tick. The weekly email and other news have a tick of their own there, off to begin with. When somebody cannot be emailed, the screen says so, with the reason, and so does *Letters to mail*.
- *Enter paper form* says at the top when the chosen term cannot be registered for today (not open yet, closed or over). A form that could not be saved now brings the message into view; on a phone it appeared above the part of the form being looked at.
- Each person can be taken off the weekly email alone (on their record, and as the column *Weekly Email* in the CSV file). The weekly email has a link with which people take themselves off the list, and back on.
- *Send to the printer* on Posters and in the catalog emails the PDF to the print shop named in *Settings → Email*.
- A daily limit (400 to begin with) keeps the school's email account within what its provider allows; confirmations and notices go first. When the mailing list is longer than a day allows, Schola says how many days the weekly email takes, and goes on until everybody has it (six days at most). An email whose delivery is uncertain is never sent a second time by itself.

### Upgrading a Supabase project
- Projects made with an earlier build need `supabase/updates/schola-update-2.sql`, then `schola-update-3.sql`, `schola-update-4.sql`, `schola-update-5.sql` and `schola-update-6.sql` from the same folder (only those they do not have yet), each run once, **before** the new app is used with them. Version 2 also needs the `admin-users` function deployed again (guide, Part 11).
- CSV import: a column headed *Cell* or *Mobile* now goes to the cell phone instead of the phone.

### Changed
- Backups on an online project are left to accounts that may see every kind of record; a partial file would erase the rest when restored.
- Reports show no money figures, instead of zeros, to roles that the server does not show single payments.
- Offerings grid: once a presenter fee is recorded under Expenses for an offering, it replaces the planned fee in *Presenter's remuneration* and *Profit or loss*, so the pay is counted once. Figures that need records the person may not see (expenses, or meetings and attendance) are left blank instead of being worked out without them.
- The setup wizard no longer says demonstration records can be cleared from *Data & storage*; it explains how to take them out by restoring a backup made before adding them.
- Phones and tablets get their own layout by themselves, on the website and on the staff screens; nobody has to ask the browser for the "desktop site".
  - A table that does not fit is shown as one card per row, with the column headings beside the values and the buttons underneath, instead of having to be slid sideways. The month calendar becomes a list of the days with something on them. Printing still gives the table.
  - The staff menu opens from a *Menu* button up to a tablet's width (1,023 pixels), so that a tablet and a phone held sideways have the whole width for the page.
  - The registration list no longer squeezes the titles into a two-letter column on tablets.
  - With the *Largest* text the Offerings, registration and setup pages no longer run past the edge of a phone.
  - The website brings its own typeface (Inter) again, so that every device shows the same letters; since the rebuild each device had used its own.
  - Forms that open over the page always show their title and Close button, also while the browser's address bar is showing; buttons, tick boxes and their labels are at least 44 pixels high.
- The Offerings screen shows “—” instead of a count of 0 under *Enrolled* to roles that may not see registrations or class lists.
- Birth dates, accessibility needs and notes are shown and exported only to staff who may see contact details, on a single device as well as online.
- Toolchain: Electron 45, electron-builder 26, Vite 7, React Router 7, Vitest 5.
- When a change that touches several records stops part way, Schola now puts the records back for staff who are not administrators too (online, only administrators may write whole records back; the edited fields are changed back instead).
- Supabase setup guide: until 2.0.0 is released, the Site URL, the password reset link and `schola-install.sql` use the `main` address and branch.

### Removed
- The Schola 1.x screens and their bundled sample catalog.

## [1.4.0] - 2026-12-20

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
- **Android: this APK is release-signed** with the Schola release key. Android releases up to 1.3.5 were debug builds signed with a different key, so 1.4.0 cannot update them: uninstall the old app first, which erases the records stored in it. Export what you need (CSV buttons) before uninstalling. Later releases signed with the same key will update 1.4.0 in place.
