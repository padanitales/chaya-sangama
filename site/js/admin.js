import { sb, configured, $, esc, fmtIST, slotLabel, callFn, busy, toast, pill, PAY_CLASS, TICKET_CLASS, labelCells, TZ } from './common.js';

let session = null, regs = [], slots = [], settings = null, curTicket = null, loadedAt = 0;
const PANES = ['dashboard', 'verify', 'emails', 'slots', 'templates', 'payment'];

/* ------------------------------------------------------------------ auth */
async function isAdmin(user) {
  const { data, error } = await sb.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  return !error && !!data;
}
async function enter(s) {
  session = s;
  $('who').textContent = s.user.email;
  $('boot').hidden = true; $('loginView').hidden = true; $('appView').hidden = false;
  await loadBase();
  route();
}
function showLogin(msg = '') {
  session = null;
  $('boot').hidden = true; $('appView').hidden = true; $('loginView').hidden = false;
  $('lErr').textContent = msg;
}

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('lErr').textContent = '';
  const email = $('lUser').value.trim(), password = $('lPass').value;
  if (!email || !password) return $('lErr').textContent = 'Enter your email and password.';
  const b = $('lBtn'); busy(b, true, 'Signing in…');
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message);
    if (!(await isAdmin(data.user))) { await sb.auth.signOut(); throw new Error('This account is not an administrator.'); }
    $('lPass').value = '';
    await enter(data.session);
  } catch (err) { $('lErr').textContent = err.message || 'Sign in failed.'; }
  finally { busy(b, false); }
});
$('logout').addEventListener('click', async () => { await sb.auth.signOut(); regs = []; showLogin(); });
sb.auth.onAuthStateChange((ev, s) => {
  if (ev === 'SIGNED_OUT') showLogin();
  if (ev === 'TOKEN_REFRESHED' && s) session = s;
});
const token = async () => (await sb.auth.getSession()).data.session?.access_token;

/* ---------------------------------------------------------------- router */
function route() {
  if (!session) return;
  const p = new URLSearchParams(location.search).get('ticket');
  let h = location.hash.slice(1);
  if (!PANES.includes(h)) h = p ? 'verify' : 'dashboard';
  document.querySelectorAll('.pane').forEach(x => x.hidden = x.id !== 'p-' + h);
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('cur', a.dataset.nav === h));
  ({ dashboard: () => Date.now() - loadedAt > 60000 ? loadRegs() : paintDash(), verify: () => { if (p && !$('vTk').value) { $('vTk').value = p; doSearch(); } }, emails: loadMails, slots: paintSlots, templates: loadTemplates, payment: paintSettings })[h]();
}
addEventListener('hashchange', route);

/* ----------------------------------------------------------- base data */
async function loadBase() {
  const [s, sl] = await Promise.all([sb.from('settings').select('*').eq('id', 1).single(), sb.from('slots').select('*').order('starts_at')]);
  if (s.error || sl.error) { toast('Could not load settings. Check your connection.', true); return; }
  settings = s.data; slots = sl.data;
  $('fslot').innerHTML = '<option value="">All slots</option>' + slots.map(x => `<option value="${esc(x.id)}">${esc(slotLabel(x))}</option>`).join('');
}
const slotById = id => slots.find(s => s.id === id);

/* ------------------------------------------------------------- dashboard */
async function loadRegs() {
  const b = $('refresh'); busy(b, true);
  $('rows').innerHTML = ''; $('noRows').hidden = false; $('noRows').innerHTML = '<div class="loading"><span class="spin"></span>Loading registrations…</div>';
  try {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('registrations').select('*').order('created_at', { ascending: false }).range(from, from + 999);
      if (error) throw error;
      all.push(...data); if (data.length < 1000) break;
    }
    regs = all; loadedAt = Date.now();
    paintDash();
  } catch (e) { console.error(e); $('noRows').textContent = 'Could not load registrations. Check your connection and press Refresh.'; }
  finally { busy(b, false); }
}
$('refresh').addEventListener('click', async () => { await loadBase(); loadRegs(); });

