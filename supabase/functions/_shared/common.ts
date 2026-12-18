// Shared helpers for all Edge Functions: CORS, Supabase service client,
// formatting, email templates and Gmail sending with a delivery log.
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.1";
import nodemailer from "npm:nodemailer@6.9.16";

export const TZ = "Asia/Kolkata";

export const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
}

/**
 * The project's server-side key. Legacy service_role keys are retired in 2027,
 * so prefer the new secret key: an optional SB_SECRET_KEY secret, then the
 * SUPABASE_SECRET_KEYS JSON Supabase injects ({"default":"sb_secret_..."}),
 * then the legacy SUPABASE_SERVICE_ROLE_KEY.
 */
function secretKey(): string {
  const own = Deno.env.get("SB_SECRET_KEY");
  if (own) return own;
  const injected = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (injected) {
    try {
      const keys = JSON.parse(injected) as Record<string, string>;
      const k = keys.default ?? Object.values(keys)[0];
      if (k) return k;
    } catch { /* fall through to the legacy key */ }
  }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}

/** Server client: bypasses RLS. Only ever used on the server. */
export function serviceClient(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function formatSlot(title: string, startsAt: string): string {
  const when = new Date(startsAt).toLocaleString("en-IN", {
    timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  });
  return `${title} · ${when} IST`;
}

export type Registration = {
  id: string; ticket_no: string; email: string; full_name: string; num_tickets: number;
  payment_status: string; rejection_reason: string | null;
  slots: { title: string; starts_at: string; is_cancelled: boolean } | null;
};

export type Settings = {
  org_name: string; event_name: string; venue: string; contact: string;
  upi_id: string; upi_name: string; price_per_ticket: number; max_tickets_per_booking: number;
};

export async function getSettings(db: SupabaseClient): Promise<Settings> {
  const { data, error } = await db.from("settings").select("*").eq("id", 1).single();
  if (error) throw error;
  return data as Settings;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function fill(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

/** Public site address, used for the poster image and the link in emails. */
const SITE_URL = (Deno.env.get("SITE_URL") || "https://padanitales.github.io/chaya-sangama").replace(/\/$/, "");
const POSTER_CID = "poster@padanitales";

// The poster is attached inline (cid:) so it shows even where remote images are blocked.
// It is fetched once per function instance and reused.
let posterBytes: Uint8Array | null | undefined;
async function poster(): Promise<Uint8Array | null> {
  if (posterBytes !== undefined) return posterBytes;
  try {
    const res = await fetch(`${SITE_URL}/img/poster-email.jpg`);
    posterBytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    posterBytes = null;
  }
  return posterBytes;
}

function htmlEmail(subject: string, text: string, s: Settings, inlinePoster: boolean): string {
  const body = escapeHtml(text).replace(/\n/g, "<br>");
  const img = inlinePoster ? `cid:${POSTER_CID}` : `${SITE_URL}/img/poster-email.jpg`;
  return `<!doctype html><html><body style="margin:0;background:#f3efee;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efee;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0b0b0c;color:#ffffff;padding:18px 24px;font-size:20px;font-weight:bold">${escapeHtml(s.org_name)}</td></tr>
<tr><td style="background:#0b0b0c;padding:0"><a href="${SITE_URL}/"><img src="${img}" width="560" alt="${escapeHtml(s.event_name)} poster" style="display:block;width:100%;max-width:560px;height:auto;border:0"></a></td></tr>
<tr><td style="background:#c8141e;color:#ffffff;padding:10px 24px;font-size:15px">${escapeHtml(subject)}</td></tr>
<tr><td style="padding:24px;color:#141416;font-size:16px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:16px 24px;background:#f7f5f4;color:#55555a;font-size:13px;line-height:1.5">
<strong>${escapeHtml(s.event_name)}</strong><br>${escapeHtml(s.venue)}<br>Contact: ${escapeHtml(s.contact)}<br>
<a href="${SITE_URL}/" style="color:#c8141e">${SITE_URL.replace(/^https?:\/\//, "")}</a><br>
You are receiving this email because you booked a ticket on our website.</td></tr>
</table></td></tr></table></body></html>`;
}

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function mailer() {
  // Port 465 (SSL). Supabase Edge Functions block outbound ports 25 and 587.
  transporter ??= nodemailer.createTransport({
    host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
    port: Number(Deno.env.get("SMTP_PORT") || 465),
    secure: true,
    auth: { user: env("GMAIL_USER"), pass: env("GMAIL_APP_PASSWORD") },
  });
  return transporter;
}

export type EmailKind = "confirmation" | "reminder_24h" | "reminder_1h" | "payment_verified" | "payment_rejected";

/**
 * Sends one templated email to a registration and records it in email_log.
 * Returns "sent", "failed" or "skipped" (already sent before: no duplicates).
 */
export async function sendTemplated(
  db: SupabaseClient, reg: Registration, kind: EmailKind, settings?: Settings,
): Promise<"sent" | "failed" | "skipped"> {
  const { data: logId, error: claimErr } = await db.rpc("claim_email", {
    p_reg: reg.id, p_kind: kind, p_to: reg.email,
  });
  if (claimErr) throw claimErr;
  if (!logId) return "skipped";

  try {
    const s = settings ?? await getSettings(db);
    const { data: tpl, error: tErr } = await db.from("email_templates").select("subject, body").eq("key", kind).single();
    if (tErr || !tpl) throw new Error(`Template ${kind} not found`);
    const vars: Record<string, string> = {
      name: reg.full_name,
      ticket_number: reg.ticket_no,
      email: reg.email,
      slot: reg.slots ? formatSlot(reg.slots.title, reg.slots.starts_at) : "",
      tickets: String(reg.num_tickets),
      amount: `₹${reg.num_tickets * s.price_per_ticket}`,
      payment_status: reg.payment_status,
      reason: reg.rejection_reason || "",
      organization: s.org_name,
      venue: s.venue,
      contact: s.contact,
    };
    const subject = fill(tpl.subject, vars);
    const text = fill(tpl.body, vars);
    const fromName = Deno.env.get("MAIL_FROM_NAME") || s.org_name;
    const img = await poster();
    await mailer().sendMail({
      from: { name: fromName, address: env("GMAIL_USER") },
      replyTo: env("GMAIL_USER"),
      to: reg.email,
      subject,
      text: `${text}\n\n--\n${s.event_name}\n${s.venue}\nContact: ${s.contact}\n${SITE_URL}/`,
      html: htmlEmail(subject, text, s, !!img),
      attachments: img ? [{ filename: "poster.jpg", content: img, contentType: "image/jpeg", cid: POSTER_CID }] : [],
    });
    await db.from("email_log").update({ status: "sent", subject, updated_at: new Date().toISOString() }).eq("id", logId);
    return "sent";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Email ${kind} to ${reg.ticket_no} failed:`, msg);
    await db.from("email_log").update({ status: "failed", error: msg.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", logId);
    return "failed";
  }
}

export const REG_SELECT =
  "id, ticket_no, email, full_name, num_tickets, payment_status, rejection_reason, slots(title, starts_at, is_cancelled)";
