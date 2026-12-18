import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

export const configured = !SUPABASE_URL.includes('YOUR_PROJECT_REF') && !SUPABASE_ANON_KEY.startsWith('YOUR_');
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export const TZ = 'Asia/Kolkata';
export const $ = id => document.getElementById(id);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtIST = (iso, opt = {}) => new Date(iso).toLocaleString('en-IN', {
  timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, ...opt
});
export const slotLabel = s => s ? `${s.title} · ${fmtIST(s.starts_at, { weekday: 'short' })}` : '';

/** Calls an Edge Function and returns its JSON, throwing an Error with a readable message. */
export async function callFn(name, { body, token } = {}) {
  const headers = { apikey: SUPABASE_ANON_KEY };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST', headers, body: body instanceof FormData ? body : JSON.stringify(body ?? {})
    });
  } catch {
    throw Object.assign(new Error('Could not reach the server. Check your internet connection and try again.'), { status: 0 });
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status}).`), { status: res.status, data });
  return data;
}

export function toast(text, bad = false) {
  const e = $('toast'); if (!e) return;
  e.textContent = text; e.classList.toggle('bad', bad); e.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3800);
}

export function busy(btn, on, label) {
  btn.disabled = on; btn.classList.toggle('busy', on);
  const l = btn.querySelector('.lbl');
  if (l) { if (on) { btn.dataset.lbl ??= l.textContent; if (label) l.textContent = label; } else if (btn.dataset.lbl) l.textContent = btn.dataset.lbl; }
}

export const PAY_CLASS = { 'Pending Verification': 'st-pending', Verified: 'st-ok', Rejected: 'st-bad' };
export const TICKET_CLASS = { Pending: 'st-pending', Confirmed: 'st-ok', Cancelled: 'st-bad' };
export const pill = (text, map) => `<span class="pill ${map[text] || 'st-pending'}">${esc(text)}</span>`;

/** Labels table cells for the phone layout (.stack). */
export function labelCells(table) {
  const heads = [...table.tHead.rows[0].cells].map(c => c.textContent);
  for (const row of table.tBodies[0].rows) [...row.cells].forEach((c, i) => c.dataset.l = heads[i] || '');
}