function filtered() {
  const q = $('fq').value.trim().toLowerCase(), s = $('fslot').value, p = $('fpay').value;
  return regs.filter(r => (!q || [r.ticket_no, r.full_name, r.email, r.mobile].some(x => String(x).toLowerCase().includes(q))) && (!s || r.slot_id === s) && (!p || r.payment_status === p));
}
function paintDash() {
  const now = Date.now(), active = regs.filter(r => r.ticket_status !== 'Cancelled');
  const cards = [
    ['Total registrations', regs.length, 1],
    ['Tickets booked', active.reduce((a, r) => a + r.num_tickets, 0)],
    ['Pending payments', regs.filter(r => r.payment_status === 'Pending Verification').length],
    ['Verified payments', regs.filter(r => r.payment_status === 'Verified').length],
    ['Cancelled tickets', regs.filter(r => r.ticket_status === 'Cancelled').length],
    ['Upcoming events', slots.filter(s => !s.is_cancelled && new Date(s.starts_at).getTime() > now).length]
  ];
  $('cards').innerHTML = cards.map(([l, n, hi]) => `<div class="stat${hi ? ' hi' : ''}"><span>${l}</span><strong>${n}</strong></div>`).join('');
  $('dashSub').textContent = settings ? `${settings.event_name} · updated ${fmtIST(new Date(loadedAt || now).toISOString(), { day: undefined, month: undefined, year: undefined })}` : '';
  const rows = filtered();
  $('rows').innerHTML = rows.map(r => `<tr><td class="tk">${esc(r.ticket_no)}</td><td>${esc(r.full_name)}</td><td>${esc(r.email)}</td><td>${esc(r.mobile)}</td><td>${esc(slotById(r.slot_id) ? fmtIST(slotById(r.slot_id).starts_at, { year: undefined }) : '')}</td><td>${r.num_tickets}</td><td>${pill(r.payment_status, PAY_CLASS)}</td><td>${pill(r.ticket_status, TICKET_CLASS)}</td><td><button class="act" data-open="${esc(r.ticket_no)}">Open</button></td></tr>`).join('');
  labelCells($('regTable'));
  $('noRows').hidden = rows.length > 0;
  $('noRows').textContent = regs.length ? 'No registrations match these filters.' : 'No registrations yet. They appear here as soon as someone submits the form.';
  $('countNote').textContent = regs.length ? `Showing ${rows.length} of ${regs.length}. Download Excel exports the rows shown.` : '';
}
['fq', 'fslot', 'fpay'].forEach(id => $(id).addEventListener('input', paintDash));
$('rows').addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) { $('vTk').value = b.dataset.open; location.hash = 'verify'; doSearch(); } });

