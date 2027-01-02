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
   code.) Until Schola 2.0.0 is released, take it from the `main` branch:
   https://github.com/socrtwo/Schola/blob/main/supabase/schola-install.sql
   (on that page, the **Raw** button shows the plain text to copy).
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

The function checks for itself that the caller is a Schola administrator or
information manager (who cannot add administrators), so it is safe with Supabase's "Verify JWT" setting for the function either on
(the default) or off. If adding a staff member fails with a message about
signing in even though you are signed in, turn that
setting off for `admin-users` (or deploy with `supabase functions deploy
admin-users --no-verify-jwt`).

## Part 4. Sign-in and email settings

11. Open **Authentication → URL Configuration**.
    - **Site URL:** the address where people use Schola on the web. Until
      Schola 2.0.0 is released, that is `https://socrtwo.github.io/Schola/main/`;
      after the release it is `https://socrtwo.github.io/Schola/` (or, either
      way, the address of the school's own copy, if it has one).
    - **Redirect URLs:** add `https://socrtwo.github.io/Schola/**` (or your own
      copy's address followed by `**`). This one line covers both addresses
      above, so it does not need changing after the release. If someone tests
      Schola on their own computer, also add `http://localhost:5173/**`.

    Email links (invitations, password resets) open the web version of
    Schola. This is also true for people who use the desktop or phone app:
    they set their password in the web page, then sign in in their app as
    usual.
12. **Supabase's own emails** (invitations, password resets; the school's
    emails are Part 4b). Supabase's built-in email service is meant for trying
    things out: it sends only a few emails per hour, and they may land in spam
    folders. Before you invite staff, set up the school's own email service
    under **Authentication → Emails → SMTP Settings** (your email provider can
    tell you the settings).
13. **Recommended: password reset links that work on any device.** As
    installed, a password reset link only works in the same web browser where
    **Forgot password?** was chosen. Many people ask on a computer and open the
    email on a phone, so change the email: open **Authentication → Emails →
    Templates → Reset Password** and change the link to:
    ```
    https://socrtwo.github.io/Schola/main/#/reset-password?token_hash={{ .TokenHash }}&type=recovery
    ```
    That is the address until Schola 2.0.0 is released. After the release,
    take out `main/`:
    ```
    https://socrtwo.github.io/Schola/#/reset-password?token_hash={{ .TokenHash }}&type=recovery
    ```
    (If the school has its own copy, use its address instead.) In the
    template that is the `href="..."` of the link; keep the rest of the email
    as you like it.
14. **"Confirm email"** (under **Authentication → Sign In / Providers →
    Email**) is on by default. You can leave it on. It only matters for the
    first administrator: with it on, you must click the link in a confirmation
    email before you can sign in (Part 6).

## Part 4b. Let Schola send the school's emails

You can do this at any time after Part 6. Until then Schola prepares every
email, and staff send it from their own email program.

With this part done, Schola sends by itself: a confirmation to everybody who
registers (also on paper or by phone), the weekly email, and reminders if the
school wants them. Notices that a class is called off, letters to a group, and
files for the printer go out when somebody presses a button.

> Everybody in the school's list with an email address can get these emails.
> Do not switch sending on in a project that you only try out with the records
> of real people. Made-up people with `example.org` addresses are safe.

**A. The tables.** They must have version 7. A project that you set up with an
older file needs `schola-update-7.sql` first (Part 11).

**B. An email account for the school.** Use one that belongs to the school, not
to a person. For Gmail or Google Workspace:

1. Sign in to that Google account and switch on **2-Step Verification**
   (Google Account → Security).
2. Open `https://myaccount.google.com/apppasswords`, type a name such as
   `Schola`, and choose **Create**. Google shows a password of 16 letters, once.
   This *app password* is what Schola needs, not the password you sign in with.

Another provider works too, if it offers SMTP on port 465 (ask for "the SMTP
server with SSL on port 465"). Supabase blocks the ports 25 and 587.

**C. Install the function `school-mail`.** One of these two ways.

*In the web browser, on a computer:*

1. In the Supabase dashboard open **Edge Functions**, then **Deploy a new
   function → Via Editor**.
2. Name it exactly `school-mail`.
3. Delete the example code. Paste the whole of
   [`supabase/functions/school-mail/index.ts`](../supabase/functions/school-mail/index.ts)
   (on GitHub, the button **Copy raw file** copies it).
4. Choose **Deploy function**.
5. Open the function, then **Details**, and switch **Verify JWT** (also called
   "Enforce JWT verification") **off**. The function checks by itself who is
   calling. Mail programs must reach it without an account when somebody
   presses their "unsubscribe" button.

*On a phone or in a terminal, for example Termux.* The code is too long to
paste on a phone, so a small installer fetches it.

1. In the dashboard open your picture → **Account preferences** → **Access
   Tokens** → **Generate new token**. Limit it to this project and to the
   permission **Edge Functions: Read and write** (*Read only* is not enough, and
   *Edge function secrets* is something else), and let it expire soon. Do not
   show it to anyone. Keep the page open.
2. In the terminal, with your own project's reference (the part of the Project
   URL before `.supabase.co`):
   ```
   pkg install -y curl
   curl -fsSLO https://raw.githubusercontent.com/socrtwo/Schola/main/scripts/install-school-mail.sh
   bash install-school-mail.sh YOUR-PROJECT-REF
   ```
3. When it asks, press **Copy** beside the token, come back, paste it, and press
   Enter. Nothing shows while you paste. If the wrong thing was on the
   clipboard, it says so and asks again.
4. It ends with `DONE`, or says what is left to do. Then delete the token on the
   page where you made it.

To check it, open `https://YOUR-PROJECT-REF.supabase.co/functions/v1/school-mail`
in a web browser. `Use POST.` means that the function answers and **Verify JWT**
is off. A message about a missing authorization header means that it is still on.

**D. Tell the function about the email account.** In the dashboard open **Edge
Functions → Secrets** and add:

| Name | Value |
| --- | --- |
| `MAIL_USER` | the school's email address, for example `office@example.org` |
| `MAIL_PASSWORD` | the app password from step B (spaces do not matter for Google) |
| `MAIL_HOST` | the provider's SMTP server. Not needed for an address ending in `@gmail.com`; for a school's own domain at Google: `smtp.gmail.com` |

Only if the provider asks for it: `MAIL_PORT` (465 if left out) and `MAIL_FROM`
(the sender's address, if it is not the one in `MAIL_USER`). Never type the
password anywhere else: not in Schola, an email or a file.

If Schola still says that the mail account is missing after you entered it,
install the function once more (step C): it may be running with the old secrets.

**E. Switch it on in Schola.** Open Schola at its web address, because the links
in the emails lead there. Go to **Settings → Email**.

1. It should say "Everything is installed". If not, it says what is missing.
2. Under **Send a test to** enter your own address and choose **Send the test**.
   Look in the spam folder, too.
3. Go through the choices below it: confirmations, weekly email, reminders,
   whose name, the printer. Save.
4. Choose **Switch sending on…**. Schola lists exactly what will go out by
   itself. Nothing goes to people who registered before that moment; you can
   send those on the **Confirmations** screen.

**F. The clock.** A clock in the database wakes the function every minute. If
Settings → Email says that it is not set: in the dashboard open **Database →
Extensions**, switch on `pg_cron` and `pg_net`, then switch sending off and on
again in Schola.

Good to know:

- **Limits.** Google lets an ordinary account send about 500 emails a day.
  Schola sends 400 at most unless you change it, and keeps some of them free for
  confirmations and notices. The rest waits for the next day.
- **More than about 350 addresses on the mailing list?** Then an ordinary Google
  account needs several days for each weekly email. Schola says so under
  Settings → Email. Use a service that is made for sending, and keep the
  ordinary account for reading the answers:
  - *Amazon SES* or *SMTP2GO*, for example. Both take emails on port 465. With
    SES, a new account only sends to its own verified addresses until Amazon
    approves it.
  - Whoever looks after the school's web address adds the few DNS lines that the
    service shows (DKIM, SPF). Without them, emails land in spam.
  - The secrets: `MAIL_HOST`, `MAIL_USER` and `MAIL_PASSWORD` are the ones of
    the service's SMTP page, **not** those of your mailbox. `MAIL_FROM` is the
    school's address, for example `news@example.org`.
  - In Schola, under Settings → Email, enter the school's mailbox at *Replies go
    to*, and a higher number at *The most emails a day*, below the service's limit.
  - These services close accounts that write to people who did not ask for it.
    Put only people on the list who want it, and correct addresses that fail.
- **If something goes wrong.** *Emails → Sent and waiting* shows who got an
  email, who did not and why, with *Try the others again*. If the mail account
  refuses everything (the password was changed, say), the rest waits, and
  Settings → Email and the Emails screen say what the account answered.
- **"Sent" means that the school's email account took it.** If an address does
  not exist, that answer comes to the mailbox of the school's account.
- **Leaving the list.** The weekly email and letters to the mailing list have a
  link with which people take themselves off. Emails about their own
  registrations still come.
- **After a backup is restored**, sending is off, and what was waiting is
  stopped. Look at the records, then switch it on again.
- **What is kept.** The text of the emails and who got them stay in the database
  for a year. They are not in Schola's backup files.

## Part 5. Connect Schola to the project

15. In the dashboard, find the **Project URL** and the **public key**. Choose
    **Connect** at the top of the project page, or look in **Project Settings**
    (**Data API** for the URL and **API Keys** for the keys). The public key
    is called the **publishable** key (it starts with `sb_publishable_`) or,
    in older projects, the **anon** key. Schola accepts either.

    > **Never** use the **service_role** key or a **secret** key (starting with
    > `sb_secret_`). They bypass every protection. Schola refuses them, and
    > they must never be typed into Schola, emailed or saved in a shared file.
    > If one is ever exposed, create a new one in the dashboard at once.

    The public key is safe to use in Schola: it is public by design and only
    lets people do what the database rules allow.
16. Which way you connect depends on whether Schola already holds the
    school's records:
    - **A new school** (nothing entered in Schola yet): use the setup wizard,
      below. On a device where Schola has no records yet, Schola says "This
      school hasn't finished setting up yet": choose **Finish setting up
      (staff)**.
    - **Schola already holds the school's records** on this device: do not use
      the wizard (it will not offer to move them). Go to **Part 6b** instead.
17. In the setup wizard choose **Guide me step by step**. On the step "Where to
    keep the school's records" choose **Supabase (online, several staff, public
    online registration)**, paste the Project URL into **Project URL** and the
    public key into **Publishable key**, and choose **Test connection**.
    - "Connected. Schola's tables are installed. Next, create the first
      administrator account." means all is well.
    - "...does not have Schola's tables yet..." means Part 2 is not done (or
      a newer Schola needs newer tables: see Part 11).
    - "...may be paused..." means the project is paused (Part 9).
    - "Supabase did not accept the key..." means the key was not copied
      completely, or belongs to another project.
18. Choose **Next**. Schola saves this choice on this device and restarts with
    Supabase. Your answers so far are kept and the setup carries on there.

## Part 6. The first administrator

Until someone signs in, Supabase shows nobody any of the school's data, so
nothing about the school can be saved before the administrator account exists.
The wizard asks for it before it saves anything.

19. Do this right after installing. Carry on through the wizard (your school's
    name, terms, numbers, registration, kinds) to the step **The first
    administrator**. Enter **Your name**, **Email address**, **Password** and
    **Type the password again**, and choose **Create the administrator
    account**. This works only while the school has no administrator. If it
    already has one, Schola says so and offers **Sign in instead**: sign in
    with that administrator account and the setup carries on.
20. If "Confirm email" is on, Schola says that Supabase has sent an email to
    confirm the address. Click the link in the email. Then go back to the
    window where you were setting up, choose **I followed the link: sign in**,
    and sign in with the email address and password you chose. Your first sign-in makes
    you the administrator, and the setup carries on with your answers.
21. Choose **Next** through the remaining steps and **Finish setup**. Everything
    is saved as you.
22. Then turn off public sign-ups: **Authentication → Sign In / Providers →
    "Allow new users to sign up"** off. Administrators can still add staff
    through Schola. (A login made by signing up has no access to any of
    Schola's data, but turning sign-ups off keeps the list of logins tidy.)

## Part 6b. Moving records you already have into Supabase

If the school has been using Schola in this web browser (or on this device)
and you now want everything online, Schola copies the records for you. The
records where they are now are only read, never changed or removed.

23. Do Parts 1 to 4 first (Part 3 too, so you can add the staff afterwards).
    Do **not** run the setup wizard in the new project: the move brings the
    school's settings along.
24. On the device that has the records, open **Data & storage** (if Schola
    asks you to sign in, sign in as an administrator). Under **Backups** choose **Download a backup
    file** and keep the file somewhere safe, just in case.
25. Under **Move the data somewhere else**, at **Where should Schola keep the
    data?**, choose **Supabase (online, for several people)**. Enter the
    Project URL in **Project address (URL)** and the public key in **Public
    (anon) key**, and choose **Test the connection**.
26. Under **Your administrator account in that project**:
    - In a new project, Schola chooses **The project is new: create its first
      administrator account now**. Enter **Your name**, **Email address**,
      **Password** and **Type the password again**.
    - If the project already has an administrator, choose **Sign in with an
      administrator account that already exists in that project** and enter
      that account's **Email address** and **Password**.

    Supabase checks who is signed in, so Schola signs in to the project with
    this account to copy the records. The password is used only for this and
    is not kept.
27. Choose **Move the data…**, read the message, and choose **Copy, check and
    switch**. Keep the window open. Schola copies every record and attached
    file, reads everything back to check it, and only then switches over and
    reloads ("Moved and checked"). If anything goes wrong, Schola says so and
    nothing is switched.
    - If the project already holds Schola data, Schola asks **Replace the data
      that is already there?** Choose **Replace it with this data** only if
      you are sure that data does not matter.
    - If "Confirm email" is on and you created the first administrator here,
      Schola stops and says to confirm the address. Click the link in the
      email, then choose **Move the data…** again, this time with **Sign in
      with an administrator account that already exists in that project**.
28. **Staff accounts are not copied.** Online, each person signs in with their
    own account, so the accounts (and sign-in lock passwords) from the device
    are left behind. After the move, add the other staff on the **Users &
    roles** page (Part 7).
29. Other computers, tablets and phones: see Part 7, step 33.

## Part 7. Staff members and volunteers

30. In Schola, open **Users & roles** and choose **Add a person**. Enter their
    **Name** and **Email address**, tick their roles, and choose **Add this
    person**. If you leave **First password (optional)** empty, Supabase emails
    them a link to choose their own password. (Or give them a first password in
    person and ask them to change it after signing in.)
31. Give each person only the roles they need. The roles decide what the
    database lets them see and change.
    Several people can be **Catalog editor**. Each can correct titles, texts
    and pictures. To let one of them also change prices, dates and times,
    class sizes and offering numbers, tick **Catalog prices and dates** under
    that role; it is off unless you tick it. To let one of them work on some
    parts only, choose **Only the parts ticked below** under the same role and
    tick the sections of the catalog and the kinds of offerings.
32. When someone leaves, choose **Deactivate** next to their name. Their past
    work stays in the records. The last active administrator cannot be
    deactivated, lose the administrator role or be removed, so the school can
    never lock itself out.
33. **On each person's computer, tablet or phone**, the first time: open
    Schola. If the website is connected to the school (Part 7b), it opens the
    school by itself: the person chooses **Staff sign-in** and that is all.
    Otherwise, and in the desktop and phone apps, a device with no records of its own says "This school hasn't
    finished setting up yet": choose **Finish setting up (staff)** to open the
    setup wizard. Choose **Guide me step by step**, then **Supabase (online,
    several staff, public online registration)**, enter the same **Project URL** and
    **Publishable key**, and choose **Next**. Schola restarts, says **This
    school is already set up**, and offers **Sign in**: the person signs in
    with their own account. (If a device already holds Schola records of its
    own, ask for help instead: moving them there would replace the online
    records.)

## Part 7b. Let everybody see the school's website

Until now only the devices on which someone typed the Project URL and the key
open the school. Everybody else sees "This school hasn't finished setting up
yet". This part connects the website itself, so that a visitor who opens its
address sees the school, its offerings and online registration.

**Do Part 6 first.** Whoever opens a connected website of a school that has no
administrator yet could make themselves the administrator.

**On GitHub Pages** (the website published from the Schola repository, or your
own copy of it):

- On GitHub open the repository, then **Settings → Secrets and variables →
  Actions → Variables**, and add two **repository variables**:
  - `SCHOLA_SUPABASE_URL`: the Project URL (`https://….supabase.co`)
  - `SCHOLA_SUPABASE_KEY`: the **public** key (publishable, or anon)
- Then **Actions → Deploy Pages (versioned) → Run workflow**. A minute or two
  later the website shows the school. Later changes to Schola keep it.
- To disconnect the website, delete the two variables and run the workflow
  again. Nothing in the database changes.

**On any other web server:** edit the file `schola-connection.json` next to
Schola's `index.html`:

```
{ "supabase": { "url": "https://abcdefghijklmnop.supabase.co", "publicKey": "sb_publishable_..." } }
```

Good to know:

- Both values become visible to everybody. They are made for that; the database
  rules protect the records (Part 10). **Never** put a secret or service_role
  key there. Schola and the publishing step refuse one, but it would have been
  seen: replace it in Supabase at once.
- A device on which someone chose a place for the records keeps that choice.
- A browser that already holds Schola records of its own keeps showing those,
  with a note and the button **Open the online school**.
- Records of Schola 1.x in a browser are not touched. An administrator can still
  bring them over on that device under **Data & storage**.

## Part 8. Backups

34. Make a backup regularly (for example every week, and before big changes
    such as the start of registration): in **Data & storage**, under
    **Backups**, choose **Download a backup file**. Keep the files somewhere
    safe, away from the computer.
35. Supabase's own backups depend on the plan. Check what your plan includes;
    on the free plan, do not count on any.
36. Restoring a backup replaces the school's data. Ask for help before you
    restore. Under **Restore from a backup file** choose the file at **Backup
    file**, then **Restore this backup…** and **Replace everything**. Schola
    reads everything back to check it; if anything goes wrong, the data from
    before is put back. Online, **staff accounts are not restored**: each
    person keeps their own account, so the accounts stay as they are. A backup
    made on a device (or before the move) can be restored online the same way.

## Part 9. "Schola cannot reach its Supabase database"

If Schola says the project **may be paused**:

37. Sign in at supabase.com, open the project, and choose **Restore project**.
    It takes a few minutes. The data is kept, but Supabase does not keep
    paused free projects forever: read the notice on the project page.
38. Try again in Schola. Nothing was saved while the project was paused, so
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
- The publicity role is the one exception: it sees people's email addresses
  (for the weekly email), and nothing else from that list.
- Presenters see only their own offerings and rosters.
- Visitors to the public registration page can only read the school's public
  information and published catalog, and submit a registration. They cannot
  read any person, registration or payment, unless the school turns on the
  registration list (below). The registration rules (places,
  waitlist, prices, deadlines, late fees) are applied by the database, so a
  full class cannot be overfilled even when many people register at once.
- The last active administrator cannot be removed, turned off or lose the
  administrator role, and their login cannot be deleted.
- Passwords are handled by Supabase's sign-in service; Schola never sees or
  stores them.
- Files and pictures (attachments) are kept in a private storage area that
  only signed-in staff with permission can open. Visitors can open four kinds
  without signing in, because the website shows them: the school's logo, the
  large picture of the website, the
  pictures of published offerings and their presenters, and a finished catalog
  while *Visitors of the website can download the finished copy* is ticked.
- Only the public key is in the app; the secret key stays on Supabase's
  servers.

**If people find themselves in the school's list** (*Settings → Registration
list*, off for a new school):

- Anyone on the internet who types a whole name, or a building and unit, is
  shown who that is: the name, student ID and building, with the email
  address, phone numbers and unit partly hidden (the unit is shown when it was
  searched for). They can also see what that person is registered for, and
  register them.
- Nobody can page through the school's people: a search needs the whole first
  and last name, or the building and the unit. One visitor can make 120
  searches in ten minutes, all visitors together 2,000 in an hour.
- Payments, addresses, birth dates and notes are never shown.
- Safer: turn on **Ask for the last four digits of the phone number**. Then
  nobody sees or adds to a person's registrations without them. People without
  a phone number on file must then contact the office.
- Tell people that the school does this. For anyone who does not want to be
  found, tick **Leave out of the online registration list** on their record
  under *People*; they register with the paper form or at the office.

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

Some Schola updates need changes to the tables. If Schola says "The Supabase
project has an older version of Schola's tables", it needs this step.

39. Download a backup first (Part 8, step 34).
40. In Supabase, open **SQL Editor → New query**. Paste all of
    `supabase/updates/schola-update-2.sql` and press **Run**, once. Then do the
    same with `supabase/updates/schola-update-3.sql`, and then with
    `supabase/updates/schola-update-4.sql`, `supabase/updates/schola-update-5.sql`,
    `supabase/updates/schola-update-6.sql` and
    `supabase/updates/schola-update-7.sql`. Each takes the tables one version
    further, up to version 7, and keeps everything the school has entered. If
    something does not fit, the file stops with a message ending in "Nothing
    was changed". If it says "already has version …", there is nothing to do
    for that file: go on with the next one.
    - Run the update **before** the new Schola is put on the web. The older
      Schola keeps working with the updated tables; the newer one does not work
      with the older tables.
    - Do not run `schola-install.sql` again: it is for new projects only (it
      stops with "already exists" and changes nothing).
41. If the release changed `supabase/functions/admin-users`, deploy the
    function again (Part 3). Version 2 of the tables goes with a changed
    function: it lets an information manager add staff, but not administrators.
    The same goes for `supabase/functions/school-mail`, if the school uses it
    (Part 4b, step C). The secrets stay as they are.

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
- **Emails.** `supabase/functions/school-mail/index.ts` is made from
  `src/server/schoolMail.ts` and the files it uses by
  `node scripts/gen-mail-function.mjs`; do not edit it by hand. The queue is in
  `schola_mailings` and `schola_deliveries`, the switch in `schola_mail_state`.
  No signed-in person can read those tables directly; Schola asks the database
  functions `mail_status`, `mail_deliveries`, `mail_content`, `mail_retry` and
  `mail_stop`, which check the roles.
- **Roles.** `supabase/migrations/*_role_permissions.sql` is generated from
  Schola's role definitions by `node scripts/gen-supabase-permissions.mjs`;
  the generated files must not be edited by hand.
- **Tests.** `bash tests/supabase/run-db-tests.sh` runs all of this SQL
  against a temporary local PostgreSQL (and PostgREST, if `POSTGREST_BIN` is
  set), including moving the demonstration school into the database, restoring
  a backup there (and its rollback), and backing it up again. Supabase's
  sign-in and file storage services are stood in for by the tests. It never
  touches a real Supabase project.
