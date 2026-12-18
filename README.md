# Chaya Sangama ticket booking

Ticket registration, UPI payment proof, ticket numbers, admin verification, Excel export and automatic emails for Padani Tales events. Everything runs on free plans.

## How it works

| Part | Service (free) | Where in this repo |
|---|---|---|
| Website: registration page and admin dashboard | GitHub Pages | `site/` |
| Database, admin login, private screenshot storage | Supabase | `supabase/schema.sql` |
| Server logic: registering, verify/reject, emails | Supabase Edge Functions | `supabase/functions/` |
| Emails | Gmail (app password), about 500 emails a day | `supabase/functions/_shared/common.ts` |
| Reminders 24 h and 1 h before a slot (IST) | pg_cron inside Supabase, every 5 minutes | `supabase/cron.sql` |
| Excel export | ExcelJS, in the admin's browser | `site/js/admin.js` |
| Automatic deploys, keep-awake ping | GitHub Actions | `.github/workflows/` |

The website is plain HTML, CSS and JavaScript with no build step. You can edit any file on GitHub and it goes live a minute later.

**Data safety**
- Ticket numbers (TKT0001, TKT0002…) come from a database sequence, so they're unique even when people submit at the same moment.
- Each form submission carries a one-time key, so a double click or a retry returns the same ticket instead of creating a second one.
- Payment screenshots are stored in a **private** bucket. Only signed-in admins can open them, through links that expire after 10 minutes.
- Customers can't read any data. Every read of registrations goes through database rules that allow admins only.
- All validation is repeated on the server, including the file type, which is checked from the image's own bytes.

## One-time setup (about 30 minutes)

You need a GitHub account, a Supabase account and a Gmail account for sending. Ideally that's a new Gmail made just for the event.

