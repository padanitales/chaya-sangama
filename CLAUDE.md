# Chaya Sangama ticket booking (Padani Tales)

Project guide for anyone, human or Claude, who continues this work. Read this first.
**This repository is public. Never commit passwords, tokens, secret keys or customer data.**

## What it is

A free-to-run ticket booking system for **Chaya Sangama**, a Padani Tales screening of two
short films (**3 Shots** and **Kannudi**) on **Sat 9 Jan 2027, 6:30 PM IST** at Renukamba Digital
Studio, Malleswaram, Bengaluru. Tickets cost ₹99 and are paid by UPI.

- A customer fills the form, pays by UPI (QR on the page) and uploads the payment screenshot.
- The ticket (TKT0001, TKT0002, …) is **confirmed instantly** and a confirmation email
  (with the poster) is sent at once.
- Reminder emails go out **24 hours** and **1 hour** before the show (IST), once each.
- Organisers log in to an admin page: dashboard, search and filters, Excel export, view
  screenshots, reject fake payments, email log, slots, email templates, UPI settings.

The page also tells the studio's story: awards, past films, screenings, press and crew.

## Live links

| What | Link |
|---|---|
| Public site | https://padanitales.github.io/chaya-sangama/ |
| Booking form | https://padanitales.github.io/chaya-sangama/#book |
| Admin | https://padanitales.github.io/chaya-sangama/admin.html |
| GitHub repo | https://github.com/padanitales/chaya-sangama (account **padanitales**) |
| GitHub Actions | https://github.com/padanitales/chaya-sangama/actions |
| Supabase project | https://supabase.com/dashboard/project/citaxdtpwrfzjxmfffvt |
| Supabase SQL editor | https://supabase.com/dashboard/project/citaxdtpwrfzjxmfffvt/sql/new |
| Supabase function secrets | https://supabase.com/dashboard/project/citaxdtpwrfzjxmfffvt/functions/secrets |
| Supabase access tokens | https://supabase.com/dashboard/account/tokens |
| Gmail app passwords | https://myaccount.google.com/apppasswords (account padanitales@gmail.com) |
| Venue map | https://maps.app.goo.gl/tWirEGNWwNU8Rjf2A |
| Padani Tales office map | https://maps.app.goo.gl/YRdnmqNZQ6CmvxrT6 |

Logins: GitHub, Supabase and Gmail all use the **padanitales** company accounts. The admin page
login is a Supabase Auth user (`padanitales@gmail.com`) listed in the `public.admins` table.
Public sign-ups are turned off in Supabase Auth, so only users added by hand can log in.

## Tech stack (all free tiers)

| Layer | Technology |
|---|---|
| Website hosting | GitHub Pages: static HTML, CSS and ES modules, **no build step** |
| Database | Supabase Postgres (Free plan, region ap-south-1 Mumbai) with Row Level Security |
| Server code | Supabase Edge Functions (Deno, TypeScript) |
| Files | Supabase Storage: `payment-screenshots` (private), `public-assets` (public, UPI QR) |
| Admin login | Supabase Auth (email + password) |
| Email | Gmail SMTP (smtp.gmail.com:465) via nodemailer, using a Gmail **app password** |
| Scheduled reminders | Postgres `pg_cron` + `pg_net`, URL and secret stored in Supabase Vault |
| Deploys | GitHub Actions: `pages.yml` (site), `functions.yml` (Edge Functions) |
| Keep-alive | GitHub Action `keepalive.yml` pings the DB daily (free projects pause after 7 idle days) |
| Browser libraries (CDN) | supabase-js 2.49.1 (jsDelivr), qrcodejs 1.0.0 and ExcelJS 4.4.0 (cdnjs) |
| Fonts | Anton, Oswald, Inter, Noto Sans Kannada (Google Fonts) |

## Repository layout

