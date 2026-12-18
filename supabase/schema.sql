-- =====================================================================
-- Chaya Sangama ticket system: database schema
-- Run this whole file once in Supabase Dashboard -> SQL Editor -> New query.
-- It is safe to re-run: every statement checks before creating.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------------------------------------------------------------------
-- Settings (one row). Organizer UPI details live here and are edited
-- from the admin "Settings" page.
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id                      int primary key default 1 check (id = 1),
  org_name                text not null default 'Padani Tales',
  event_name              text not null default 'Chaya Sangama',
  venue                   text not null default 'Renukamba Digital Studio, Lavanya Towers, 4th Main, 18th Cross Rd, Malleswaram, Bengaluru',
  contact                 text not null default '+91 97423 83007 / +91 96063 12622',
  upi_id                  text not null default '',
  upi_name                text not null default '',
  price_per_ticket        int  not null default 99 check (price_per_ticket >= 0),
  max_tickets_per_booking int  not null default 10 check (max_tickets_per_booking between 1 and 50),
  qr_image_url            text,
  updated_at              timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Slots (show times). Times are stored as timestamptz; the admin enters
-- them in Asia/Kolkata time.
-- ---------------------------------------------------------------------
create table if not exists public.slots (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  starts_at    timestamptz not null,
  is_cancelled boolean not null default false,
  created_at   timestamptz not null default now()
);
-- The event from the poster: 9 Jan 2027, 6:30 PM IST.
insert into public.slots (title, starts_at)
select 'Chaya Sangama screening', '2027-01-09 18:30:00+05:30'
where not exists (select 1 from public.slots);

-- ---------------------------------------------------------------------
-- Registrations. Ticket numbers come from a Postgres sequence, which
-- never hands out the same value twice, even under simultaneous inserts.
-- ---------------------------------------------------------------------
create sequence if not exists public.ticket_seq;

create table if not exists public.registrations (
  id                 uuid primary key default gen_random_uuid(),
  ticket_seq         bigint not null unique default nextval('public.ticket_seq'),
  ticket_no          text generated always as (
                       'TKT' || case when ticket_seq < 10000 then lpad(ticket_seq::text, 4, '0') else ticket_seq::text end
                     ) stored unique,
  submission_key     uuid not null unique,          -- stops double submits
  created_at         timestamptz not null default now(),
  email              text not null,
  full_name          text not null,
  slot_id            uuid not null references public.slots(id),
  mobile             text not null,
  num_tickets        int  not null check (num_tickets between 1 and 50),
  upi_number         text not null,
  upi_name           text not null,
  paid_from_other    boolean not null default false,
  alt_payment_number text,
  screenshot_path    text not null,
  payment_status     text not null default 'Pending Verification'
                     check (payment_status in ('Pending Verification', 'Verified', 'Rejected')),
  ticket_status      text not null default 'Pending'
                     check (ticket_status in ('Pending', 'Confirmed', 'Cancelled')),
  rejection_reason   text,
  reviewed_at        timestamptz,
  reviewed_by        uuid references auth.users(id)
);
alter sequence public.ticket_seq owned by public.registrations.ticket_seq;
create index if not exists registrations_slot_idx on public.registrations (slot_id);
create index if not exists registrations_created_idx on public.registrations (created_at desc);

-- ---------------------------------------------------------------------
-- Email templates, editable from the admin dashboard.
-- Placeholders: {{name}} {{ticket_number}} {{email}} {{slot}} {{tickets}}
-- {{amount}} {{payment_status}} {{reason}} {{organization}} {{venue}} {{contact}}
-- ---------------------------------------------------------------------
create table if not exists public.email_templates (
  key        text primary key check (key in ('confirmation','reminder_24h','reminder_1h','payment_verified','payment_rejected')),
  label      text not null,
  subject    text not null,
  body       text not null,
  updated_at timestamptz not null default now()
);

insert into public.email_templates (key, label, subject, body) values
('confirmation', 'Registration confirmation', 'Your Ticket Registration Confirmed! 🎉',
$t$Hello {{name}},

Thank you for registering!

Your ticket registration has been successfully received.

Your Ticket Details:

Ticket Number: {{ticket_number}}
Name: {{name}}
Email: {{email}}
Slot: {{slot}}
Number of Tickets: {{tickets}}
Payment Status: Pending Verification

Please keep your ticket number safe for future reference.

We look forward to seeing you!

Thank you.

{{organization}}$t$),
('reminder_24h', '24-hour reminder', 'Reminder! Your Event is Tomorrow 🎉',
$t$Hello {{name}},

Just a friendly reminder that your event is happening TOMORROW! 🎊

Your Ticket Details:

Ticket Number: {{ticket_number}}
Name: {{name}}
Slot: {{slot}}
Number of Tickets: {{tickets}}

Please make sure you are ready and arrive on time.

We are excited to welcome you!

See you tomorrow!

{{organization}}$t$),
('reminder_1h', '1-hour reminder', '🚨 Hurry! Your Event Starts in Just 1 Hour! ⏰',
$t$Hello {{name}},

🚨 IT'S ALMOST TIME! 🚨

Your event is starting in JUST ONE HOUR!

🎟️ Ticket Number: {{ticket_number}}
👤 Name: {{name}}
⏰ Slot: {{slot}}
🎫 Tickets: {{tickets}}

Please get ready and make sure you arrive on time.

Don't miss out on the experience!

🔥 See you very soon!

{{organization}}$t$),
('payment_verified', 'Payment verified', 'Payment Verified – Your Ticket {{ticket_number}} is Confirmed ✅',
$t$Hello {{name}},

Good news! We have verified your payment.

Ticket Number: {{ticket_number}}
Slot: {{slot}}
Number of Tickets: {{tickets}}
Payment Status: Verified
Ticket Status: Confirmed

Please show this ticket number at the entrance.

See you at the show!

{{organization}}$t$),
('payment_rejected', 'Payment rejected', 'Payment Could Not Be Verified – Ticket {{ticket_number}}',
$t$Hello {{name}},

We could not verify the payment for your ticket registration.

Ticket Number: {{ticket_number}}
Reason: {{reason}}

Please contact us on WhatsApp at {{contact}} with your ticket number so we can help.

{{organization}}$t$)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Email delivery log. One row per (registration, kind): this is what
-- prevents duplicate reminders.
-- ---------------------------------------------------------------------
create table if not exists public.email_log (
  id              bigserial primary key,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  kind            text not null check (kind in ('confirmation','reminder_24h','reminder_1h','payment_verified','payment_rejected')),
  to_email        text not null,
  subject         text,
  status          text not null default 'sending' check (status in ('sending','sent','failed')),
  attempts        int  not null default 0,
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (registration_id, kind)
);
create index if not exists email_log_created_idx on public.email_log (created_at desc);

