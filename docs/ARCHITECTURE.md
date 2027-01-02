# Schola 2 architecture

Schola 2 is one app (web/PWA, Windows/macOS/Linux desktop, Android/iOS) that
can keep its data in several places and move between them.

## Layers

```
src/core/      model, rules and contracts; no React screens, no storage code
src/storage/   one folder per storage mode (connector), backup, switching, imports
src/ui/        shared UI kit (forms, modals, toasts, layout)
src/app/       shell: bootstrap, routing, navigation, sign-in guard
src/pages/     screens (public/, auth/, setup/, admin/)
supabase/      SQL migrations, policies and functions for the hosted mode
tests/         conformance suite, helpers, unit and component tests
```

Screens use only `src/core/react.tsx` hooks (`useQuery`, `useRecord`,
`useSettings`, `usePermission`, `useSave`/`useAction`) and pure functions in
`src/core/`. A screen never imports a connector.

## Storage modes

| Mode (`StorageKind`) | Runs in | Many users | Permissions enforced | Public online registration | Scheduled jobs |
|---|---|---|---|---|---|
| `browser` (IndexedDB) | every build | no | no (lock only) | no | no |
| `sqlite-file` (Schola database file) | desktop; browser via OPFS | no | no (lock only) | no | no |
| `supabase` | every build | yes | **yes** (row-level security) | **yes** | **yes** (pg_cron + Edge Functions) |
| `google-sheets` | every build | yes | sheet sharing + Google sign-in | yes (Apps Script) | yes (Apps Script triggers) |
| `postgres`, `mysql` | desktop only | yes | database accounts | only if the server is reachable | only while a desktop runs it |
| `access` | Windows desktop only | fragile | no | no | no |

Phase 1–2 builds `memory`, `browser` and `supabase`. The others follow the
same contract (`src/core/store.ts`) and must pass
`tests/conformance/dataStore.ts`.

**Switching modes** = copy every collection (and attachment) from the current
store into the new one with `src/storage/switch.ts`, verify counts and the
checksum, then save the new `StorageConfig`. The old store is never changed or
deleted. The same code restores a backup file (`src/core/backup.ts`).

## Data rules every part must keep

- **Model:** `src/core/model.ts` is the only definition of records. Do not add
  fields elsewhere; propose model changes instead.
- **IDs:** client-made UUIDs (`newId()`); `stableId()` for repeatable imports.
- **Money:** integer cents (`Cents`); parse with `parseMoney`, show with `formatCents`.
- **Dates:** `ISODate` strings in local calendar time (`localISODate()`), never `Date` objects in records.
- **Versions:** pass `expectedVersion` when saving a record the person edited in a form;
  on `ConflictError` keep their input and ask them to reload.
- **Honest saves:** show "Saved" only after the store confirms (`useSave`). On failure,
  keep the person's input and show the reason (`describeError`).
- **People:** never treat two people as the same because names match
  (`samePerson`, `possibleDuplicate` in `src/core/people.ts`). Merging is a staff action.
- **No real personal information** anywhere in the repository: demo and test data use
  fictional names, `example.org` addresses and 555-01xx phone numbers.
- **Audit:** create/update/delete of people, registrations, payments, expenses, settings,
  users, imports, restores and storage switches add an `audit` record.

## Registration rules (the same in the app and in the Supabase function)

1. **Window:** `registrationWindow()` in `src/core/deadlines.ts` decides open / late /
   closed / not yet open / ended. Late registration adds `lateFeeCents` once per registration.
2. **Person:** look for an existing person with `samePerson()` (same name AND same email
   or phone). If none, create a new person. Never attach a registration to someone
   because only the name matches.
3. **Price:** `memberFeeCents` when the person is a member and it is set, else `feeCents`.
4. **Capacity:** counts enrollments with status `enrolled`. When full: waitlist
   (`status 'waitlisted'`, next `waitlistPosition`) if `waitlistEnabled`, else refuse
   that offering with a clear message. Capacity `null` = no limit.