```
site/                       Everything GitHub Pages serves
  index.html                Public page: hero, films, studio story, booking form, footer
  admin.html                Admin app (login + tabs)
  config.js                 Supabase URL + publishable key (public by design)
  css/style.css             All styling (orange #ee8a1d / red #d3121c / black theme)
  js/common.js              Supabase client, helpers (IST formatting, callFn, toasts, pills)
  js/register.js            Booking form: settings/slots load, validation, QR, submit
  js/admin.js               Admin: dashboard, Excel, verify/reject/cancel, email log, slots,
                            templates, UPI and event settings, QR upload
  poster.webp               Event poster (hero and film cards)
  img/                      Logo, past-film posters, screening and crew photos,
                            poster-email.jpg (1200px poster attached to every email)
supabase/
  schema.sql                Full database setup (tables, RLS, grants, buckets, templates)
  cron.sql                  Reminder schedule template (placeholders, safe to commit)
  config.toml               Function settings (verify_jwt = false; auth checked in code)
  functions/_shared/common.ts   CORS, service client, settings, email HTML + sending + log
  functions/register/       Public: validate booking, store screenshot, create ticket, email
  functions/admin-action/   Admin only: verify / reject / cancel a ticket, send email
  functions/send-reminders/ Called by pg_cron: sends 24h and 1h reminders
.github/workflows/          pages.yml, functions.yml, keepalive.yml
README.md                   Original setup guide
DEPLOYMENT_ROADMAP.md       Step-by-step setup roadmap used for the first deployment
.env.example                Where every setting/secret goes (no real values)
```

Git-ignored, local only: `photos/` (source images, cropped UPI QR), `prototype/` (artifact
prototype), `supabase/cron.local.sql` (cron SQL with the real secret), `.env.*`.

## Data model (supabase/schema.sql)

- `settings` (single row id=1): org/event name, venue, contact, `upi_id`, `upi_name`,
  `price_per_ticket` (99), `max_tickets_per_booking` (10), `qr_image_url`.
- `slots`: `title`, `starts_at` (timestamptz), `is_cancelled`. Live slot: 9 Jan 2027 13:00 UTC.
- `registrations`: `ticket_no` is generated from sequence `ticket_seq` as `TKT` + 4 digits;
  `submission_key` (unique) blocks double submits; customer fields; `screenshot_path`;
  `payment_status` (Pending Verification / Verified / Rejected); `ticket_status`
  (Pending / Confirmed / Cancelled); `rejection_reason`, `reviewed_at`, `reviewed_by`.
  `upi_number` / `upi_name` columns still exist but are saved empty (fields removed from form).
- `email_templates`: confirmation, reminder_24h, reminder_1h, payment_verified,
  payment_rejected. Placeholders: `{{name}} {{ticket_number}} {{email}} {{slot}} {{tickets}}
  {{amount}} {{payment_status}} {{reason}} {{organization}} {{venue}} {{contact}}`.
  **The live text is edited in Admin → Email templates**; schema.sql only seeds it.
- `email_log`: one row per (registration, kind), unique, so no email is ever sent twice.
  `claim_email()` reserves a send and allows up to 3 retries for failures.
- `admins`: user ids allowed into the admin page; `is_admin()` is used by every RLS policy.

Security model: the public (anon/publishable key) can only **read** `settings` and `slots`.
All customer writes go through the `register` Edge Function using the server secret key.
Only admins can read registrations, templates and the email log. Screenshots are private and
shown to admins through 10-minute signed URLs.

## Business rules as built

- Bookings are **auto-confirmed**: `register` inserts `payment_status='Verified'`,
  `ticket_status='Confirmed'`, `reviewed_at=null`. An admin can still **reject** such a ticket
  (it becomes Rejected/Cancelled, an email with the reason is sent, reminders stop).
  Older "Pending Verification" tickets still get Verify/Reject buttons.
- Form fields: name, email, mobile (Indian 10-digit, starts 6-9), slot, number of tickets,
  "paid from another number?" (+ alternate number), payment screenshot (JPG/PNG ≤ 5 MB,
  checked by file signature on the server). Validation runs in the browser and again on the
  server. A hidden honeypot field blocks simple bots.
- Booking closes automatically when no UPI ID is set, and a slot disappears once cancelled
  or started.
- Reminders: `send-reminders` picks active tickets whose slot starts within 24 h; 1-hour
  reminder when ≤ 1 h away; 24-hour reminder only while 12–24 h away (a late booking does not
  get a "tomorrow" email). Cancelled slots/tickets and rejected payments are skipped.
- Emails: HTML + plain text, poster attached inline (`cid:`), footer with venue, contact and
  site link, Reply-To padanitales@gmail.com. New-sender Gmail may land in Spam at first;
  the success screen tells customers to check Spam/Promotions.

## Secrets: where they live (never in this repo)