-- Claims the right to send one email. Returns the log id, or null when
-- that email was already sent (or is being sent right now).
-- Failed emails are retried up to 3 attempts; a send stuck for 15 min is retried.
create or replace function public.claim_email(p_reg uuid, p_kind text, p_to text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into email_log (registration_id, kind, to_email, status, attempts)
  values (p_reg, p_kind, p_to, 'sending', 1)
  on conflict (registration_id, kind) do update
    set status = 'sending', attempts = email_log.attempts + 1, updated_at = now(), error = null
    where email_log.attempts < 3
      and (email_log.status = 'failed'
           or (email_log.status = 'sending' and email_log.updated_at < now() - interval '15 minutes'))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.claim_email(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Admins. Create the user in Authentication -> Users, then add a row here
-- (see README). Only users in this table can see any registration data.
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
alter table public.settings        enable row level security;
alter table public.slots           enable row level security;
alter table public.registrations   enable row level security;
alter table public.email_templates enable row level security;
alter table public.email_log       enable row level security;
alter table public.admins          enable row level security;

drop policy if exists "settings: anyone reads"   on public.settings;
drop policy if exists "settings: admins update"  on public.settings;
create policy "settings: anyone reads"  on public.settings for select to anon, authenticated using (true);
create policy "settings: admins update" on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "slots: anyone reads"    on public.slots;
drop policy if exists "slots: admins insert"   on public.slots;
drop policy if exists "slots: admins update"   on public.slots;
create policy "slots: anyone reads"  on public.slots for select to anon, authenticated using (true);
create policy "slots: admins insert" on public.slots for insert to authenticated with check (public.is_admin());
create policy "slots: admins update" on public.slots for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Registrations: admins read only. All writes go through Edge Functions
-- (service role), so the public can never read or change customer data.
drop policy if exists "registrations: admins read" on public.registrations;
create policy "registrations: admins read" on public.registrations for select to authenticated using (public.is_admin());

drop policy if exists "templates: admins read"   on public.email_templates;
drop policy if exists "templates: admins update" on public.email_templates;
create policy "templates: admins read"   on public.email_templates for select to authenticated using (public.is_admin());
create policy "templates: admins update" on public.email_templates for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "email_log: admins read" on public.email_log;
create policy "email_log: admins read" on public.email_log for select to authenticated using (public.is_admin());

drop policy if exists "admins: read own row" on public.admins;
create policy "admins: read own row" on public.admins for select to authenticated using (user_id = auth.uid());

-- Table privileges. Newer Supabase projects may not grant API roles access to
-- new tables automatically, so grant exactly what the policies above allow.
-- RLS still decides which rows each role can see or change.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.settings, public.slots to anon, authenticated;
grant update on public.settings to authenticated;
grant insert, update on public.slots to authenticated;
grant select on public.registrations, public.email_templates, public.email_log, public.admins to authenticated;
grant update on public.email_templates to authenticated;
-- Edge Functions use the service role, which bypasses RLS but still needs privileges.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.claim_email(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Storage buckets
--   payment-screenshots: PRIVATE. Only admins can view (signed URLs).
--   public-assets:       public, for the organizer's UPI QR image.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-screenshots', 'payment-screenshots', false, 5242880, array['image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png'];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-assets', 'public-assets', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "screenshots: admins read"  on storage.objects;
drop policy if exists "assets: admins insert"     on storage.objects;
drop policy if exists "assets: admins update"     on storage.objects;
drop policy if exists "assets: admins delete"     on storage.objects;
create policy "screenshots: admins read" on storage.objects for select to authenticated
  using (bucket_id = 'payment-screenshots' and public.is_admin());
create policy "assets: admins insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'public-assets' and public.is_admin());
create policy "assets: admins update" on storage.objects for update to authenticated
  using (bucket_id = 'public-assets' and public.is_admin());
create policy "assets: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'public-assets' and public.is_admin());