/* ----------------------------------------------------------------- Excel */
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the Excel library. Check your connection.')); document.head.appendChild(s); });
}
$('xlsBtn').addEventListener('click', async () => {
  const rows = filtered().slice().reverse();
  if (!rows.length) return toast('No rows to export with these filters.', true);
  const b = $('xlsBtn'); busy(b, true, 'Preparing…');
  try {
    await loadExcelJS();
    const base = location.href.split(/[?#]/)[0];
    const wb = new ExcelJS.Workbook(); wb.created = new Date();
    const ws = wb.addWorksheet('Registrations', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      ['Ticket Number', 'ticket_no', 14], ['Registration Date', 'date', 22], ['Email', 'email', 30], ['Full Name', 'full_name', 24],
      ['Slot', 'slot', 36], ['Mobile Number', 'mobile', 15], ['Number of Tickets', 'num_tickets', 10], ['Amount (₹)', 'amount', 11],
      ['Alternate Payment Number', 'alt', 16],
      ['Payment Screenshot URL', 'shot', 44], ['Payment Status', 'payment_status', 20], ['Ticket Status', 'ticket_status', 14], ['Rejection Reason', 'rejection_reason', 30]
    ].map(([header, key, width]) => ({ header, key, width }));
    for (const r of rows) {
      const row = ws.addRow({ ...r, date: fmtIST(r.created_at), slot: slotLabel(slotById(r.slot_id)), amount: r.num_tickets * (settings?.price_per_ticket ?? 0), alt: r.alt_payment_number || '', shot: { text: 'View (admin login)', hyperlink: `${base}?ticket=${encodeURIComponent(r.ticket_no)}#verify` } });
      row.getCell('mobile').numFmt = '@';
    }
    const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC8141E' } }; h.height = 22; h.alignment = { vertical: 'middle' };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `registrations-${new Date().toLocaleDateString('en-CA', { timeZone: TZ })}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`Exported ${rows.length} registration${rows.length > 1 ? 's' : ''}.`);
  } catch (e) { toast(e.message || 'Export failed.', true); }
  finally { busy(b, false); }
});

/* ---------------------------------------------------------------- verify */
const vMsg = (kind, text) => $('vMsg').innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : '';
async function doSearch() {
  const tk = $('vTk').value.trim().toUpperCase(); $('vRes').hidden = true; vMsg('', '');
  if (!tk) return vMsg('warn', 'Enter a ticket number.');
  const b = $('vBtn'); busy(b, true);
  try {
    const { data: r, error } = await sb.from('registrations').select('*').eq('ticket_no', tk).maybeSingle();
    if (error) throw error;
    if (!r) return vMsg('bad', 'No ticket found. Please check the ticket number.');
    if (r.payment_status === 'Verified' && !r.reviewed_at && r.ticket_status !== 'Cancelled') vMsg('ok', 'Confirmed automatically at booking. Check the screenshot; reject it if the payment is missing.');
    else if (r.payment_status === 'Verified') vMsg('ok', 'This ticket has already been verified.');
    else if (r.payment_status === 'Rejected') vMsg('bad', 'This ticket\u2019s payment was rejected.');
    paintTicket(r);
  } catch (e) { console.error(e); vMsg('bad', 'Could not search. Check your connection and try again.'); }
  finally { busy(b, false); }
}
$('vForm').addEventListener('submit', e => { e.preventDefault(); doSearch(); });

async function paintTicket(r) {
  curTicket = r;
  const s = slotById(r.slot_id);
  $('vTitle').textContent = r.ticket_no;
  const rows = [['Customer name', r.full_name], ['Email address', r.email], ['Mobile number', r.mobile], ['Selected slot', slotLabel(s) + (s?.is_cancelled ? ' (cancelled)' : '')], ['Number of tickets', r.num_tickets], ['Amount due', '₹' + r.num_tickets * (settings?.price_per_ticket ?? 0)], ...(r.upi_number ? [['UPI number / ID', r.upi_number], ['UPI account name', r.upi_name]] : []), ['Paid from another number', r.paid_from_other ? 'Yes · ' + (r.alt_payment_number || '') : 'No'], ['Registered', fmtIST(r.created_at)]];
  $('vDl').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('') +
    `<dt>Payment status</dt><dd>${pill(r.payment_status, PAY_CLASS)}</dd><dt>Ticket status</dt><dd>${pill(r.ticket_status, TICKET_CLASS)}</dd>` +
    (r.rejection_reason ? `<dt>Rejection reason</dt><dd>${esc(r.rejection_reason)}</dd>` : '') +
    (r.reviewed_at ? `<dt>Reviewed</dt><dd>${esc(fmtIST(r.reviewed_at))}</dd>` : '');
  const auto = r.payment_status === 'Verified' && !r.reviewed_at && r.ticket_status !== 'Cancelled';
  $('vActs').hidden = !(r.payment_status === 'Pending Verification' || auto);
  $('vOk').hidden = auto; // auto-confirmed tickets need no Verify, only a possible Reject
  $('vCancelRow').hidden = r.payment_status !== 'Verified' || r.ticket_status === 'Cancelled';
  $('vRes').hidden = false;
  const box = $('vShot'); box.className = 'loading'; box.innerHTML = '<span class="spin"></span>';
  const { data, error } = await sb.storage.from('payment-screenshots').createSignedUrl(r.screenshot_path, 600);
  if (curTicket !== r) return;
  if (error || !data?.signedUrl) { box.textContent = 'Could not load the screenshot.'; return; }
  box.className = ''; box.innerHTML = '';
  const img = new Image(); img.alt = `Payment screenshot for ${r.ticket_no}`; img.src = data.signedUrl;
  const a = document.createElement('a'); a.href = data.signedUrl; a.target = '_blank'; a.rel = 'noopener'; a.appendChild(img);
  const n = document.createElement('p'); n.className = 'note'; n.textContent = 'Tap the image to open it full size.';
  box.append(a, n);
}

async function act(action, extra = {}) {
  const r = curTicket; if (!r) return;
  const res = await callFn('admin-action', { body: { action, ticket_no: r.ticket_no, ...extra }, token: await token() });
  const { data } = await sb.from('registrations').select('*').eq('ticket_no', r.ticket_no).single();
  if (data) { const i = regs.findIndex(x => x.id === data.id); if (i >= 0) regs[i] = data; paintTicket(data); }
  return res;
}
$('vOk').addEventListener('click', async () => {
  const b = $('vOk'); busy(b, true, 'Verifying…');
  try {
    const res = await act('verify');
    vMsg('ok', `Payment verified. ${curTicket.ticket_no} is confirmed. ${res.email_sent ? 'The customer has been emailed.' : 'The email could not be sent; see Email log.'}`);
  } catch (e) { vMsg('bad', e.message); if (e.status === 401) showLogin('Your session expired. Please sign in again.'); }
  finally { busy(b, false); }
});
const rej = $('rejDlg');
$('vNo').addEventListener('click', () => { $('rejReason').value = ''; $('rejErr').textContent = ''; rej.classList.add('on'); $('rejReason').focus(); });
$('rejCancel').addEventListener('click', () => rej.classList.remove('on'));
$('rejForm').addEventListener('submit', async e => {
  e.preventDefault();
  const reason = $('rejReason').value.trim();
  if (reason.length < 3) return $('rejErr').textContent = 'Enter a reason so the customer knows what to fix.';
  const b = $('rejBtn'); busy(b, true, 'Rejecting…');
  try {
    const res = await act('reject', { reason });
    rej.classList.remove('on');
    vMsg('bad', `Payment rejected. ${res.email_sent ? 'The customer has been emailed the reason.' : 'The email could not be sent; see Email log.'}`);
  } catch (err) { $('rejErr').textContent = err.message; }
  finally { busy(b, false); }
});
$('vCancel').addEventListener('click', () => confirmBox('Cancel this ticket?', `${curTicket.ticket_no} will be marked Cancelled and its reminder emails will stop. This cannot be undone here.`, 'Cancel ticket', async () => {
  try { await act('cancel'); vMsg('warn', 'Ticket cancelled.'); } catch (e) { vMsg('bad', e.message); }
}));

/* --------------------------------------------------------------- emails */
const KIND = { confirmation: 'Registration confirmation', reminder_24h: '24-hour reminder', reminder_1h: '1-hour reminder', payment_verified: 'Payment verified', payment_rejected: 'Payment rejected' };
const MAIL_CLASS = { sent: 'st-ok', failed: 'st-bad', sending: 'st-pending' };
async function loadMails() {
  const box = $('mails'), b = $('mRefresh'); busy(b, true);
  box.innerHTML = '<div class="loading"><span class="spin"></span>Loading…</div>';
  const { data, error } = await sb.from('email_log').select('*, registrations(ticket_no, full_name)').order('created_at', { ascending: false }).limit(300);
  busy(b, false);
  if (error) { box.innerHTML = '<div class="card empty">Could not load the email log.</div>'; return; }
  box.innerHTML = data.length ? data.map(m => `<div class="mail"><span><strong>${esc(m.subject || KIND[m.kind])}</strong><br><span class="meta">${esc(KIND[m.kind])} · ${esc(m.registrations?.ticket_no || '')} · ${esc(m.to_email)}</span></span><span style="text-align:right">${pill(m.status, MAIL_CLASS)}<br><span class="meta">${esc(fmtIST(m.updated_at))}${m.attempts > 1 ? ` · ${m.attempts} attempts` : ''}</span></span>${m.error ? `<span class="er">${esc(m.error)}</span>` : ''}</div>`).join('')
    : '<div class="card empty">No emails yet. A confirmation is sent as soon as someone registers.</div>';
}
$('mRefresh').addEventListener('click', loadMails);

/* ---------------------------------------------------------------- slots */
function paintSlots() {
  const now = Date.now();
  $('slotList').innerHTML = slots.length ? slots.map(s => {
    const past = new Date(s.starts_at).getTime() < now;
    return `<div class="slotRow"><span><strong>${esc(s.title)}</strong><br><span class="note">${esc(fmtIST(s.starts_at, { weekday: 'short' }))} IST${past ? ' · finished' : ''}</span></span>
      <span style="display:flex;gap:10px;align-items:center">${s.is_cancelled ? pill('Cancelled', TICKET_CLASS) : past ? '' : pill('Open', { Open: 'st-ok' })}
      ${past ? '' : `<button class="act" data-slot="${esc(s.id)}" data-c="${s.is_cancelled ? 0 : 1}">${s.is_cancelled ? 'Reopen' : 'Cancel slot'}</button>`}</span></div>`;
  }).join('') : '<div class="empty">No slots yet. Add the first one above.</div>';
}
$('slotList').addEventListener('click', e => {
  const b = e.target.closest('[data-slot]'); if (!b) return;
  const cancel = b.dataset.c === '1', s = slotById(b.dataset.slot);
  const run = async () => {
    const { error } = await sb.from('slots').update({ is_cancelled: cancel }).eq('id', s.id);
    if (error) return toast('Could not update the slot.', true);
    s.is_cancelled = cancel; paintSlots(); toast(cancel ? 'Slot cancelled. Its reminders will not be sent.' : 'Slot reopened.');
  };
  cancel ? confirmBox('Cancel this slot?', `${slotLabel(s)} will disappear from the registration form and no reminder emails will be sent for it.`, 'Cancel slot', run) : run();
});
$('slotForm').addEventListener('submit', async e => {
  e.preventDefault(); $('slErr').textContent = '';
  const title = $('slTitle').value.trim(), d = $('slDate').value, t = $('slTime').value;
  if (!title || !d || !t) return $('slErr').textContent = 'Fill in the title, date and time.';
  const iso = new Date(`${d}T${t}:00+05:30`).toISOString();
  if (new Date(iso).getTime() <= Date.now()) return $('slErr').textContent = 'Choose a time in the future.';
  const b = $('slBtn'); busy(b, true);
  const { data, error } = await sb.from('slots').insert({ title, starts_at: iso }).select().single();
  busy(b, false);
  if (error) return $('slErr').textContent = 'Could not add the slot.';
  slots.push(data); slots.sort((a, c) => a.starts_at.localeCompare(c.starts_at)); $('slotForm').reset(); paintSlots(); loadBase(); toast('Slot added.');
});

/* ------------------------------------------------------------- templates */
async function loadTemplates() {
  const box = $('tplList'); box.innerHTML = '<div class="loading"><span class="spin"></span>Loading…</div>';
  const order = Object.keys(KIND);
  const { data, error } = await sb.from('email_templates').select('*');
  if (error) { box.innerHTML = '<div class="card empty">Could not load templates.</div>'; return; }
  data.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  box.innerHTML = data.map(t => `<form class="card tpl" data-key="${esc(t.key)}"><h3 style="margin:0">${esc(t.label)}</h3>
    <label class="f">Subject<input class="inp" name="subject" id="tpl-${esc(t.key)}-s" value="${esc(t.subject)}" maxlength="200"></label>
    <label class="f">Message<textarea class="inp" name="body" id="tpl-${esc(t.key)}-b" rows="14">${esc(t.body)}</textarea></label>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><button class="btn red" type="submit"><span class="spin"></span><span class="lbl">Save template</span></button><span class="note">Last changed ${esc(fmtIST(t.updated_at))}</span></div></form>`).join('');
}
$('tplList').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, key = f.dataset.key, subject = f.subject.value.trim(), body = f.body.value.trim();
  if (!subject || !body) return toast('Subject and message cannot be empty.', true);
  const b = f.querySelector('button'); busy(b, true);
  const { error } = await sb.from('email_templates').update({ subject, body, updated_at: new Date().toISOString() }).eq('key', key);
  busy(b, false);
  toast(error ? 'Could not save the template.' : 'Template saved. New emails use it right away.', !!error);
});