5. **No double enrollment:** the same person cannot hold two non-cancelled enrollments
   in one offering.
6. **Records written:** one `registrations` row (with `confirmationCode`, `totalCents` =
   enrolled prices + late fee), one `enrollments` row per offering, and, when money came
   with it (paper form, staff entry), one `payments` row. On any failure nothing is kept
   (transaction, or undo of the rows already written).
7. **A person from the school's list** (`personId` in the request, only while
   `settings.directory.enabled`): that record is used as it is and never changed; what
   else was sent about the person is ignored, and the price follows the membership on file.
   With `phoneCheck` the last four digits of a phone number on file are needed. Merged
   and `unlisted` people cannot be found or registered this way.
8. **Lines such as 001** (`directory.passes`) are only a quick way to tick events of some
   kinds. What is saved is one enrollment per event, at the event's own price.
9. **Helpers:** `schedule.ts` (meeting dates, "this week"), `numbering.ts` (offering numbers).

## Roles

`src/core/roles.ts` is the single permission table (18 roles and
two add-ons: `catalog-details`, which counts only with `catalog-editor`, and
`reports-private`, only with `reports`; which role
suits which job is in [JOB-ROLES.md](JOB-ROLES.md)). `accountChangeProblem()` keeps
someone who manages accounts without being an administrator from becoming one or
changing one; the screens, the device lock, the database and the `admin-users`
function all check it. Screens hide
what the user may not do; Supabase enforces the same table in SQL generated
from that file. In browser/file modes sign-in is a convenience lock and the
UI says so (`AuthProvider.enforced === false`).

## The council's work and the website

| Rules (`src/core/`) | Screens |
|---|---|
| `bookings.ts`: proposed → tentative → accepted, what is still missing, clashes | Booking grid |
| `rooms.ts`: what a room needs at each meeting | Room setups |
| `finance.ts`: funds, accounts by way of paying, transfers, budget, the council's report | Treasurer's report, Thank donors, Expenses |
| `announcements.ts`: texts to read aloud | Mealtime announcements |
| `site.ts`: public pages, officers, directions, recordings, awards, what is called off | Website and the public pages |
| `access.ts`: the council's approval of each account | Approve access |
| `directory.ts`: finding yourself in the list, what is hidden, the lines 001–003, student IDs | Registration, Settings (Registration list), People, the printed form |
| `lists.ts`: small ordered lists kept in the settings, saved with conflict checks | Website, Treasurer's report |

| `reports/`: any field of any kind of record (see below) | Reports |
| `recordsCheck.ts`: records that do not fit together | Reports (Things to check) |
| `calendar.ts`: meetings as an iCalendar file | The class list, the confirmation, Schedule |
| `renumber.ts`, `seasons.ts`: offering numbers with only some characters changed, the season among them | Offerings (Copy a whole term) |
| `termOrder.ts`: terms by their dates, and the number a further term gets | Every list of terms, Terms & numbering, setup wizard, reports |
| `labels.ts`: the sheets and what is written on them | People (Address labels), Rosters (Name tags) |
| `catalog/`: the printed catalog and its cover (see below) | Catalog, Catalog cover, the website's download |
| `page/`: pages as drawings: text that flows, pictures, QR codes, folded booklets | Catalog, Catalog cover, Posters as PDF files |
| `holidays.ts`: public and religious holidays, and the school's own days off | Catalog (Things to check), Terms & numbering (Days off), offerings |

- `toPublicSite()` decides what visitors see. In Supabase the function `public_site()`
  gives the same (`tests/supabase/transfer-db.test.ts` compares the two): only published
  pages, positions and videos, and never notes, unpublished names or who called a class off.
- `directory.ts` decides what a search shows. In Supabase `public_find_people()` and
  `public_person_places()` follow the same rules (`tests/supabase/db/60-find-yourself.test.sql`,
  `sql-crosscheck.test.ts`). Contact details are masked before they leave the database,
  never in the browser.
- A class called off is a `sessions` row with `held: false` and a reason; the website,
  the announcements and the weekly email read it from there.
