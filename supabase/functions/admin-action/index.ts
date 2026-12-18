// Admin-only endpoint: verify or reject a payment, or cancel a ticket.
// The caller must send a valid Supabase session token of a user listed in public.admins.
import { cors, json, REG_SELECT, Registration, sendTemplated, serviceClient } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const db = serviceClient();
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  const { data: auth, error: authErr } = await db.auth.getUser(token);
  if (authErr || !auth?.user) return json({ error: "Your session has expired. Please sign in again." }, 401);
  const { data: isAdmin } = await db.from("admins").select("user_id").eq("user_id", auth.user.id).maybeSingle();
  if (!isAdmin) return json({ error: "You are not allowed to do this." }, 403);

  let body: { action?: string; ticket_no?: string; reason?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const ticketNo = String(body.ticket_no || "").trim().toUpperCase();
  const action = String(body.action || "");
  if (!/^TKT\d{4,}$/.test(ticketNo)) return json({ error: "Invalid ticket number." }, 400);

  try {
    const { data: current } = await db.from("registrations").select("payment_status, ticket_status, reviewed_at").eq("ticket_no", ticketNo).maybeSingle();
    if (!current) return json({ error: "No ticket found. Please check the ticket number." }, 404);

    const now = new Date().toISOString();
    if (action === "verify" || action === "reject") {
      if (current.payment_status === "Rejected") return json({ error: "This ticket's payment was already rejected." }, 409);
      // Auto-confirmed tickets (Verified, never reviewed) can still be rejected; nothing else changes a verified ticket.
      const autoConfirmed = current.payment_status === "Verified" && !current.reviewed_at && current.ticket_status !== "Cancelled";
      if (current.payment_status === "Verified" && !(action === "reject" && autoConfirmed)) {
        return json({ error: "This ticket has already been verified." }, 409);
      }
      const fromStatus = current.payment_status;

      let patch: Record<string, unknown>;
      if (action === "verify") {
        patch = { payment_status: "Verified", ticket_status: "Confirmed", reviewed_at: now, reviewed_by: auth.user.id };
      } else {
        const reason = String(body.reason || "").trim();
        if (reason.length < 3 || reason.length > 500) return json({ error: "Enter a rejection reason (3 to 500 characters)." }, 422);
        patch = { payment_status: "Rejected", ticket_status: "Cancelled", rejection_reason: reason, reviewed_at: now, reviewed_by: auth.user.id };
      }
      // The status condition makes this safe if two admins click at the same time.
      const { data: reg, error } = await db.from("registrations").update(patch)
        .eq("ticket_no", ticketNo).eq("payment_status", fromStatus)
        .select(REG_SELECT).maybeSingle();
      if (error) throw error;
      if (!reg) return json({ error: "This ticket was just updated by someone else. Search again." }, 409);

      const mail = await sendTemplated(db, reg as unknown as Registration, action === "verify" ? "payment_verified" : "payment_rejected");
      return json({ ok: true, ticket_no: ticketNo, email_sent: mail === "sent" });
    }

    if (action === "cancel") {
      if (current.ticket_status === "Cancelled") return json({ error: "This ticket is already cancelled." }, 409);
      const { error } = await db.from("registrations")
        .update({ ticket_status: "Cancelled", reviewed_at: now, reviewed_by: auth.user.id })
        .eq("ticket_no", ticketNo);
      if (error) throw error;
      return json({ ok: true, ticket_no: ticketNo });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error("admin-action failed:", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
