import { sb, configured, $, esc, fmtIST, slotLabel, callFn, busy } from './common.js';

const SOCIAL = [
  { n: 'YouTube', u: 'https://youtube.com/@padanitales?si=Y0m5JSsKWaVSvSJh', s: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8ZM9.7 15V9l5.8 3-5.8 3Z"/></svg>' },
  { n: 'Instagram', u: 'https://www.instagram.com/padanitales?dmpr=amVrczluYjE2MHYz', s: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>' },
  { n: 'Facebook', u: 'https://www.facebook.com/profile.php?id=61576722601981', s: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 21.5v-8h2.7l.4-3.2h-3.1V8.3c0-.9.3-1.5 1.6-1.5h1.7V4a22 22 0 0 0-2.5-.1c-2.4 0-4.1 1.5-4.1 4.2v2.3H7.5v3.2h2.7v8h3.3Z"/></svg>' },
  { n: 'Spotify', u: 'https://open.spotify.com/artist/60jAGG92GWc2lCjX2SYIw3?si=wrGjUu9RSNmMm24IPFQPCg&utm_source=copy-link', s: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M7 9.5c3.5-1 7.5-.6 10.5 1.2M7.6 12.8c2.9-.8 6-.4 8.4 1M8.3 15.8c2.3-.6 4.5-.3 6.3.8"/></svg>' }
];
document.querySelectorAll('.soc').forEach(n => n.innerHTML = SOCIAL.map(s => `<a href="${s.u}" target="_blank" rel="noopener" aria-label="${s.n}" title="${s.n}">${s.s}</a>`).join(''));

let settings = null, slots = [], shotBlob = null, subKey = null, submitting = false, lastReg = null;
const MOBILE = /^[6-9]\d{9}$/, UPI_ID = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/;
const show = id => ['loadingWrap', 'closedWrap', 'regFormWrap', 'successWrap'].forEach(w => $(w).hidden = w !== id);
const newKey = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

async function init() {
  if (!configured) { $('closedMsg').textContent = 'The site is not connected to its database yet (edit site/config.js).'; return show('closedWrap'); }
  try {
    const [s, sl] = await Promise.all([
      sb.from('settings').select('*').eq('id', 1).single(),
      sb.from('slots').select('*').eq('is_cancelled', false).gt('starts_at', new Date().toISOString()).order('starts_at')
    ]);
    if (s.error) throw s.error; if (sl.error) throw sl.error;
    settings = s.data; slots = sl.data;
  } catch (e) {
    console.error(e);
    $('loadingWrap').innerHTML = '<div class="loading">Could not load booking details. Please check your connection and <a href="">reload the page</a>.</div>';
    return;
  }
  $('fEvent').textContent = settings.event_name;
  $('fVenue').textContent = settings.venue.split(',')[0];
  $('fAddr').textContent = settings.venue;
  $('fContact').textContent = settings.contact;
  $('fPrice').textContent = `₹${settings.price_per_ticket} per person`;
  $('hPrice').textContent = `₹${settings.price_per_ticket}`;
  $('fContact2').textContent = settings.contact;
  const when = slots[0] ? fmtIST(slots[0].starts_at, { weekday: 'short' }) : 'To be announced';
  $('fWhen').textContent = when; $('hWhen').textContent = slots[0] ? when + ' onwards' : 'Dates to be announced';
  $('num_tickets').max = settings.max_tickets_per_booking;

  if (!slots.length) { $('closedMsg').textContent = 'There are no open slots right now. Follow us on social media for the next show.'; return show('closedWrap'); }
  if (!settings.upi_id) { $('closedMsg').textContent = 'Bookings open soon: payment details are being set up.'; return show('closedWrap'); }

  $('slot_id').innerHTML = (slots.length > 1 ? '<option value="">Choose a slot</option>' : '') + slots.map(s => `<option value="${esc(s.id)}">${esc(slotLabel(s))}</option>`).join('');
  paintPay();
  show('regFormWrap');
}

function paintPay() {
  const q = Math.max(1, Math.min(settings.max_tickets_per_booking, parseInt($('num_tickets').value) || 1)), amt = q * settings.price_per_ticket;
  $('orgUpi').textContent = settings.upi_id; $('orgUpiName').textContent = settings.upi_name;
  $('totLbl').textContent = `${q} ticket${q > 1 ? 's' : ''} × ₹${settings.price_per_ticket}`; $('tot').textContent = '₹' + amt;
  const box = $('qr'); box.innerHTML = '';
  if (settings.qr_image_url) {
    const img = new Image(); img.alt = 'Organizer UPI QR code'; img.src = settings.qr_image_url; box.appendChild(img);
  } else if (window.QRCode) {
    const uri = `upi://pay?pa=${encodeURIComponent(settings.upi_id)}&pn=${encodeURIComponent(settings.upi_name)}&am=${amt}&cu=INR&tn=${encodeURIComponent(settings.event_name + ' tickets')}`;
    new QRCode(box, { text: uri, width: 152, height: 152, correctLevel: QRCode.CorrectLevel.M });
  } else box.textContent = 'Pay to the UPI ID shown';
}
$('num_tickets').addEventListener('input', () => settings && paintPay());

const altToggle = () => { const y = $('altYes').checked; $('altWrap').hidden = !y; if (!y) { $('alt_payment_number').value = ''; setErr('alt_payment_number', ''); } };
$('altYes').addEventListener('change', altToggle); $('altNo').addEventListener('change', altToggle);

function setErr(id, msg) {
  const m = document.querySelector(`.emsg[data-for="${id}"]`); if (m) m.textContent = msg || '';
  const el = id === 'screenshot' ? $('drop') : $(id); if (el) el.classList.toggle('err', !!msg);
}

/** Checks type and size, then shrinks the image so uploads stay small (saves free storage). */
function prepareImage(file) {
  return new Promise((res, rej) => {
    if (!/^image\/(jpeg|png)$/.test(file.type) || !/\.(jpe?g|png)$/i.test(file.name)) return rej('Only JPG, JPEG or PNG images are allowed.');
    if (file.size > 5 * 1024 * 1024) return rej('The image is larger than 5 MB.');
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej('That image could not be processed.'), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej('That file could not be read as an image.'); };
    img.src = url;
  });
}
async function takeFile(f) {
  if (!f) return;
  try {
    shotBlob = await prepareImage(f); subKey = null;
    const old = $('prevImg').src; if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    $('prevImg').src = URL.createObjectURL(shotBlob); $('prev').hidden = false; setErr('screenshot', '');
  } catch (m) { shotBlob = null; $('prev').hidden = true; setErr('screenshot', String(m)); }
  $('screenshot').value = '';
}
$('screenshot').addEventListener('change', e => takeFile(e.target.files[0]));
const drop = $('drop');
['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => takeFile(e.dataTransfer.files[0]));
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('screenshot').click(); } });
$('prevX').addEventListener('click', () => { shotBlob = null; subKey = null; $('prev').hidden = true; });

const FIELDS = ['full_name', 'email', 'mobile', 'slot_id', 'num_tickets', 'upi_number', 'upi_name', 'alt_payment_number', 'screenshot'];
function validate() {
  const v = id => $(id).value.trim(), e = {};
  if (v('full_name').length < 2) e.full_name = 'Enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email'))) e.email = 'Enter a valid email address.';
  if (!MOBILE.test(v('mobile'))) e.mobile = 'Enter a 10-digit Indian mobile number.';
  if (!v('slot_id')) e.slot_id = 'Choose a slot.';
  const q = Number(v('num_tickets')); if (!Number.isInteger(q) || q < 1 || q > settings.max_tickets_per_booking) e.num_tickets = `Choose between 1 and ${settings.max_tickets_per_booking} tickets.`;
  if (!(MOBILE.test(v('upi_number')) || UPI_ID.test(v('upi_number')))) e.upi_number = 'Enter the 10-digit UPI number or UPI ID.';
  if (v('upi_name').length < 2) e.upi_name = 'Enter the UPI account name.';
  if ($('altYes').checked && !MOBILE.test(v('alt_payment_number'))) e.alt_payment_number = 'Enter the 10-digit number the payment was made from.';
  if (!shotBlob) e.screenshot = 'Upload the payment screenshot.';
  return e;
}
const showErrs = e => FIELDS.forEach(k => setErr(k, e[k]));
['full_name', 'email', 'mobile', 'num_tickets', 'upi_number', 'upi_name', 'alt_payment_number'].forEach(id => $(id).addEventListener('blur', () => { if ($(id).classList.contains('err')) showErrs(validate()); }));
['mobile', 'alt_payment_number'].forEach(id => $(id).addEventListener('input', e => e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10)));
// Any change after a failed attempt means a new submission.
$('regForm').addEventListener('input', () => { subKey = null; });