/* ----------------------------------------------------------- settings */
function paintSettings() {
  if (!settings) return;
  const m = { sUpi: 'upi_id', sUpiName: 'upi_name', sPrice: 'price_per_ticket', sMax: 'max_tickets_per_booking', sOrg: 'org_name', sEvent: 'event_name', sVenue: 'venue', sContact: 'contact' };
  Object.entries(m).forEach(([id, k]) => $(id).value = settings[k] ?? '');
  $('qrPrev').hidden = !settings.qr_image_url; if (settings.qr_image_url) $('qrPrev').src = settings.qr_image_url;
  $('qrRemove').hidden = !settings.qr_image_url;
}
async function saveSettings(patch) {
  const { data, error } = await sb.from('settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1).select().single();
  if (error) throw error;
  settings = data; paintSettings();
}
$('sForm').addEventListener('submit', async e => {
  e.preventDefault(); $('sErr').textContent = '';
  const upi = $('sUpi').value.trim(), price = Number($('sPrice').value), max = Number($('sMax').value);
  if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return $('sErr').textContent = 'Enter a valid UPI ID, like name@okaxis.';
  if (!Number.isInteger(price) || price < 0) return $('sErr').textContent = 'Enter a whole-rupee price.';
  if (!Number.isInteger(max) || max < 1 || max > 50) return $('sErr').textContent = 'Max tickets must be between 1 and 50.';
  const req = { sOrg: 'Organization name', sEvent: 'Event name', sVenue: 'Venue', sContact: 'Contact numbers' };
  for (const [id, n] of Object.entries(req)) if (!$(id).value.trim()) return $('sErr').textContent = `${n} cannot be empty.`;
  const b = $('sBtn'); busy(b, true);
  try {
    await saveSettings({ upi_id: upi, upi_name: $('sUpiName').value.trim(), price_per_ticket: price, max_tickets_per_booking: max, org_name: $('sOrg').value.trim(), event_name: $('sEvent').value.trim(), venue: $('sVenue').value.trim(), contact: $('sContact').value.trim() });
    toast('Saved. The registration page now shows these details.');
  } catch { $('sErr').textContent = 'Could not save. Try again.'; }
  finally { busy(b, false); }
});
$('qrLbl').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('qrFile').click(); } });
$('qrFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast('Use a PNG, JPG or WebP image.', true);
  if (f.size > 2 * 1024 * 1024) return toast('The QR image must be under 2 MB.', true);
  const b = $('qrLbl'); b.classList.add('busy');
  try {
    const path = `upi-qr-${Date.now()}.${f.type.split('/')[1].replace('jpeg', 'jpg')}`;
    const up = await sb.storage.from('public-assets').upload(path, f, { contentType: f.type });
    if (up.error) throw up.error;
    const { data } = sb.storage.from('public-assets').getPublicUrl(path);
    await saveSettings({ qr_image_url: data.publicUrl });
    toast('QR image uploaded.');
  } catch (err) { console.error(err); toast('Could not upload the QR image.', true); }
  finally { b.classList.remove('busy'); }
});
$('qrRemove').addEventListener('click', async () => { try { await saveSettings({ qr_image_url: null }); toast('The page will generate the QR from the UPI ID.'); } catch { toast('Could not update.', true); } });

/* --------------------------------------------------------------- dialogs */
function confirmBox(title, text, yes, fn) {
  $('cfH').textContent = title; $('cfText').textContent = text; $('cfYes').textContent = yes;
  const d = $('cfDlg'); d.classList.add('on');
  $('cfYes').onclick = async () => { d.classList.remove('on'); await fn(); };
  $('cfNo').onclick = () => d.classList.remove('on');
}
addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.dlg.on').forEach(d => d.classList.remove('on')); });

/* ------------------------------------------------------------------ boot */
(async () => {
  if (!configured) return showLogin('This site is not connected to its database yet (edit site/config.js).');
  const { data } = await sb.auth.getSession();
  if (data.session && await isAdmin(data.session.user)) enter(data.session);
  else { if (data.session) await sb.auth.signOut(); showLogin(); }
})();
