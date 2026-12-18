# Deployment roadmap: Chaya Sangama tickets

Goal: the booking site live on GitHub Pages, connected to Supabase, sending Gmail emails, at zero cost.
Total time: about 60–90 minutes, most of it waiting on sign-ups.

**Who does what**
- **You** do anything that needs an account, a password, a secret key or a payment decision. Claude can't create accounts or type passwords or secret keys for you.
- **Claude** does everything in the code, runs the git commands, checks each step and runs the tests.

The full click-by-click instructions are in [README.md](README.md). This page is the order to do them in, with a checkpoint after each phase.

---

## Phase 0: Decisions (5 min)

| # | Decision | Recommendation |
|---|---|---|
| 0.1 | **Which GitHub account** hosts the site | A **personal** GitHub account. Work or enterprise-managed accounts (logins ending in `_company`) usually can't make public repositories, and free GitHub Pages needs a public one. |
| 0.2 | Repository name | `chaya-sangama` (site address: `https://<username>.github.io/chaya-sangama/`) |
| 0.3 | **Sending Gmail** | A new Gmail made only for event emails, for example `padanitales.tickets@gmail.com` |
| 0.4 | **Organizer UPI** | The UPI ID and account name that will receive the ₹99 payments, plus the QR image if you have one |
| 0.5 | Admins | The email addresses of people who will verify payments |

✅ **Checkpoint:** all five answered.

## Phase 1: Prepare this computer (10 min)

| # | Step | Who |
|---|---|---|
| 1.1 | Install **Git for Windows** (free): `winget install --id Git.Git -e` | Claude runs it, with your OK |
| 1.2 | Keep `photos/` and `prototype/` out of the public repo (already in `.gitignore`) | Claude ✔ |
| 1.3 | Create the local repository and the first commit | Claude |

✅ **Checkpoint:** `git status` is clean, and no secrets are in the commit.

## Phase 2: Supabase (database, login, functions) (20 min)

| # | Step | Who |
|---|---|---|
| 2.1 | Sign up at supabase.com → **New project**, region **Mumbai**. Save the database password in a password manager. | You |
| 2.2 | **SQL Editor** → paste and run `supabase/schema.sql` | You (Claude can paste it in the browser pane while you're signed in, and you click Run) |
| 2.3 | **Authentication → Sign In / Providers** → turn **off** "Allow new users to sign up" | You |
| 2.4 | **Authentication → Users → Add user** for each admin (tick Auto Confirm), then run the `insert into public.admins …` line from the README | You |
| 2.5 | Send Claude the **Project URL** and the **anon / publishable key** (both are public by design). **Never** send the `service_role` or secret key. | You → Claude writes them into `site/config.js` |

✅ **Checkpoint:** in Table Editor you can see `registrations`, `slots` (1 row) and `email_templates` (5 rows).

## Phase 3: Gmail sending (10 min)

| # | Step | Who |
|---|---|---|
| 3.1 | On the sending Gmail: **2-Step Verification** on → create an **App password** named "Tickets" | You |
| 3.2 | Supabase → **Edge Functions → Secrets**: add `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `MAIL_FROM_NAME` = `Padani Tales`, `CRON_SECRET` (Claude generates a random one for you to paste) | You |

✅ **Checkpoint:** the four secrets are listed (values hidden).

## Phase 4: GitHub and deployment (15 min)

| # | Step | Who |
|---|---|---|
| 4.1 | Create an empty **public** repository named as in 0.2 (no README) | You, or Claude through the GitHub connector with your OK |
| 4.2 | Push the code: `git push` (Git opens a browser window for you to sign in once) | Claude runs it, you sign in |
| 4.3 | Repo **Settings → Secrets and variables → Actions**: add `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` | You |
| 4.4 | Repo **Settings → Pages → Source: GitHub Actions** | You |
| 4.5 | **Actions** tab → run **Deploy Supabase functions**, then **Deploy website** | You or Claude |
| 4.6 | Supabase **Edge Functions → Secrets**: add `ALLOWED_ORIGIN` = `https://<username>.github.io` | You |

✅ **Checkpoint:** both workflows are green; the site opens and shows the booking form, or "payment details are being set up".

## Phase 5: Reminders and payment details (10 min)

| # | Step | Who |
|---|---|---|
| 5.1 | Claude fills in a local, **uncommitted** copy of `supabase/cron.sql` with your project ref and `CRON_SECRET` → you run it in the SQL Editor | Claude + you |
| 5.2 | Log in to `admin.html` → **UPI and event**: UPI ID, account name, QR image → Save | You |

✅ **Checkpoint:** `select * from cron.job;` shows `send-reminders`; the booking form is open.

## Phase 6: Live test (15 min)

Claude runs the README testing checklist on the live site, with you watching the inbox:
1. A real booking → ticket number + confirmation email
2. A double submit → only one ticket
3. Dashboard, filters, Excel download
4. Verify: not found / verify / already verified, plus the email
5. Reject with a reason, plus the email
6. A 1-hour reminder on a test slot, then cancel that slot

✅ **Checkpoint:** all six pass, and the test bookings are cancelled. **Share the link.**

## After launch
- The "Keep Supabase awake" workflow pings the database daily. Make any commit at least every 60 days so GitHub keeps it running.
- Watch **Email log** in the admin panel for failed emails.
- Free limits: about 500 emails a day, 1 GB of screenshots, 500 MB of database.
