-- =====================================================================
-- Reminder schedule: runs the send-reminders Edge Function every 5 minutes.
-- Run this ONCE in the SQL Editor, AFTER the Edge Functions are deployed.
--
-- Before running, replace the two values below:
--   YOUR_PROJECT_REF  -> from Project Settings -> General (e.g. abcdxyzklmno)
--   YOUR_CRON_SECRET  -> the same random string you set as the CRON_SECRET
--                        Edge Function secret
-- The values are stored encrypted in Supabase Vault, not in this repo.
-- =====================================================================

select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-reminders', 'reminders_url');
select vault.create_secret('YOUR_CRON_SECRET', 'cron_secret');

-- Remove an older copy of the job if you are re-running this file.
select cron.unschedule('send-reminders') where exists (select 1 from cron.job where jobname = 'send-reminders');

select cron.schedule(
  'send-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_url'),
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
               ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- Check it is scheduled:            select * from cron.job;
-- See recent runs:                  select * from cron.job_run_details order by start_time desc limit 20;
-- See what the function answered:   select * from net._http_response order by created desc limit 20;
