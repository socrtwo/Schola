# Setting up Schola with Supabase (online, for several people)

This guide is for the person who looks after Schola for the school. It walks
through putting the school's Schola data online in a **Supabase** project, so
that several staff members and volunteers can work on the same data from their
own computers, tablets and phones, each signing in with their own account, and
so that the public can register online.

You do not need to be a programmer for most of it. Part 3 (the staff accounts
function) is easiest with a little help from someone used to command-line
tools, but there is also a way to do it in the web browser.

Set aside about an hour. You need a web browser and an email address for the
school.

> **What Supabase is.** Supabase is a company that hosts databases on the
> internet. Schola keeps the school's data there in a PostgreSQL database, and
> the database itself checks every request against the roles you give each
> person in Schola. The school's data is stored by Supabase, so read their
> terms and privacy policy before you start.

---

## Before you start: cost and "pausing"

- **Free plan.** Supabase has a free plan that is enough for a small school.
  But a free project is **paused after about a week without use**. While it is
  paused nobody can sign in to Schola and the public registration form does
  not work. You restore it by hand (see Part 9). Free projects also have limits
  on size and on how many emails Supabase sends for you.
- **Paid plan.** A paid project is not paused and includes more (for example,
  automatic backups). Prices change, so check the current pricing on
  supabase.com before you decide.

You can start on the free plan and move to a paid plan later without moving
any data.

---

## Part 1. Create the Supabase project

1. Go to **supabase.com** and create an account. Use an email address that
   belongs to the school and that more than one person can reach (for example
   an "office@" address), so the school keeps access if a volunteer leaves.
   Turn on two-step sign-in for this Supabase account if it is offered (your
   account settings on supabase.com): anyone who can sign in there can see and
   change all of the school's data.
2. Choose **New project**.
   - **Name:** for example "Schola".
   - **Database password:** let Supabase generate a strong one and keep it in
     the school's password manager. Schola never asks for it; you only need it
     for the Supabase command-line tool.
   - **Region:** the one closest to the school.
3. Choose **Create new project** and wait until the project is ready (a few
   minutes).

## Part 2. Install Schola's tables

4. Get the file **`supabase/schola-install.sql`** from the same Schola release
   as the app you use. (It is in the `supabase` folder of the Schola source
   code.)
5. In the Supabase dashboard, open **SQL Editor** and choose **New query**.
6. Open `schola-install.sql` in a plain text editor, select everything, copy
   it, and paste it into the query box. Make sure you copied all of it: it is
   long, and it ends with the line `commit;`.
7. Choose **Run**. If the editor asks you to confirm because the query makes
   big changes, confirm: on a new project there is nothing to lose.
8. You should see a message like "Success. No rows returned".
   - If you see an error instead, nothing was installed (the file runs as one
     step: all or nothing). Check that you copied the whole file and run it
     again.
   - If the error says something "already exists", Schola's tables are
     already installed in this project. Do not run the file again.

*For developers:* instead of steps 4–8 you can run `supabase link
--project-ref YOUR-PROJECT-REF` and then `supabase db push` from the Schola
source folder; this applies the files in `supabase/migrations` in order.

## Part 3. Install the staff accounts function

Creating a sign-in account for someone else needs Supabase's **secret** key,
which must never be in the Schola app. So Schola includes a small program,
`admin-users`, that runs on Supabase's servers. When an administrator adds a
staff member in Schola, this program checks that the person asking really has
permission to manage users, and only then creates the account. It uses the
project's own settings, which Supabase gives it automatically: you do not type
any keys.

Without it, everything else in Schola works, but adding staff members shows a
message that the function is not installed.

**Option A: with the Supabase command-line tool**

9. Install the Supabase command-line tool (see "Supabase CLI" in Supabase's
   documentation for your computer).
10. In a terminal, in the Schola source folder (the one that contains the
    `supabase` folder), run:
    ```
    supabase login
    supabase link --project-ref YOUR-PROJECT-REF
    supabase functions deploy admin-users
    ```
    YOUR-PROJECT-REF is the part of your Project URL before `.supabase.co`
    (for `https://abcdefghijklmnop.supabase.co` it is `abcdefghijklmnop`).

**Option B: in the web browser**, if your dashboard offers it

9. In the dashboard, open **Edge Functions** and choose to deploy a new
   function using the editor.
10. Name it exactly **`admin-users`**, replace the example code with the whole
    of `supabase/functions/admin-users/index.ts`, and deploy it.

