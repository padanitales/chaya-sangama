// Public endpoint: validates a registration, stores the screenshot privately,
// creates the ticket (unique sequential number) and sends the confirmation email.
import { cors, json, getSettings, REG_SELECT, Registration, sendTemplated, serviceClient } from "../_shared/common.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UPI_ID = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;
const MAX_BYTES = 5 * 1024 * 1024;

function imageType(bytes: Uint8Array): "jpg" | "png" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "The form could not be read. Please try again." }, 400);
  }
  const s = (k: string) => String(form.get(k) ?? "").trim();

  // Honeypot field: real people never fill it.
  if (s("website")) return json({ error: "Submission rejected." }, 400);

  const db = serviceClient();
  try {
    const settings = await getSettings(db);
    const fields: Record<string, string> = {};

    const submissionKey = s("submission_key");
    if (!UUID.test(submissionKey)) return json({ error: "Invalid submission. Please reload the page." }, 400);

    // Same submission sent twice (double click, retry): return the original ticket.
    const { data: prior } = await db.from("registrations").select("ticket_no, email").eq("submission_key", submissionKey).maybeSingle();
    if (prior) return json({ ok: true, ticket_no: prior.ticket_no, email: prior.email, duplicate: true });

    const fullName = s("full_name");
    const email = s("email").toLowerCase();
    const mobile = s("mobile");
    const slotId = s("slot_id");
    const tickets = Number(s("num_tickets"));
    const upiNumber = s("upi_number");
    const upiName = s("upi_name");
    const paidFromOther = s("paid_from_other") === "Yes";
    const altNumber = s("alt_payment_number");

    if (fullName.length < 2 || fullName.length > 100) fields.full_name = "Enter your full name.";
    if (!EMAIL.test(email) || email.length > 254) fields.email = "Enter a valid email address.";
    if (!MOBILE.test(mobile)) fields.mobile = "Enter a 10-digit Indian mobile number.";
    if (!UUID.test(slotId)) fields.slot_id = "Choose a slot.";
    if (!Number.isInteger(tickets) || tickets < 1 || tickets > settings.max_tickets_per_booking) {
      fields.num_tickets = `Choose between 1 and ${settings.max_tickets_per_booking} tickets.`;
    }
    if (!(MOBILE.test(upiNumber) || UPI_ID.test(upiNumber))) fields.upi_number = "Enter the 10-digit UPI number or UPI ID.";
    if (upiName.length < 2 || upiName.length > 100) fields.upi_name = "Enter the UPI account name.";
    if (paidFromOther && !MOBILE.test(altNumber)) fields.alt_payment_number = "Enter the 10-digit number the payment was made from.";

    const file = form.get("screenshot");
    let bytes: Uint8Array | null = null;
    let ext: "jpg" | "png" | null = null;
    if (!(file instanceof File) || file.size === 0) {
      fields.screenshot = "Upload the payment screenshot.";
    } else if (file.size > MAX_BYTES) {
      fields.screenshot = "The image is larger than 5 MB.";
    } else {
      bytes = new Uint8Array(await file.arrayBuffer());
      ext = imageType(bytes);
      if (!ext) fields.screenshot = "Only JPG, JPEG or PNG images are allowed.";
    }

    if (!fields.slot_id) {
      const { data: slot } = await db.from("slots").select("id, starts_at, is_cancelled").eq("id", slotId).maybeSingle();
      if (!slot || slot.is_cancelled) fields.slot_id = "This slot is not available. Please choose another.";
      else if (new Date(slot.starts_at).getTime() <= Date.now()) fields.slot_id = "This slot has already started.";
    }

    if (Object.keys(fields).length) return json({ error: "Please fix the highlighted fields.", fields }, 422);

    const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
    const up = await db.storage.from("payment-screenshots").upload(path, bytes!, {
      contentType: ext === "png" ? "image/png" : "image/jpeg",
      upsert: false,
    });
    if (up.error) throw up.error;

    const { data: reg, error: insErr } = await db.from("registrations").insert({
      submission_key: submissionKey,
      email, full_name: fullName, slot_id: slotId, mobile, num_tickets: tickets,
      upi_number: upiNumber, upi_name: upiName,
      paid_from_other: paidFromOther, alt_payment_number: paidFromOther ? altNumber : null,
      screenshot_path: path,
    }).select(REG_SELECT).single();

    if (insErr) {
      await db.storage.from("payment-screenshots").remove([path]);
      if (insErr.code === "23505") { // a parallel copy of the same submission won the race
        const { data: won } = await db.from("registrations").select("ticket_no, email").eq("submission_key", submissionKey).maybeSingle();
        if (won) return json({ ok: true, ticket_no: won.ticket_no, email: won.email, duplicate: true });
      }
      throw insErr;
    }

    const mail = await sendTemplated(db, reg as unknown as Registration, "confirmation", settings);
    return json({ ok: true, ticket_no: reg.ticket_no, email, email_sent: mail === "sent" });
  } catch (e) {
    console.error("register failed:", e);
    return json({ error: "Something went wrong while saving your registration. Please try again." }, 500);
  }
});
