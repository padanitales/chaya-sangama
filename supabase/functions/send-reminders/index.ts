// Called every 5 minutes by pg_cron (see supabase/cron.sql).
// Sends the 24-hour and 1-hour reminders. email_log guarantees each is sent once.
import { cors, getSettings, json, REG_SELECT, Registration, sendTemplated, serviceClient } from "../_shared/common.ts";

const HOUR = 3_600_000;
const BATCH = 60; // keeps well under Gmail's ~500 emails/day limit per run

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Forbidden" }, 403);

  const db = serviceClient();
  const now = Date.now();
  try {
    const settings = await getSettings(db);
    // Tickets for slots starting within the next 24 hours that are still active.
    const { data, error } = await db.from("registrations")
      .select(REG_SELECT.replace("slots(", "slots!inner("))
      .neq("ticket_status", "Cancelled")
      .neq("payment_status", "Rejected")
      .eq("slots.is_cancelled", false)
      .gt("slots.starts_at", new Date(now).toISOString())
      .lte("slots.starts_at", new Date(now + 24 * HOUR).toISOString())
      .order("created_at")
      .limit(1000);
    if (error) throw error;

    const { data: done } = await db.from("email_log").select("registration_id, kind")
      .in("kind", ["reminder_24h", "reminder_1h"]).eq("status", "sent")
      .in("registration_id", (data ?? []).map((r) => r.id));
    const sent = new Set((done ?? []).map((d) => `${d.registration_id}:${d.kind}`));

    const result = { sent: 0, failed: 0, skipped: 0 };
    let budget = BATCH;
    for (const r of (data ?? []) as unknown as Registration[]) {
      if (budget <= 0) break;
      const until = new Date(r.slots!.starts_at).getTime() - now;
      // 1-hour reminder in the last hour; 24-hour reminder only while the event is still "tomorrow"-ish (12–24 h away).
      const kind = until <= HOUR ? "reminder_1h" : until > 12 * HOUR ? "reminder_24h" : null;
      if (!kind || sent.has(`${r.id}:${kind}`)) continue;
      budget--;
      result[await sendTemplated(db, r, kind, settings)]++;
    }
    return json({ ok: true, checked: data?.length ?? 0, ...result });
  } catch (e) {
    console.error("send-reminders failed:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