The function checks for itself that the caller is a Schola administrator, so
it is safe with Supabase's "Verify JWT" setting for the function either on
(the default) or off. If adding a staff member fails with a message about
signing in even though you are signed in as an administrator, turn that
setting off for `admin-users` (or deploy with `supabase functions deploy
admin-users --no-verify-jwt`).

## Part 4. Sign-in and email settings

11. Open **Authentication → URL Configuration**.
    - **Site URL:** the address where people use Schola on the web:
      `https://socrtwo.github.io/Schola/` (or the address of the school's own
      copy, if it has one).
    - **Redirect URLs:** add `https://socrtwo.github.io/Schola/**` (or your own
      copy's address followed by `**`). If someone tests Schola on their own
      computer, also add `http://localhost:5173/**`.

    Email links (invitations, password resets) open the web version of
    Schola. This is also true for people who use the desktop or phone app:
    they set their password in the web page, then sign in in their app as
    usual.
12. **Email sending.** Supabase's built-in email service is meant for trying
    things out: it sends only a few emails per hour, and they may land in spam
    folders. Before you invite staff, set up the school's own email service
    under **Authentication → Emails → SMTP Settings** (your email provider can
    tell you the settings).
13. **Recommended: password reset links that work on any device.** As
    installed, a password reset link only works in the same web browser where
    "Forgot password" was chosen. Many people ask on a computer and open the
    email on a phone, so change the email: open **Authentication → Emails →
    Templates → Reset Password** and change the link to:
    ```
    https://socrtwo.github.io/Schola/#/reset-password?token_hash={{ .TokenHash }}&type=recovery
    ```
    (with your own copy's address instead, if the school has one). In the
    template that is the `href="..."` of the link; keep the rest of the email
    as you like it.
14. **"Confirm email"** (under **Authentication → Sign In / Providers →
    Email**) is on by default. You can leave it on. It only matters for the
    first administrator: with it on, you must click the link in a confirmation
    email before you can sign in (Part 6).

## Part 5. Connect Schola to the project

15. In the dashboard, find the **Project URL** and the **public key**. Choose
    **Connect** at the top of the project page, or look in **Project Settings
    → API** (newer dashboards: **Data API** for the URL and **API Keys** for
    the keys). The public key is called the **anon** key or, in newer
    projects, the **publishable** key (it starts with `sb_publishable_`).
    Schola accepts either.

    > **Never** use the **service_role** key or a **secret** key (starting with
    > `sb_secret_`). They bypass every protection. Schola refuses them, and
    > they must never be typed into Schola, emailed or saved in a shared file.
    > If one is ever exposed, create a new one in the dashboard at once.

    The public key is safe to use in Schola: it is public by design and only
    lets people do what the database rules allow.
16. In Schola's setup wizard, choose **Supabase (online, for several people)**,
    paste the Project URL and the public key, and choose **Test connection**.
    - "Connected. Schola's tables are installed..." means all is well.
    - "...does not have Schola's tables yet..." means Part 2 is not done (or
      a newer Schola needs newer tables: see Part 11).
    - "...may be paused..." means the project is paused (Part 9).
    - "Supabase did not accept the key..." means the key was not copied
      completely, or belongs to another project.

## Part 6. The first administrator

17. Do this right after installing. In the setup wizard choose **Create the
    first administrator** and enter your name, email address and a password.
    This works only while the school has no administrator.
18. If "Confirm email" is on, Schola tells you to check your email. Click the
    link in the email, then sign in to Schola with the email address and
    password you chose. Your first sign-in makes you the administrator.
19. Then turn off public sign-ups: **Authentication → Sign In / Providers →
    "Allow new users to sign up"** off. Administrators can still add staff
    through Schola. (A login made by signing up has no access to any of
    Schola's data, but turning sign-ups off keeps the list of logins tidy.)

## Part 7. Staff members and volunteers

20. In Schola, add each staff member or volunteer with their name, email
    address and roles. Schola emails them an invitation; the link lets them
    choose their password. (Or give them a starting password in person and ask
    them to change it after signing in.)
21. Give each person only the roles they need. The roles decide what the
    database lets them see and change.
22. When someone leaves, turn their account off in Schola. Their past work
    stays in the records. The last active administrator cannot be turned off,
    lose the administrator role or be removed, so the school can never lock
    itself out.

## Part 8. Backups

23. Use Schola's own backup command regularly (for example every week, and
    before big changes such as the start of registration) and keep the backup
    files somewhere safe, away from the computer.
24. Supabase's own backups depend on the plan. Check what your plan includes;
    on the free plan, do not count on any.
25. Restoring a backup replaces the school's data. Ask for help before you
    restore.

## Part 9. "Schola cannot reach its Supabase database"

If Schola says the project **may be paused**:

26. Sign in at supabase.com, open the project, and choose **Restore project**.
    It takes a few minutes. The data is kept, but Supabase does not keep
    paused free projects forever: read the notice on the project page.
27. Try again in Schola. Nothing was saved while the project was paused, so
    redo the last change if needed.

If it says it **cannot reach** the database, check the internet connection.
If it says your **sign-in has expired**, sign in again.

## Part 10. What protection this gives, and what it does not

**What the database enforces, for everyone, whatever app or tool they use:**

- Every request is checked by the database itself (PostgreSQL "row level
  security") against the roles you give each person in Schola, with the same
  roles and permissions as everywhere else in Schola. Someone who changes
  the app or calls the database directly still gets only what their roles
  allow.
- People without the "see contact details" permission get the list of people
  with email addresses, phone numbers, addresses, birth dates, emergency
  contacts, accessibility needs, notes and sensitive custom fields left out,
  by the database, not just hidden on the screen.
- Presenters see only their own offerings and rosters.
- Visitors to the public registration page can only read the school's public
  information and published catalog, and submit a registration. They cannot
  read any person, registration or payment. The registration rules (places,
  waitlist, prices, deadlines, late fees) are applied by the database, so a
  full class cannot be overfilled even when many people register at once.
- The last active administrator cannot be removed, turned off or lose the
  administrator role, and their login cannot be deleted.
- Passwords are handled by Supabase's sign-in service; Schola never sees or
  stores them.
- Files and pictures (attachments) are kept in a private storage area that
  only signed-in staff with permission can open. Pictures for the public
  catalog must therefore be web addresses, not attachments.
- Only the public key is in the app; the secret key stays on Supabase's
  servers.

**What it does not do:**

- It cannot protect against weak or shared passwords, or against someone who
  has legitimate access copying data. Give each person their own account and
  only the roles they need.
- The Project URL and the public key are not secrets: anyone who uses the
  school's public registration page can see them. The protection comes from
  the database rules above, not from hiding the key.
- Anyone who can sign in to the school's **Supabase dashboard** can see and
  change everything, bypassing Schola's roles. Keep that sign-in to as few
  people as possible, with a strong password and two-step sign-in.
- Schola does not offer two-step sign-in for staff accounts at this time.

## Part 11. Updating Schola later

28. When a new Schola release adds files to `supabase/migrations`, run only
    the **new** files, in name order, in the SQL Editor (or run `supabase db
    push`). Do not run `schola-install.sql` again: it is for new projects
    only (it stops with "already exists" and changes nothing).
29. If the release changed `supabase/functions/admin-users`, deploy the
    function again (Part 3).

---

## Notes for technical helpers

- **Tables.** One table per Schola collection, with the field names in
  snake_case (`people.first_name`, ...); sign-in accounts are in `app_users`,
  linked to Supabase's `auth.users`. The `settings` table has one row (id
  `settings`). An `extra` column keeps any value that does not fit its column,
  so nothing Schola stores is lost. There are deliberately no foreign keys
  between Schola's tables (Schola copies data between storage modes one
  collection at a time); every reference column is indexed. Text columns use
  the "C" collation so sorting matches the app; for alphabetical reports use
  `order by last_name collate "und-x-icu"`.
- **Reports.** Read-only SQL in the SQL Editor is safe. Avoid changing data in
  the Table Editor: the database still applies its checks, but Schola's
  screens add checks of their own.
- **Live updates.** Changes made by one person appear on other people's
  screens within seconds (Supabase Realtime). If Realtime is not available,
  Schola checks for changes every 30 seconds instead.
- **Roles.** `supabase/migrations/*_role_permissions.sql` is generated from
  Schola's role definitions by `node scripts/gen-supabase-permissions.mjs`;
  the generated files must not be edited by hand.
- **Tests.** `bash tests/supabase/run-db-tests.sh` runs all of this SQL
  against a temporary local PostgreSQL (and PostgREST, if `POSTGREST_BIN` is
  set). It never touches a real Supabase project.