$('regForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (submitting) return;
  $('formErr').textContent = '';
  const errs = validate(); showErrs(errs);
  if (Object.keys(errs).length) {
    $('formErr').textContent = 'Please fix the highlighted fields.';
    const first = FIELDS.find(k => errs[k]); (first === 'screenshot' ? drop : $(first)).focus();
    return;
  }
  submitting = true; const b = $('submitBtn'); busy(b, true, 'Submitting…');
  subKey ||= newKey(); // the same key is reused if this exact submission is retried
  const fd = new FormData();
  fd.append('submission_key', subKey);
  fd.append('website', $('website').value);
  ['full_name', 'email', 'mobile', 'slot_id', 'num_tickets', 'upi_number', 'upi_name'].forEach(k => fd.append(k, $(k).value.trim()));
  fd.append('paid_from_other', $('altYes').checked ? 'Yes' : 'No');
  fd.append('alt_payment_number', $('alt_payment_number').value.trim());
  fd.append('screenshot', shotBlob, 'payment.jpg');
  try {
    const r = await callFn('register', { body: fd });
    lastReg = { ...r, name: $('full_name').value.trim(), mobile: $('mobile').value, slot: slots.find(s => s.id === $('slot_id').value), qty: Number($('num_tickets').value) };
    showSuccess(lastReg);
  } catch (err) {
    if (err.data?.fields) showErrs(err.data.fields);
    $('formErr').textContent = err.message;
  } finally {
    submitting = false; busy(b, false);
  }
});

function showSuccess(r) {
  $('sTk').textContent = r.ticket_no;
  $('sEvent').textContent = settings.event_name;
  $('sVenue').textContent = settings.venue;
  const rows = [['Name', r.name], ['Email', r.email], ['Mobile', r.mobile], ['Slot', slotLabel(r.slot)], ['Tickets', r.qty], ['Amount', '₹' + r.qty * settings.price_per_ticket]];
  $('sDetails').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  $('sMail').textContent = r.email_sent === false
    ? 'Your registration is saved. The confirmation email is delayed; please note your ticket number now.'
    : `A confirmation email has been sent to ${r.email}.`;
  show('successWrap');
  $('book').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

$('again').addEventListener('click', () => {
  $('regForm').reset(); shotBlob = null; subKey = null; $('prev').hidden = true; showErrs({});
  altToggle(); paintPay(); show('regFormWrap'); $('full_name').focus();
});

init();