### 1. Create the Supabase project
1. Go to [supabase.com](https://supabase.com) → **New project**. Pick the region **Mumbai (ap-south-1)** and save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates:
   - the tables
   - the security rules
   - the private screenshot bucket
   - the email templates
   - the 9 Jan 2027, 6:30 PM slot
3. Open **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up". Only admins you add yourself can log in.

### 2. Create your admin login
1. Open **Authentication → Users → Add user → Create new user**. Enter your email and a strong password, and tick **Auto Confirm User**.
2. In **SQL Editor**, run this with your own email:
   ```sql
   insert into public.admins (user_id, email)
   select id, email from auth.users where email = 'you@example.com';
   ```
   Repeat both steps for each extra admin.

### 3. Set up Gmail for sending
1. On the sending Gmail account, turn on **2-Step Verification**: Google Account → Security.
2. Open [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) and create an app password named "Tickets". Copy the 16 letters without spaces.
3. In Supabase, open **Edge Functions → Secrets** and add:

   | Name | Value |
   |---|---|
   | `GMAIL_USER` | the Gmail address |
   | `GMAIL_APP_PASSWORD` | the 16-letter app password |
   | `MAIL_FROM_NAME` | `Padani Tales` |
   | `CRON_SECRET` | a long random string you make up, for example 40 random letters and numbers |
   | `ALLOWED_ORIGIN` | add this after step 5: `https://YOUR_GITHUB_USERNAME.github.io` |

Gmail allows about 500 emails a day. Each ticket gets up to 4 emails (confirmation, verified, 24 h, 1 h). That's fine for a few hundred bookings a day.

### 4. Put the code on GitHub
1. Create a **public** repository on GitHub, for example `regform`. GitHub Pages is free only for public repos. That's safe because no secrets are in the code.
2. Edit [`site/config.js`](site/config.js) and paste your **Project URL** and **anon / publishable key** from Supabase **Project Settings → API**. These two are meant to be public. Never paste the `service_role` or secret key.
3. Upload this whole folder to the repository: GitHub web → **Add file → Upload files**, or use `git push`.
4. In the repository, open **Settings → Secrets and variables → Actions** and add these secrets:

   | Name | Value |
   |---|---|
   | `SUPABASE_ACCESS_TOKEN` | from supabase.com → your avatar → **Account → Access Tokens** → Generate |
   | `SUPABASE_PROJECT_REF` | the Reference ID in **Project Settings → General** |
   | `SUPABASE_URL` | same as in config.js |
   | `SUPABASE_ANON_KEY` | same as in config.js |

### 5. Turn on the website and functions
1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Repository **Actions** tab:
   - run **Deploy Supabase functions**: click it, then **Run workflow**
   - run **Deploy website** the same way
3. Your site is live at `https://YOUR_GITHUB_USERNAME.github.io/regform/`. The admin dashboard is at `.../regform/admin.html`.

### 6. Turn on the reminder emails
1. Open [`supabase/cron.sql`](supabase/cron.sql) and replace `YOUR_PROJECT_REF` and `YOUR_CRON_SECRET`. The secret must be exactly the same as the `CRON_SECRET` from step 3.
2. Paste the file into the Supabase **SQL Editor** and run it. **Don't commit the edited file.**
3. Check it: `select * from cron.job;` should show `send-reminders`.

### 7. Set the organizer's UPI details
Log in at `admin.html` → **UPI and event**:
- Enter the **UPI ID**, **UPI account name**, price and organization name, then click **Save**.
- **QR image:** either upload your QR image, or leave it empty. Without an image, the page generates a QR code that already includes the exact amount for the number of tickets.
- The registration form stays closed with "payment details are being set up" until a UPI ID is saved.

## Testing checklist after setup
1. Register on the site with your own email and a test screenshot. You should see a ticket number, receive the confirmation email, and see it listed in **Email log**.
2. Click Submit twice quickly. Only one ticket should be created.
3. In **Dashboard**:
   - the cards and the table should show the booking
   - try search and the filters
   - click **Download Excel** and open the file
4. In **Verify ticket**:
   - search `TKT9999` → "No ticket found…"
   - search your ticket → you should see the screenshot. Click **Verify payment** and check you get the email. Search again → "This ticket has already been verified."
5. Register a second time and **Reject** it with a reason. Check you get the email.
6. To test reminders, add a slot in **Slots** starting about 50 minutes from now and register for it. Within 5 minutes you should get the 1-hour reminder. Then cancel that slot.

## Everyday use
- **Slots:** add show times in IST. **Cancel slot** hides it from the form and stops its reminders.
- **Email templates:** edit the subject and text of every automatic email. The placeholders are listed on that page.
- **Cancel ticket:** open a verified ticket in Verify ticket. Cancelled tickets get no reminders.
- **Excel:** the export follows the dashboard's current filters. The "Payment Screenshot URL" column links to that ticket in the admin page, because the screenshots themselves are private.

## Free-plan limits to know
- **Supabase pauses projects after 7 days with no traffic.** The **Keep Supabase awake** workflow pings it daily. GitHub turns off scheduled workflows after 60 days without any commit, so make a small commit or run the workflow by hand now and then.
- **Storage:** 1 GB. Screenshots are shrunk in the browser to about 200–400 KB each, which allows a few thousand bookings.
- **Database:** 500 MB, far more than this needs.
- **Gmail:** about 500 emails a day. The reminder job sends at most 60 per 5-minute run.

## Changing things
- **Website text and design:** `site/index.html`, `site/admin.html`, `site/css/style.css`. Commit the change and the site updates.
- **Server code:** `supabase/functions/`. Commit the change and the functions redeploy.
- **Social links:** the `SOCIAL` list at the top of `site/js/register.js`.

## Troubleshooting
- **"Could not load booking details":** check `site/config.js`, and that `schema.sql` ran without errors.
- **No emails:**
  - look at **Email log** in the admin. Failed emails show the error.
  - "Invalid login" means the app password is wrong, or 2-Step Verification is off.
  - also check Supabase **Edge Functions → register → Logs**.
- **Reminders not sending:** run `select * from net._http_response order by created desc limit 5;`. A 403 means `CRON_SECRET` doesn't match cron.sql.
- **"This account is not an administrator":** add the user to `public.admins` (step 2).

The clickable design prototype lives in a local `prototype/` folder. It's kept out of the repository by `.gitignore` and isn't used by the live site. The order of the setup steps, and who does each one, is in [DEPLOYMENT_ROADMAP.md](DEPLOYMENT_ROADMAP.md).