| Secret | Stored in |
|---|---|
| Gmail app password (`GMAIL_APP_PASSWORD`), `GMAIL_USER`, `MAIL_FROM_NAME` | Supabase → Edge Functions → Secrets |
| `CRON_SECRET` (shared by pg_cron and send-reminders) | Supabase function secrets **and** Supabase Vault (`cron_secret`) |
| `ALLOWED_ORIGIN` = https://padanitales.github.io | Supabase function secrets |
| Optional `SITE_URL` (defaults to the GitHub Pages URL) | Supabase function secrets |
| Server secret key | Injected by Supabase as `SUPABASE_SECRET_KEYS`; never copied anywhere |
| `SUPABASE_ACCESS_TOKEN` (deploys functions, 90-day expiry from 18 Dec 2026) | GitHub repo → Settings → Secrets → Actions |
| Admin password | Supabase Auth only |

`site/config.js` holds only the project URL and the **publishable** key, which are public by
design. Never put an `sb_secret_…` or service_role key there.

## How to change things

- **Site text, layout, images:** edit files in `site/`, commit, push to `main`. `pages.yml`
  deploys in about a minute. When you change `js/register.js` or `js/admin.js`, **bump the
  `?v=N` on its `<script>` tag** in `index.html` / `admin.html`, or visitors may run an old
  cached script against the new page.
- **Edge Functions:** edit `supabase/functions/**`, push. `functions.yml` deploys with the
  Supabase CLI (pinned version 3.7.0, `--use-api --yes`). If a deploy fails with an npm
  download error, it is usually Supabase's bundler: just run the workflow again.
- **Database changes:** write idempotent SQL, run it in the Supabase SQL editor, and add it
  to `schema.sql` so a fresh setup matches.
- **Price, venue, contact, UPI ID, QR:** Admin → UPI and event (no code change).
- **Email wording:** Admin → Email templates.
- **Show times:** Admin → Slots (add / cancel / reopen).
- **Reminder schedule:** currently every minute (`* * * * *`, set during testing; free and safe).
  To change: `select cron.alter_job((select jobid from cron.job where jobname='send-reminders'), schedule := '*/5 * * * *');`
- **Useful checks:** `select * from cron.job;`,
  `select * from cron.job_run_details order by start_time desc limit 20;`,
  `select * from net._http_response order by created desc limit 20;`
- **Wipe test data before going live** (also delete the files in the `payment-screenshots`
  bucket from Supabase Storage):
  ```sql
  delete from public.email_log; delete from public.registrations;
  alter sequence public.ticket_seq restart with 1;
  ```

Local preview: there is no build. Serve `site/` with any static server on 127.0.0.1 (the page
uses ES modules, so opening the file directly will not run the scripts). It talks to the live
Supabase project, so bookings made locally are real.

## Tools on the build machine

Windows 11, PowerShell 5.1, Git (installed with winget). Node and Python are not installed;
nothing in the project needs them. Pushes to GitHub use Git Credential Manager in device-code
mode: `git -c credential.gitHubAuthModes=device push`.

## History (what was done)

1. Prototype artifact from the poster and social links; cinematic theme inspired by Kannada
   film studio sites; film names fixed to "3 Shots" and "Kannudi"; studio story added
   (awards, past films, screenings, press, crew) from supplied images; orange theme from the logo.
2. Full build: site, Supabase schema, three Edge Functions, GitHub Actions.
3. Deployment: Supabase project `chaya-sangama` (Mumbai), schema run, sign-ups disabled,
   admin added, Gmail app password and secrets set, repo pushed to padanitales, Pages enabled,
   workflows changed to read public values from `config.js` (only one GitHub secret needed),
   CLI pinned, reminders scheduled via pg_cron + Vault.
4. UPI set to 9742383007@ybl (SUCHETHAN M) with a cropped PhonePe QR.
5. Live tests passed: confirmation, 1-hour reminder, verify, reject, not-found and
   already-verified messages.
6. Changes after testing: UPI number/name fields removed from the form; instant confirmation;
   poster and footer added to emails; YouTube button replaced by the venue map; correct
   Padani Tales address in the footer; "Designed by" credit added.
7. Test data wiped; numbering restarted at TKT0001; site opened for real bookings.

## Open items / ideas

- Crew bios on the page were written from poster credits; confirm them with the team.
- Emails can land in Spam for a new sender: ask early customers to mark "Not spam". Plainer
  subjects (no emojis, no "Hurry!") would also help.
- The Supabase access token for deploys expires around 18 Mar 2027; create a new one and
  update the `SUPABASE_ACCESS_TOKEN` repo secret before then.
- For a future event: add a slot in Admin, update the poster/text in `site/`, wipe old data
  or keep it for records (Excel export first).

## Credits

Designed by **Pramod D Y**, Software Engineer · +91 73376 41399 · pramodyogesha@gmail.com