- An overpayment given to the school is two `payments` rows that cancel out (less on the
  registration, a donation of the same amount), so the money received does not change.
- A role that the server does not show single payments (`executive`, for example) sees no
  sums, instead of sums of nothing; it reads the reports filed under Council records.

## Reports

A report is data, not code: a `ReportDefinition` (`src/core/reports/types.ts`) names a
subject, columns, conditions, groups, figures, terms to compare and a chart. `run.ts`
turns it and the records into a `ReportDoc`, and everything that shows a report starts
from that: the screen, `src/files/pdf.ts` and `src/files/xlsx.ts`.

- `subjects.ts` and `fields.ts` list the fields. A new field in the model belongs there too;
  the school's own fields are added by themselves.
- `access.ts` leaves out subjects and fields the account may not see; private details need
  `people.viewContact`, which `reports-private` adds to the reports role. A figure whose records are not all readable is left blank, never zero.
- `ready.ts` holds the ready-made reports, as definitions; `savedReports` holds those people
  keep: what they ask for, never the figures.
- The PDF and Excel code is loaded when a file is asked for (`await import`). The bars and
  lines come from one place (`scene.ts`), so the screen and the PDF show the same chart.
- Calendar files write each meeting by itself in universal time instead of a repeat rule:
  every program reads that the same way, and a skipped or moved date needs no exception.
  Without a known time zone the clock time is written.

## The catalog, the cover and posters as files

A page is data: a `Page` (`src/core/page/types.ts`) is a list of marks (text, picture,
shape, line, QR code) at places in points. `PageView` draws it on the screen as SVG and
`src/files/pagePdf.ts` in the PDF, with the same letters, so both show the same page.

- `src/files/typefaces/` holds the typefaces, measures words the way the PDF will, and says
  which letters a typeface lacks. They are loaded when needed; `src/files/fonts/` has the files and their license.
- `catalogs` has one record per term: the look, the sections in order, the cover, and a note
  of the copy that was printed. Offerings, presenters and rooms are not copied into it;
  `layout.ts` makes their pages from the records each time. Finishing keeps the PDF as an
  attachment and what it said about each offering, which `changes.ts` compares with today.
- Save through `change.ts`: it puts one section, the look or the cover into the newest copy,
  so that several people can work at once. When somebody else changed the same part it
  throws a `ConflictError` and saves nothing.
- `limits.ts` holds the parts an editor may change. They count only while the catalog
  editor's role gives the permission. `schola_guard_catalogs()`, `schola_guard_offerings()`
  and `schola_guard_presenters()` check the same online.
- `checks.ts` lists what is probably wrong. A new kind of problem belongs there.
- `templates.ts` holds the wizard's covers. `hardToRead()` must find nothing on any of them
  (`tests/catalog/cover.test.ts`). `recolor.ts` gives a finished cover other colors and keeps
  the brightness of each one.
- An offering without meetings, such as a textbook, is `{ kind: 'tba', never: true }`; ask
  `noMeetings()` before saying that dates are still to be announced.
- A picture is an attachment or a web address (`PictureRef`). Use `PictureField` and
  `saveWithPicture` (`src/ui`), which store the file, save the record and take the old file
  away in an order that never leaves a record without its picture. Pictures are made smaller,
  and lose the place and camera details inside them, before they are stored.
- A picture from another website that does not let itself be copied shows on the screen
  and is missing from a PDF; the screens say so.

## Emails and letters

- `src/core/mail/` holds all the rules and wording, without a screen or a
  server: what a confirmation says (`facts.ts`, `words.ts`, `confirmation.ts`),
  who can be emailed and who needs a letter (`needs.ts`), groups (`group.ts`),
  when the weekly email and reminders are due (`due.ts`), the printed letter
  (`letter.ts`), and the engine (`engine.ts`), which answers requests, plans
  what goes by itself and empties the queue (`queue.ts`).
- Screens use `useMail()` (`MailService`, or null where no server sends) through
  `src/pages/admin/mail/`. `SendDialog` shows every email before it goes, and
  falls back to one's own email program. Say "on the way" only when the server
  took it, and "sent" by staff only when staff say so.
- In Supabase the function `school-mail` (`src/server/`) runs the same engine
  with its queue in the database. Only it can read the mail account, whose
  password is a secret of the project. The function checks the caller's roles
  (`MAY_SEND`), and `mail_*` functions in the database check them again.
- `settings.communications` says what is sent and how; **whether** anything is
  sent is a switch on the server and not a setting, so a restored backup never
  starts sending.
- A mailing has a key, so that it is planned only once. An email leaves the queue
  only when the account took it, refused it, or it is too late for it. When the
  connection breaks after an email was handed over, it counts as not delivered
  and is not repeated by itself.
- Tests never send anything: `tests/helpers/memoryMail.ts` is a server in memory.

## Accessibility (students and volunteers are older adults)

- Base text 18px; targets at least 44×44px; visible focus; WCAG AA contrast.
- Plain language, no jargon; error messages say what to do next.
- Every form field has a visible label; errors are announced (`role="alert"`).
- The shell offers larger text and high-contrast settings, remembered per device.

## Addresses

`#/` the school's first page (or the offerings, when it has none), `#/donate`, `#/classes`
public offerings, `#/register` online registration, `#/page/…`, `#/who-we-are`,
`#/directions`, `#/recordings` and `#/awards` the school's website, `#/signin`,
`#/setup`, and the editors' screens under `#/admin/…` (see `src/app/routes.tsx`).

## Tests

- `npm test` runs everything under `tests/` and `src/**/*.test.ts(x)`.
- Every connector runs `runDataStoreConformance`.
- Pure logic gets unit tests; screens get component tests with
  `tests/helpers/renderWithSchool.tsx` (in-memory store, chosen roles).
- `npm run check:screens` opens every page of the built website in Chrome at the
  sizes of phones and tablets, with standard and with the largest text, and
  fails when something is cut off, off the screen, only reachable by sliding
  sideways, or too small for a finger. It runs on every push. Wide tables go in
  `TableBox` (`src/ui/TableBox.tsx`), which shows them as cards where they do
  not fit.
- `npm run typecheck` and `npm run build` must pass.

## Shared entry points (keep these names and signatures)

| Module | Exports | Used by |
|---|---|---|
| `src/core/registration.ts` | `createLocalPublicApi(store)` (plus the staff registration service) | memory/browser connectors, staff entry screens |
| `src/core/publicRegistration.ts` | `PublicRegistrationApi` and its types | public pages (`usePublicApi()`), Supabase connector |
| `src/core/audit.ts` | `recordAudit(store, user, entry)` | every screen that changes audited records |
| `src/storage/registry.ts` | `ConnectorModule` (`createStore`, `createAuth`, `createPublicApi`, `testConnection?`), `loadConnector`, `loadStorageConfig`, `saveStorageConfig` | app bootstrap, setup wizard, Data & storage |
| `src/storage/siteConnection.ts` | `loadSiteConnection`: the school a published website belongs to (`schola-connection.json`, filled in by `scripts/site-connection.mjs`); used only where nobody chose a storage mode on the device | app bootstrap |
| `src/storage/localAuth.ts` | `createLocalAuth(store)` | browser (and later file) connectors |
| `src/storage/backup.ts` | `createBackup`, `parseBackup`, `restoreBackup`, `backupFileName` | Data & storage, setup wizard |
| `src/storage/switch.ts` | `copyAll`, `switchStorage` | Data & storage, setup wizard |
| `src/storage/demo.ts` | `buildDemoData`, `loadDemoData` | setup wizard, Data & storage, the demonstration, tests |
| `src/app/demoSchool.ts` | `fillDemo`: the school that `…/?demo` opens, in memory. `keepStorageConfig` in `registry.ts` makes sure that it never replaces a device's own choice | `src/app/bootstrap.ts` |
| `src/storage/legacyV1.ts` | `hasLegacyV1Data`, `importLegacyV1` | setup wizard, Data & storage |
