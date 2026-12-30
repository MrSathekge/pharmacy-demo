'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const rand = n => 'R' + Number(n).toFixed(2);
const app = $('#app');
// The pharmacist sets the name for each showing. Patients get it from their link, and every screen follows changes live.
let shop = PHARMACY.name, shopNote = '';
const setShop = n => { shop = String(n ?? '').trim().slice(0, 40) || PHARMACY.name; $('#brand').textContent = shop + shopNote; };
setShop();
const net = (t, ok) => { $('#net').textContent = t; $('#net').className = ok ? 'ok' : ''; };
const text = (v, n = 300) => String(v ?? '').trim().slice(0, n);

/* ---------- signature ---------- */
// Strokes are lists of [x, y] points on a 1000 by 360 pad. Only whole numbers are kept, so a signature can never carry markup.
const sigPath = strokes => strokes.map(p => 'M' + (p.length > 1 ? p : [p[0], p[0]]).map(([x, y]) => x + ' ' + y).join('L')).join('');
const sigSvg = (strokes, extra = '') => `<svg viewBox="0 0 1000 360" ${extra}><path d="${sigPath(strokes)}"/></svg>`;
function cleanSig(x) {
  if (!Array.isArray(x)) return null;
  let left = 1500;
  const clamp = (n, max) => Math.min(max, Math.max(0, Math.round(Number(n)) || 0));
  const out = x.slice(0, 60).map(p => Array.isArray(p) ? p.slice(0, Math.max(0, left)).map(q => (left--, [clamp(q?.[0], 1000), clamp(q?.[1], 360)])) : []).filter(p => p.length);
  const all = out.flat(), span = i => Math.max(...all.map(p => p[i])) - Math.min(...all.map(p => p[i]));
  // A stray tap or dot is not a signature.
  return all.length >= 5 && span(0) + span(1) >= 120 ? out : null;
}

/* ---------- camera ---------- */
let media = null, mediaNote = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// A camera can hand over a track that never sends a picture. Give it a moment before trusting it.
async function sending(m) {
  const t = m.getVideoTracks()[0];
  for (let i = 0; t.muted && i < 15; i++) await sleep(200);
  return t.readyState === 'live' && !t.muted;
}
async function getMedia() {
  const cam = media && !media.fallback && media.getVideoTracks()[0];
  if (cam && cam.readyState === 'live' && !cam.muted) return media;
  media?.getTracks().forEach(t => t.stop());
  $('#mic', stage).textContent = 'Mute'; $('#cam', stage).textContent = 'Camera off';
  for (let i = 0; i < 3; i++) {
    try {
      const got = await navigator.mediaDevices.getUserMedia({ video: { width: 640, facingMode: 'user' }, audio: true });
      if (await sending(got)) { mediaNote = ''; return media = got; }
      got.getTracks().forEach(t => t.stop());
    } catch (e) { if (['NotAllowedError', 'NotFoundError', 'TypeError'].includes(e.name)) break; }
    await sleep(700);
  }
  media = placeholder();
  try {
    (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => media.addTrack(t));
    mediaNote = 'Your camera did not start, so you are on sound only.';
  } catch (e) { mediaNote = 'Camera and microphone are blocked or missing. Allow them in the browser, then reload.'; }
  media.fallback = true;
  return media;
}
function placeholder() {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), g = c.getContext('2d');
  const draw = () => { g.fillStyle = '#17443c'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.font = '32px sans-serif'; g.textAlign = 'center'; g.fillText('Camera off', 320, 250); };
  draw(); const timer = setInterval(draw, 500);
  const m = c.captureStream(5), t = m.getVideoTracks()[0], stop = t.stop.bind(t);
  t.stop = () => { clearInterval(timer); stop(); };
  return m;
}
const stage = document.createElement('section');
stage.className = 'stage'; stage.hidden = true;
stage.innerHTML = `<video id="remote" autoplay playsinline></video><video id="local" autoplay playsinline muted></video>
  <p id="callmsg">Connecting video…</p>
  <div class="callbar"><button type="button" id="mic">Mute</button><button type="button" id="cam">Camera off</button><button type="button" id="hang" class="danger">End call</button></div>`;
let call = null, onCallEnd = () => {};
function attach(c) {
  if (call && call !== c) { const old = call; call = null; old.close(); }
  call = c; stage.hidden = false;
  $('#local', stage).srcObject = media;
  $('#callmsg', stage).hidden = false;
  $('#callmsg', stage).textContent = 'Connecting video…';
  c.on('stream', s => { $('#remote', stage).srcObject = s; $('#remote', stage).play().catch(() => {}); $('#callmsg', stage).textContent = mediaNote; $('#callmsg', stage).hidden = !mediaNote; });
  c.on('close', () => endCall(c));
  c.on('error', () => endCall(c));
}
function endCall(c = call) {
  if (!c || c !== call) return;
  call = null; c.close(); stage.hidden = true; $('#remote', stage).srcObject = null; onCallEnd();
}
$('#hang', stage).onclick = () => endCall();
$('#mic', stage).onclick = e => { const t = media?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; e.target.textContent = t.enabled ? 'Mute' : 'Unmute'; } };
$('#cam', stage).onclick = e => { const t = media?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; e.target.textContent = t.enabled ? 'Camera off' : 'Camera on'; } };

/* ---------- network ---------- */
// Direct connections are tried first. The relay carries the call when a network blocks them.
const peers = new Set();
let ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
async function freshIce() {
  if (!RELAY_URL) return;
  try {
    let res;
    for (let i = 0; i < 3 && !res?.ok; i++) res = await fetch(RELAY_URL, { signal: AbortSignal.timeout(2500) }).catch(() => null);
    if (!res?.ok) throw new Error('relay ' + (res ? res.status : 'timeout'));
    ice = (await res.json()).iceServers;
    peers.forEach(p => { p.options.config = { ...p.options.config, iceServers: ice }; });
  } catch (e) { console.warn('Relay not available yet, trying again shortly', e.message); setTimeout(freshIce, 5000); }
}
const iceReady = freshIce();
setInterval(freshIce, 60 * 60 * 1000);
function makePeer(id) {
  const p = new Peer(id, { config: { iceServers: ice } });
  peers.add(p); p.on('close', () => peers.delete(p));
  return p;
}

/* ---------- shared ---------- */
const LABEL = { waiting: 'Waiting', in_call: 'In consult', ordered: 'Awaiting payment', till: 'Paying at till', claim: 'Medical aid check', paid: 'Paid', out: 'With driver', done: 'Complete', advice: 'Advice given', referred: 'Referred' };
const lines = o => `<ul class="lines">${o.items.map(i => `<li><span>${i.qty} × ${esc(i.name)}<small>${esc(i.directions)}</small></span><b>${rand(i.qty * i.price)}</b></li>`).join('')}</ul>`;
const fee = o => o.fulfil === 'delivery' ? PHARMACY.deliveryFee : 0;
const total = o => o.subtotal + fee(o);
const due = o => Math.max(0, Math.round((total(o) - (o.covered || 0)) * 100) / 100);
const row = (a, b, c = '') => `<p class="sum ${c}"><span>${a}</span><span>${b}</span></p>`;
const totals = o => row('Medicine', rand(o.subtotal)) + (o.fulfil ? row(o.fulfil === 'delivery' ? 'Delivery' : 'Collect in store', rand(fee(o))) : '') + (o.covered ? row('Medical aid pays', '-' + rand(o.covered)) : '') + row(o.covered ? 'Patient pays' : 'Total', rand(due(o)), 'total');
const qrSvg = url => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };

/* ---------- pharmacist ---------- */
function pharmacist() {
  document.body.className = 'desk';
  const KEY = 'pharmacy-demo-2';
  const code8 = () => [...crypto.getRandomValues(new Uint8Array(8))].map(n => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('');
  let S; try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S?.code || !S.cases) S = { code: code8(), till: code8(), driver: code8(), next: 1, cases: {} };
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  save();
  const conns = {}, staffConns = new Set(); let current = null, callCase = null, peer;
  const NAME = 'pharmacy-demo-name', base = location.href.split('#')[0];
  setShop(localStorage.getItem(NAME));
  const makeLink = () => base + '#p=' + S.code + (shop === PHARMACY.name ? '' : '&n=' + encodeURIComponent(shop));
  let link = makeLink();
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  app.innerHTML = `<aside><h1>Patients</h1><div id="queue"></div>
    <label class="shop">Pharmacy name<input id="shop" maxlength="40" placeholder="${esc(PHARMACY.name)}" value="${shop === PHARMACY.name ? '' : esc(shop)}"><small>Set this before you share the patient link.</small></label>
    <details id="invite" open><summary>Patient link</summary><div id="qr"></div><input id="link" readonly aria-label="Patient link" value="${esc(link)}"><button id="copy">Copy link</button>
    ${local ? '<p class="hint">This link only works on this computer. Put the demo online to use a phone.</p>' : ''}</details>
    <details open><summary>Staff screens</summary>${['till', 'driver'].map(x => `<div class="staff"><a target="_blank" rel="noopener" href="${esc(base + '#' + x[0] + '=' + S.code + '-' + S[x])}">Open ${x} screen</a><button data-copy="${x}">Copy link</button></div>`).join('')}<p class="hint">Open these on this computer, or send the link to another phone or laptop.</p></details>
    <label class="tick permit"><input type="checkbox" id="permit"> <span>I hold a PCDT permit<small>Demo switch. Unlocks listed Schedule 3 to 5 medicines.</small></span></label>
    <button id="reset" class="quiet">Clear demo</button></aside><div id="work"><div id="info"></div><div id="act"></div></div>`;
  $('#work').insertBefore(stage, $('#act'));
  if (!local) $('#qr').innerHTML = qrSvg(link);
  $('#shop').oninput = e => {
    setShop(e.target.value); localStorage.setItem(NAME, shop === PHARMACY.name ? '' : shop);
    link = makeLink(); $('#link').value = link; $('#copy').textContent = 'Copy link'; if (!local) $('#qr').innerHTML = qrSvg(link);
    Object.keys(conns).forEach(id => S.cases[id] && push(S.cases[id])); staffConns.forEach(sendStaff);
  };
  $$('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(base + '#' + b.dataset.copy[0] + '=' + S.code + '-' + S[b.dataset.copy]); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; } });
  $('#copy').onclick = async e => { try { await navigator.clipboard.writeText(link); e.target.textContent = 'Copied'; } catch { $('#link').select(); } };
  const allowed = m => m.s <= MAX_SCHEDULE || (!!S.permit && m.s <= PERMIT_MAX && !!m.treats);
  $('#permit').checked = !!S.permit;
  $('#permit').onchange = e => {
    S.permit = e.target.checked;
    // Without a permit, drop anything it had unlocked from consults still in progress.
    for (const c of Object.values(S.cases)) for (const m of MEDICINES) if (c.draft && !allowed(m)) delete c.draft.items[m.id];
    save(); show();
  };
  $('#reset').onclick = () => { if (confirm('Clear all demo patients and make a new link?')) { localStorage.removeItem(KEY); location.reload(); } };

  function push(c) {
    save();
    const k = conns[c.id];
    staffConns.forEach(sendStaff);
    if (k?.open) k.send({ t: 'view', shop, v: { num: c.num, status: c.status, message: c.message, order: c.order, ahead: Object.values(S.cases).filter(x => x.status === 'waiting' && x.num < c.num).length } });
  }
  function set(c, status) {
    c.status = status; push(c);
    Object.values(S.cases).filter(x => x.status === 'waiting').forEach(push);
    queue(); if (current === c.id) show();
  }
  function queue() {
    const all = Object.values(S.cases).sort((a, b) => b.num - a.num);
    $('#queue').innerHTML = all.length ? all.map(c => `<button class="case ${c.id === current ? 'on' : ''}" data-id="${esc(c.id)}"><b>#${c.num} ${esc(c.intake.name)}</b><span>${esc(c.intake.issue)}</span><i class="tag ${c.status}">${LABEL[c.status]}</i>${conns[c.id]?.open ? '' : '<small>offline</small>'}</button>`).join('') : '<p class="hint">Nobody is waiting. Share the patient link to begin.</p>';
    $$('.case').forEach(b => b.onclick = () => { current = b.dataset.id; queue(); show(); });
  }
  function warnings(m, k) {
    const a = k.allergies.toLowerCase();
    const w = m.allergy.filter(x => a.includes(x)).map(x => 'Allergy: ' + x).concat(m.caution.filter(x => k.conditions.includes(x)).map(x => 'Condition: ' + CONDITIONS[x].toLowerCase()));
    if (Number(k.age) < 12) w.push('Age: child under 12');
    return w;
  }
  function show() {
    const c = S.cases[current], info = $('#info'), act = $('#act');
    if (!c) { info.innerHTML = '<div class="empty"><h2>Choose a patient</h2><p>Their details and the video call open here.</p></div>'; act.innerHTML = ''; return; }
    const k = c.intake, consulting = ['waiting', 'in_call'].includes(c.status);
    info.innerHTML = `<div class="head"><h2>${esc(k.name)}, ${esc(k.age)}</h2>${consulting && callCase !== c.id ? '<button id="call" class="primary">Start video call</button>' : ''}</div>
      <p class="issue">${esc(k.issue)} <small>for ${esc(k.duration)}</small></p>
      <dl><dt>Allergies</dt><dd>${esc(k.allergies)}</dd><dt>Current medicine</dt><dd>${esc(k.meds)}</dd><dt>Conditions</dt><dd>${esc(k.conditions.map(x => CONDITIONS[x]).join(', ') || 'None ticked')}</dd><dt>Phone</dt><dd>${esc(k.phone)}</dd><dt>Address</dt><dd>${esc(k.address)}</dd></dl>`;
    if ($('#call')) $('#call').onclick = async e => {
      if (!conns[c.id]?.open) { e.target.textContent = 'Patient is offline'; return; }
      if (callCase) { e.target.textContent = 'End the other call first'; return; }
      e.target.disabled = true; await getMedia();
      if (!conns[c.id]?.open) { show(); return; }
      callCase = c.id; attach(peer.call(conns[c.id].peer, media)); set(c, 'in_call');
    };
    if (consulting) return consult(c, act);
    order(c, act);
  }
  function consult(c, act) {
    c.draft ||= { notes: '', message: '', items: {} };
    const d = c.draft;
    act.innerHTML = `<h3>Medicine</h3><p class="hint">Sample list. ${S.permit ? `Permit on: up to Schedule ${PERMIT_MAX}, for listed conditions only.` : `You can supply up to Schedule ${MAX_SCHEDULE}.`}</p><input id="find" type="search" placeholder="Search medicine" aria-label="Search medicine"><div class="meds">${[...MEDICINES].sort((a, b) => !!d.items[b.id] - !!d.items[a.id]).map(m => {
      const locked = !allowed(m), reason = m.s > MAX_SCHEDULE, it = d.items[m.id], w = warnings(m, c.intake);
      return `<div data-name="${esc(m.name.toLowerCase())}" class="med ${locked ? 'locked' : ''} ${it ? 'picked' : ''}"><label><input type="checkbox" data-m="${m.id}" ${it ? 'checked' : ''} ${locked ? 'disabled' : ''}><span>${esc(m.name)}<small>Schedule ${m.s}${locked ? (m.treats ? ', needs a permit or prescription' : ', doctor only') : ', ' + rand(m.price)}</small></span></label>
      ${it && w.length ? `<div class="warn"><b>Check before you supply this</b>${w.map(x => `<div>${esc(x)}</div>`).join('')}<label><input type="checkbox" data-ok="${m.id}" ${it.ok ? 'checked' : ''}> I have checked this with the patient</label></div>` : ''}
      ${it ? `${reason ? `<label class="why">Condition being treated<select data-w="${m.id}"><option value="">Choose</option>${m.treats.map(x => `<option ${it.reason === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : ''}<div class="row"><label>Qty<input type="number" min="1" max="5" value="${it.qty}" data-q="${m.id}"></label><label class="grow">Directions<input value="${esc(it.directions)}" maxlength="200" data-d="${m.id}"></label></div>` : ''}</div>`; }).join('')}</div><p class="hint" id="none" hidden>No medicine matches that search.</p>
      <label>Private consult notes<textarea id="notes" rows="2">${esc(d.notes)}</textarea></label>
      <label>Message to patient<textarea id="msg" rows="2" placeholder="Advice, or who to see and why">${esc(d.message)}</textarea></label>
      <p id="err" role="alert"></p><div class="actions"><button class="primary" id="send">Send medicine to patient</button><button id="adv">Advice only</button><button id="ref">Refer to doctor</button></div>`;
    $$('[data-m]', act).forEach(x => x.onchange = () => { x.checked ? d.items[x.dataset.m] = { qty: 1, directions: 'Use as explained on the call and in the leaflet', ok: false } : delete d.items[x.dataset.m]; save(); consult(c, act); $(`[data-m="${x.dataset.m}"]`, act).focus(); });
    $$('[data-ok]', act).forEach(x => x.onchange = () => { d.items[x.dataset.ok].ok = x.checked; save(); });
    $$('[data-w]', act).forEach(x => x.onchange = () => { d.items[x.dataset.w].reason = x.value; save(); });
    $$('[data-q]', act).forEach(x => x.onchange = () => { x.value = d.items[x.dataset.q].qty = Math.min(5, Math.max(1, parseInt(x.value) || 1)); save(); });
    $$('[data-d]', act).forEach(x => x.oninput = () => { d.items[x.dataset.d].directions = x.value; save(); });
    $('#find').oninput = e => {
      const q = e.target.value.trim().toLowerCase(); let n = 0;
      $$('.med', act).forEach(x => { x.hidden = !x.classList.contains('picked') && !x.dataset.name.includes(q); n += !x.hidden; });
      $('#none').hidden = n > 0;
    };
    $('#notes').oninput = e => { d.notes = e.target.value; save(); };
    $('#msg').oninput = e => { d.message = e.target.value; save(); };
    const fail = t => { $('#err').textContent = t; };
    const finish = status => { c.message = text(d.message, 1000); set(c, status); };
    $('#send').onclick = () => {
      if (c.status !== 'in_call') return fail('Speak to the patient on video first.');
      const picked = MEDICINES.filter(m => allowed(m) && d.items[m.id]);
      if (!picked.length) return fail('Choose at least one medicine.');
      if (picked.some(m => warnings(m, c.intake).length && !d.items[m.id].ok)) return fail('Tick the safety check on each flagged medicine.');
      if (picked.some(m => !d.items[m.id].directions.trim())) return fail('Add directions for each medicine.');
      if (picked.some(m => m.s > MAX_SCHEDULE && !m.treats.includes(d.items[m.id].reason))) return fail('Choose the condition for each Schedule 3 to 5 medicine.');
      const items = picked.map(m => ({ ...(m.s > MAX_SCHEDULE && { s: m.s, reason: d.items[m.id].reason }), name: m.name, price: m.price, qty: d.items[m.id].qty, directions: text(d.items[m.id].directions, 200) }));
      c.order = { ref: 'RX' + String(c.num).padStart(4, '0'), items, subtotal: items.reduce((n, i) => n + i.qty * i.price, 0), paid: [] };
      log(c, 'Pharmacist sent the order to the patient and the till');
      finish('ordered');
    };
    const needMsg = status => () => c.status !== 'in_call' ? fail('Speak to the patient on video first.') : d.message.trim() ? finish(status) : fail('Write a message to the patient first.');
    $('#adv').onclick = needMsg('advice'); $('#ref').onclick = needMsg('referred');
  }
  function order(c, act) {
    const o = c.order;
    let h = c.message ? `<h3>Message sent</h3><p>${esc(c.message)}</p>` : '';
    if (o) {
      h += `<h3>Order ${o.ref}</h3>${lines(o)}${totals(o)}`;
      h += o.items.filter(i => i.reason).map(i => `<p class="hint">Supplied under permit: ${esc(i.name)}, Schedule ${i.s}, for ${esc(i.reason.toLowerCase())}.</p>`).join('');
      h += o.packed ? `<div class="lock open">${c.status === 'done' ? 'Handed over.' : c.status === 'out' ? 'On its way to the patient.' : 'Packed. The till will release it once it is paid.'}</div>` : '<div class="lock">Pack this and lock it in the cage. The till can only release it after payment.</div><div class="actions"><button class="primary" id="pack">Packed and sent to till</button></div>';
      if (o.proof) h += `<h3>Proof of delivery</h3><p>Received by <b>${esc(o.proof.name)}</b>, ${new Date(o.proof.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. The driver confirmed they are older than 14.</p>${sigSvg(o.proof.strokes, 'class="sig" role="img" aria-label="Signature"')}`;
      h += `<h3>Order history</h3><ol class="log">${(c.log || []).map(l => `<li><time>${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time> ${esc(l.t)}</li>`).join('')}</ol>`;
    }
    if (c.draft?.notes) h += `<h3>Private notes</h3><p>${esc(c.draft.notes)}</p>`;
    act.innerHTML = h;
    if ($('#pack')) $('#pack').onclick = () => { o.packed = true; log(c, 'Packed and locked for the till'); set(c, c.status); };
  }
  const log = (c, t) => (c.log ||= []).push({ t, at: Date.now() });
  function paid(c, how, amount) {
    const o = c.order;
    if (amount > 0) { o.paid.push({ how, amount, at: Date.now() }); log(c, how + ' paid ' + rand(amount)); }
    if (due(o) - o.paid.filter(p => p.how !== 'Medical aid').reduce((n, p) => n + p.amount, 0) > 0.004) return set(c, 'ordered');
    o.pin = String(1000 + crypto.getRandomValues(new Uint16Array(1))[0] % 9000);
    set(c, 'paid');
  }

  /* Till and driver only receive what they need: no symptoms, allergies or notes. */
  function sendStaff(k) {
    if (!k.open) return;
    const all = Object.values(S.cases).filter(c => c.order).sort((a, b) => b.num - a.num);
    const orders = k.role === 'till'
      ? all.map(({ id, status, intake, order: o }) => ({ id, status, name: intake.name, ref: o.ref, items: o.items.map(({ name, qty, price }) => ({ name, qty, price, directions: '' })), subtotal: o.subtotal, fulfil: o.fulfil, covered: o.covered, scheme: o.scheme, member: o.member, packed: !!o.packed, paid: o.paid, via: o.via, failed: o.failed, change: o.change }))
      : all.filter(c => c.status === 'out').map(({ id, status, intake, order: o }) => ({ id, status, ref: o.ref, via: o.via, name: intake.name, phone: intake.phone, address: intake.address }));
    k.send({ t: 'orders', shop, orders });
  }
  function staffAction(k, m) {
    const c = S.cases[text(m.id, 60)], o = c?.order, till = k.role === 'till';
    const no = msg => k.send({ t: 'err', id: c?.id, msg });
    if (!o) return;
    const is = (a, st) => m.a === a && c.status === st;
    if (till && is('approve', 'claim')) {
      const n = Math.round(Number(m.amount) * 100) / 100;
      if (!(n > 0 && n <= total(o))) return no('Enter an amount from R0.01 to ' + rand(total(o)) + '.');
      o.covered = n; paid(c, 'Medical aid', n);
    } else if (till && is('decline', 'claim')) { o.declined = true; delete o.scheme; delete o.member; log(c, 'Medical aid declined'); set(c, 'ordered'); }
    else if (till && is('cash', 'till')) {
      const n = Number(m.amount);
      if (!(n >= due(o))) return no('Cash given is less than ' + rand(due(o)) + '.');
      o.change = Math.round((n - due(o)) * 100) / 100; paid(c, 'Cash', due(o));
    } else if (till && is('machine', 'till')) paid(c, 'Card machine', due(o));
    else if (till && is('release', 'paid') && o.fulfil === 'delivery') { if (!o.packed) return no('The pharmacist has not packed this yet.'); delete o.failed; o.via = m.via === 'courier' ? 'courier' : 'driver'; log(c, o.via === 'courier' ? 'Courier booked and parcel handed over (demo)' : 'Till handed the parcel to our driver'); set(c, 'out'); }
    else if ((till && is('handover', 'paid') && o.fulfil === 'collect') || (!till && is('handover', 'out'))) {
      if (!o.packed) return no('The pharmacist has not packed this yet.');
      const sig = till ? null : cleanSig(m.sig);
      if (!till) {
        if (text(m.name, 60).length < 2) return no('Enter the name of the person receiving this.');
        if (m.adult !== true) return no('Only hand this to someone older than 14. Otherwise return it to the pharmacy.');
        if (!sig) return no('Ask them to sign in the box.');
      }
      if (text(m.pin, 4) !== o.pin) return no('That PIN does not match.');
      if (!till) o.proof = { name: text(m.name, 60), strokes: sig, at: Date.now() };
      log(c, till ? 'Patient collected in store' : 'Delivered to ' + o.proof.name + ', signed, PIN confirmed'); set(c, 'done');
    } else if (!till && is('fail', 'out')) { o.failed = text(m.reason, 100) || 'Could not deliver'; log(c, 'Delivery failed: ' + o.failed); set(c, 'paid'); }
  }

  function cleanIntake(x) {
    const k = {};
    for (const f of ['name', 'age', 'phone', 'address', 'issue', 'duration', 'allergies', 'meds']) if (!(k[f] = text(x?.[f]))) return null;
    k.conditions = Array.isArray(x.conditions) ? x.conditions.filter(v => Object.hasOwn(CONDITIONS, v)) : [];
    return k;
  }
  function receive(k, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'staff') {
      if (!['till', 'driver'].includes(m.role) || m.key !== S[m.role]) { k.send({ t: 'denied' }); return; }
      k.role = m.role; staffConns.add(k); sendStaff(k); return;
    }
    if (k.role) { if (m.t === 'do') staffAction(k, m); return; }
    if (m.t === 'join' || m.t === 'resume') {
      const id = text(m.id, 60); if (!/^[0-9a-f-]{36}$/.test(id)) return;
      let c = S.cases[id];
      if (!c && m.t === 'join') { const intake = cleanIntake(m.intake); if (intake) c = S.cases[id] = { id, num: S.next++, status: 'waiting', intake }; }
      if (!c) { k.send({ t: 'gone' }); return; }
      const old = conns[id]; conns[id] = k; k.caseId = id; if (old && old !== k) old.close();
      push(c); queue(); if (!current) { current = id; queue(); show(); }
    }
    const c = S.cases[k.caseId];
    if (m.t === 'change' && c?.status === 'till') return set(c, 'ordered');
    if (m.t === 'pay' && c?.status === 'ordered') {
      const o = c.order;
      if (!o.covered) o.fulfil = m.fulfil === 'collect' ? 'collect' : 'delivery';
      if (m.how === 'aid' && !o.covered && !o.declined) {
        const scheme = text(m.scheme, 60), member = text(m.member, 30);
        if (!scheme || !member) return;
        Object.assign(o, { scheme, member }); log(c, 'Medical aid claim sent to the till'); set(c, 'claim');
      } else if (m.how === 'till' && o.fulfil === 'collect') { log(c, 'Patient chose to pay at the till'); set(c, 'till'); }
      else if (m.how === 'card' || m.how === 'eft') paid(c, m.how === 'card' ? 'Online card' : 'Instant EFT', due(o));
    }
  }
  onCallEnd = () => { callCase = null; if (S.cases[current]) show(); };
  function start() { net('Connecting…'); iceReady.then(begin); }
  function begin() {
    peer = makePeer('rxdemo-' + S.code);
    const me = peer;
    peer.on('open', () => net('Online', true));
    peer.on('connection', k => { k.on('data', m => receive(k, m)); k.on('close', () => { staffConns.delete(k); if (conns[k.caseId] === k) { delete conns[k.caseId]; if (callCase === k.caseId) endCall(); queue(); } }); });
    peer.on('disconnected', () => { net('Reconnecting…'); setTimeout(() => { if (!me.destroyed && me.disconnected) me.reconnect(); }, 2000); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') { net('Already open in another tab. Retrying…'); me.destroy(); setTimeout(start, 4000); }
      else if (e.type !== 'peer-unavailable') net('Connection problem. Retrying…');
      if (me.destroyed && e.type !== 'unavailable-id') setTimeout(start, 4000);
    });
  }
  queue(); show(); start();
}

/* ---------- patient ---------- */
function patient(code) {
  document.body.className = 'phone';
  const KEY = 'pharmacy-demo-patient-' + code;
  let me; try { me = JSON.parse(sessionStorage.getItem(KEY)); } catch { me = null; }
  let view = null, why = '', peer, conn, timer, joined = false, checkout = null, choice = { fulfil: 'delivery', how: 'card' };
  app.innerHTML = '<div id="top"></div><div id="body"></div>';
  $('#body').before(stage);
  const body = $('#body');
  const field = (n, l, a = '') => `<label>${l}<input name="${n}" maxlength="300" required ${a}></label>`;

  function form() {
    net('');
    body.innerHTML = `<h1>Ask the pharmacist</h1><p>Tell us what is wrong, then speak to the pharmacist on video. The consult is free. You only pay for medicine.</p>
      <button type="button" id="sample" class="quiet">Fill in a sample patient</button>
      <form><fieldset><legend>Do you have any of these right now?</legend>${RED_FLAGS.map(f => `<label class="tick"><input type="checkbox" class="red"> ${f}</label>`).join('')}</fieldset>
      ${field('issue', 'What is the problem?')}${field('duration', 'How long have you had it?')}${field('name', 'Name')}${field('age', 'Age', 'type="number" min="0" max="120"')}
      ${field('phone', 'Phone', 'type="tel"')}${field('address', 'Delivery address')}${field('allergies', 'Allergies', 'placeholder="Type None if you have none"')}${field('meds', 'Medicine you take now', 'placeholder="Type None if you take none"')}
      <fieldset><legend>Tick any that apply</legend>${Object.entries(CONDITIONS).map(([k, v]) => `<label class="tick"><input type="checkbox" name="conditions" value="${k}"> ${v}</label>`).join('')}</fieldset>
      <label class="tick"><input type="checkbox" required id="consent"> I agree to a video consult and to the pharmacist seeing these details.</label>
      <button class="primary">Join the queue</button><p class="hint">Your browser will ask to use your camera and microphone.</p></form>`;
    const f = $('form', body);
    $('#sample').onclick = () => { for (const [k, v] of Object.entries(SAMPLE)) if (k !== 'conditions') f.elements[k].value = v; $$('[name=conditions]', f).forEach(x => x.checked = SAMPLE.conditions.includes(x.value)); };
    $$('.red', f).forEach(x => x.onchange = () => x.checked && emergency());
    f.onsubmit = async e => {
      e.preventDefault(); $('button.primary', f).disabled = true;
      const d = new FormData(f), intake = Object.fromEntries(d); intake.conditions = d.getAll('conditions');
      await getMedia();
      me = { id: crypto.randomUUID(), intake }; sessionStorage.setItem(KEY, JSON.stringify(me));
      draw(); connect();
    };
  }
  function emergency() {
    body.innerHTML = `<div class="emergency"><h1>Get urgent help now</h1><p>A video consult is not safe for this. Call an ambulance or go to the nearest emergency room.</p><a href="tel:112">Call 112 from a cellphone</a><a href="tel:10177">Call 10177 for an ambulance</a></div><button class="quiet" id="back">I ticked that by mistake</button>`;
    $('#back').onclick = form;
  }
  function draw() {
    const v = view;
    if (v?.status !== 'ordered') checkout = null;
    if (!v) {
      body.innerHTML = why === 'link' ? '<div class="wait"><h1>We cannot find the pharmacy</h1><p>This link may be old, or the pharmacist screen is closed. Ask the pharmacy for a new link, or scan the code on their screen.</p><p class="hint">Still trying…</p></div>'
        : why === 'network' ? '<div class="wait"><h1>Your network is blocking the connection</h1><p>Switch between Wi-Fi and mobile data. This page will keep trying.</p></div>'
        : '<div class="wait"><h1>Connecting to the pharmacy…</h1><p>Keep this page open.</p></div>';
      return;
    }
    const o = v.order, msg = v.message ? `<blockquote><b>From your pharmacist</b><p>${esc(v.message)}</p></blockquote>` : '';
    if (v.status === 'waiting') body.innerHTML = `<div class="wait"><p>You are number</p><strong class="big">${v.ahead + 1}</strong><h1>in the queue</h1><p>The video opens here when the pharmacist is ready. Keep this page open.</p>${mediaNote ? `<p class="warn">${esc(mediaNote)}</p>` : ''}</div>`;
    else if (v.status === 'in_call') body.innerHTML = '<div class="wait"><h1>You are with the pharmacist</h1><p>Anything they recommend will appear here.</p></div>';
    else if (v.status === 'advice') body.innerHTML = `<h1>No medicine needed</h1>${msg}`;
    else if (v.status === 'referred') body.innerHTML = `<h1>Please see a doctor</h1>${msg}`;
    else if (v.status === 'ordered') pay(o, msg);
    else if (v.status === 'till') {
      body.innerHTML = `<h1>Pay at the till</h1><p>Show this number to the cashier.</p><div class="pin"><p>Order number</p><strong>${esc(o.ref)}</strong></div>${lines(o)}${totals(o)}<button id="change">Pay another way</button>`;
      $('#change').onclick = () => conn?.open && conn.send({ t: 'change' });
    } else {
      const fast = o.fulfil === 'delivery', cleared = ['paid', 'out', 'done'].includes(v.status);
      const steps = [['Paid', cleared], ['Packed', o.packed], ...(fast ? [['On its way', ['out', 'done'].includes(v.status)]] : []), [fast ? 'Delivered' : 'Collected', v.status === 'done']];
      const head = v.status === 'claim' ? 'Checking with your medical aid' : v.status === 'done' ? (fast ? 'Delivered' : 'Collected') : v.status === 'out' ? 'On its way' : o.failed ? 'We could not deliver' : !o.packed ? 'Being packed' : fast ? 'Waiting for the driver' : 'Ready to collect';
      body.innerHTML = `<h1>${head}</h1>${o.failed && v.status === 'paid' ? `<p class="warn">Driver's note: ${esc(o.failed)}. The pharmacy will try again.</p>` : ''}
        <ol class="track">${steps.map(([n, did]) => `<li class="${did ? 'did' : ''}">${n}</li>`).join('')}</ol>
        ${v.status === 'out' ? `<p>${o.via === 'courier' ? 'A courier has your parcel.' : 'Our driver has your parcel.'}</p>` : ''}
        ${o.pin && v.status !== 'done' ? `<div class="pin"><p>Give this PIN when you get your medicine</p><strong>${esc(o.pin)}</strong></div>` : ''}${msg}<h3>${cleared ? 'Receipt ' : 'Order '}${esc(o.ref)}</h3>${lines(o)}${totals(o)}
        ${o.paid.map(p => `<p class="hint">${esc(p.how)}: ${rand(p.amount)}</p>`).join('')}`;
    }
  }
  function pay(o, msg) {
    if (checkout) return pageCheckout(o);
    const part = !!o.covered;
    if (part) choice.fulfil = o.fulfil;
    if (choice.how === 'aid' && (part || o.declined)) choice.how = 'card';
    const pick = (n, v, l, sub = '') => `<label><input type="radio" name="${n}" value="${v}" ${choice[n] === v ? 'checked' : ''}> <span>${l}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
    body.innerHTML = `<h1>${part ? 'Pay the difference' : 'Your medicine'}</h1>${o.declined ? '<p class="warn">Your medical aid did not approve this. Please pay another way.</p>' : ''}${msg}${lines(o)}<form>
      ${part ? '' : `<fieldset class="pick"><legend>How do you want it?</legend>${pick('fulfil', 'delivery', 'Deliver to me')}${pick('fulfil', 'collect', 'I will collect')}</fieldset>`}
      <fieldset class="pick"><legend>How are you paying?</legend>${pick('how', 'card', 'Card')}${pick('how', 'eft', 'Instant EFT')}${part || o.declined ? '' : pick('how', 'aid', 'Medical aid', 'You only pay what your scheme does not cover')}<div id="attill">${pick('how', 'till', 'At the till', 'Cash or card when you collect')}</div></fieldset>
      <div id="aid" hidden><label>Scheme<input name="scheme" maxlength="60"></label><label>Member number<input name="member" maxlength="30" placeholder="Use a made-up number"></label></div>
      <div id="tot"></div><button class="primary"></button></form>`;
    const f = $('form', body), el = f.elements;
    const upd = () => {
      if (!part) choice.fulfil = el.fulfil.value;
      const canTill = choice.fulfil === 'collect'; $('#attill').hidden = !canTill;
      if (!canTill && el.how.value === 'till') el.how.value = 'card';
      choice.how = el.how.value;
      const aid = choice.how === 'aid'; $('#aid').hidden = !aid; el.scheme.required = el.member.required = aid;
      const now = { ...o, fulfil: choice.fulfil }; $('#tot').innerHTML = totals(now);
      $('button.primary', f).textContent = aid ? 'Send to medical aid (demo)' : choice.how === 'till' ? 'Pay at the till' : 'Continue to payment';
    };
    f.onchange = upd; upd();
    f.onsubmit = e => {
      e.preventDefault();
      if (['card', 'eft'].includes(choice.how)) { checkout = { state: '' }; draw(); return; }
      if (!conn?.open) { $('button.primary', f).textContent = 'Reconnecting, try again in a moment'; return; }
      $('button.primary', f).disabled = true;
      conn.send({ t: 'pay', how: choice.how, fulfil: choice.fulfil, scheme: el.scheme.value, member: el.member.value });
    };
  }
  function pageCheckout(o) {
    const amount = rand(due({ ...o, fulfil: choice.fulfil })), card = choice.how === 'card', busy = checkout.state === 'busy';
    body.innerHTML = `<div class="checkout"><p class="test">Test payment. No money moves.</p><p>${esc(shop)}, order ${esc(o.ref)}</p><strong class="amount">${amount}</strong>
      ${checkout.state === 'declined' ? '<p class="warn" role="alert">Payment declined by the test bank. Choose the approved option and try again.</p>' : ''}
      <form>${card ? '<label>Card number<input value="4242 4242 4242 4242" readonly></label><div class="row"><label class="grow">Expiry<input value="12 / 30" readonly></label><label class="grow">CVV<input value="123" readonly></label></div>' : '<label>Bank<input value="Test Bank" readonly></label><label>Account<input value="Everyday account (sample)" readonly></label>'}
      <fieldset class="pick"><legend>What should the test bank do?</legend><label><input type="radio" name="res" value="ok" checked> Approve</label><label><input type="radio" name="res" value="no"> Decline</label></fieldset>
      <button class="primary" ${busy ? 'disabled' : ''}>${busy ? 'Contacting your bank…' : 'Pay ' + amount}</button></form><button id="back" ${busy ? 'disabled' : ''}>Back</button></div>`;
    $('#back').onclick = () => { checkout = null; draw(); };
    $('form', body).onsubmit = e => {
      e.preventDefault();
      const ok = e.target.elements.res.value === 'ok', mine = checkout; mine.state = 'busy'; draw();
      setTimeout(() => {
        if (checkout !== mine) return;
        if (!ok) mine.state = 'declined';
        else if (conn?.open) return conn.send({ t: 'pay', how: choice.how, fulfil: choice.fulfil });
        else mine.state = '';
        draw();
      }, 1200);
    };
  }
  const stuck = w => { if (why !== w) { why = w; if (me && !view) draw(); } };
  function retry() { clearTimeout(timer); timer = setTimeout(connect, 3000); }
  function connect() {
    clearTimeout(timer);
    if (!me) return;
    if (!peer || peer.destroyed) {
      net('Connecting…'); peer = makePeer();
      peer.on('open', () => iceReady.then(connect));
      peer.on('call', async c => { await getMedia(); c.answer(media); attach(c); });
      peer.on('error', e => { const off = e.type === 'peer-unavailable'; net(off ? 'Pharmacy is offline. Retrying…' : 'Connection problem. Retrying…'); stuck(off ? 'link' : 'network'); retry(); });
      return;
    }
    if (peer.disconnected) { peer.reconnect(); return retry(); }
    if (!peer.open || conn?.open) return;
    const k = conn = peer.connect('rxdemo-' + code, { reliable: true });
    timer = setTimeout(() => { if (!k.open) { net('Network blocked. Retrying…'); stuck('network'); k.close(); connect(); } }, 12000);
    k.on('open', () => { clearTimeout(timer); why = ''; net('Connected', true); k.send(joined ? { t: 'resume', id: me.id } : { t: 'join', id: me.id, intake: me.intake }); });
    k.on('data', m => {
      if (conn !== k) return;
      if (m.t === 'view') { setShop(m.shop); if (!joined && checkout?.state === 'busy') checkout.state = ''; joined = true; const same = JSON.stringify(m.v) === JSON.stringify(view); view = m.v; if (!same) draw(); }
      if (m.t === 'gone') { sessionStorage.removeItem(KEY); me = view = null; joined = false; form(); }
    });
    k.on('close', () => { if (conn === k) { if (checkout?.state === 'busy') { checkout.state = ''; draw(); } net('Reconnecting…'); retry(); } });
  }
  if (me) { draw(); connect(); } else form();
}

/* ---------- till and driver ---------- */
function staff(role, code, key) {
  document.body.className = 'staffer ' + role;
  shopNote = role === 'till' ? ', till' : ', driver'; setShop();
  document.title = role === 'till' ? 'Till' : 'Driver';
  let orders = null, errs = {}, ink = {}, peer, conn, timer, denied = false;
  const slip = document.createElement('section'); slip.id = 'slip'; document.body.append(slip);
  const send = (id, a, more = {}) => { if (!conn?.open) { errs[id] = 'Not connected. Try again in a moment.'; return draw(); } delete errs[id]; conn.send({ t: 'do', id, a, ...more }); };
  const val = id => document.getElementById(id)?.value.trim() || '';

  function draw() {
    if (denied) { app.innerHTML = '<div class="empty"><h2>This link is not valid</h2><p>Ask the pharmacist for a new one.</p></div>'; return; }
    if (!orders) { app.innerHTML = '<div class="empty"><h2>Connecting to the pharmacy…</h2><p>The pharmacist screen must be open.</p></div>'; return; }
    // Redrawing must not wipe what the cashier is typing.
    const typed = Object.fromEntries($$('input[id], select[id]', app).map(x => [x.id, x.type === 'checkbox' ? x.checked : x.value])), focus = document.activeElement?.id;
    app.innerHTML = role === 'till' ? till() : driver();
    for (const [id, v] of Object.entries(typed)) { const x = document.getElementById(id); if (x) x[typeof v === 'boolean' ? 'checked' : 'value'] = v; }
    if (focus) document.getElementById(focus)?.focus();
    $$('[data-a]', app).forEach(b => b.onclick = () => {
      const id = b.dataset.id, a = b.dataset.a;
      if (a === 'slip') return print(orders.find(o => o.id === id));
      send(id, a, { amount: val('amt-' + id), pin: val('pin-' + id), reason: val('why-' + id), via: b.dataset.via, name: val('who-' + id), adult: !!document.getElementById('age-' + id)?.checked, sig: ink[id] });
    });
    $$('[data-pad]', app).forEach(pad);
  }
  function pad(svg) {
    const id = svg.dataset.pad, strokes = ink[id] ||= [], paint = () => svg.firstElementChild.setAttribute('d', sigPath(strokes));
    let line = null;
    const at = e => { const b = svg.getBoundingClientRect(); return [Math.round((e.clientX - b.left) / b.width * 1000), Math.round((e.clientY - b.top) / b.height * 360)].map((n, i) => Math.min(i ? 360 : 1000, Math.max(0, n))); };
    svg.onpointerdown = e => { e.preventDefault(); svg.setPointerCapture(e.pointerId); strokes.push(line = [at(e)]); paint(); };
    svg.onpointermove = e => { if (!line) return; const p = at(e), q = line.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 6) { line.push(p); paint(); } };
    svg.onpointerup = svg.onpointercancel = () => { line = null; };
    document.getElementById('wipe-' + id).onclick = () => { strokes.length = 0; paint(); };
  }
  const btn = (o, a, t, main) => `<button data-a="${a}" data-id="${esc(o.id)}" class="${main ? 'primary' : ''}">${t}</button>`;
  const inp = (o, k, label, extra = '') => `<label>${label}<input id="${k}-${esc(o.id)}" autocomplete="off" ${extra}></label>`;
  const pin = o => inp(o, 'pin', 'Patient PIN', 'inputmode="numeric" maxlength="4"');

  function till() {
    const sums = {}; orders.forEach(o => o.paid.forEach(p => sums[p.how] = (sums[p.how] || 0) + p.amount));
    const now = o => ['claim', 'till'].includes(o.status) || (o.status === 'paid' && o.packed);
    const groups = [['Needs you now', orders.filter(now)], ['Waiting on someone else', orders.filter(o => !now(o) && o.status !== 'done')], ['Complete', orders.filter(o => o.status === 'done')]];
    return `<div class="takings">${Object.entries(sums).map(([k, v]) => `<div><small>${esc(k)}</small><b>${rand(v)}</b></div>`).join('') || '<p class="hint">No takings yet.</p>'}</div>` +
      (orders.length ? groups.filter(g => g[1].length).map(([t, list]) => `<h2>${t}</h2><div class="tickets">${list.map(ticket).join('')}</div>`).join('') : '<div class="empty"><h2>No orders yet</h2><p>Orders appear here when the pharmacist sends medicine to a patient.</p></div>');
  }
  function ticket(o) {
    const locked = !['paid', 'out', 'done'].includes(o.status);
    let act = '';
    if (o.status === 'ordered') act = '<p class="hint">Waiting for the patient to pay on their phone.</p>';
    if (o.status === 'claim') act = `<p>${esc(o.scheme)}, member ${esc(o.member)}</p><div class="actions">${inp(o, 'amt', 'Medical aid pays (R)', `type="number" min="0" step="0.01" value="${total(o)}"`)}${btn(o, 'approve', 'Approve claim (demo)', 1)}${btn(o, 'decline', 'Decline')}</div>`;
    if (o.status === 'till') act = `<div class="actions">${inp(o, 'amt', 'Cash given (R)', 'type="number" min="0" step="0.01"')}${btn(o, 'cash', 'Take cash', 1)}${btn(o, 'machine', 'Card machine approved')}</div>`;
    if (o.status === 'paid') act = !o.packed ? '<p class="hint">Paid. Waiting for the pharmacist to pack.</p>' : o.fulfil === 'delivery' ? `<div class="actions">${btn(o, 'release', 'Hand to our driver', 1)}<button data-a="release" data-via="courier" data-id="${esc(o.id)}">Book a courier (demo)</button></div>` : `<div class="actions">${pin(o)}${btn(o, 'handover', 'Hand to patient', 1)}</div>`;
    if (o.status === 'out') act = `<p class="hint">${o.via === 'courier' ? 'With the courier.' : 'With our driver.'}</p>`;
    return `<article class="ticket"><div class="head"><h3>${esc(o.ref)} ${esc(o.name)}</h3><i class="tag ${o.status}">${LABEL[o.status]}</i></div>
      <div class="lock ${locked ? '' : 'open'}">${locked ? 'Keep locked' : 'Payment cleared'}${o.packed ? ', packed' : ', not packed yet'}</div>${lines(o)}${totals(o)}
      ${o.change ? `<p class="change">Change given: <b>${rand(o.change)}</b></p>` : ''}${o.failed && o.status === 'paid' ? `<p class="warn">Delivery failed: ${esc(o.failed)}</p>` : ''}
      ${act}<p class="err" role="alert">${esc(errs[o.id] || '')}</p>${locked ? '' : btn(o, 'slip', 'Print slip')}</article>`;
  }
  function driver() {
    if (!orders.length) return '<div class="empty"><h2>No deliveries</h2><p>Parcels appear here when the till hands them over.</p></div>';
    return `<h1>${orders.length} to deliver</h1>` + orders.map(o => `<article class="ticket"><h3>${esc(o.ref)} ${esc(o.name)}</h3>${o.via === 'courier' ? '<p class="hint">Courier job (demo)</p>' : ''}<p class="addr">${esc(o.address)}</p>
      <div class="actions"><a class="btn" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}">Open map</a><a class="btn" href="tel:${esc(o.phone.replace(/[^0-9+]/g, ''))}">Call</a></div>
      <div class="handover"><h4>Handover</h4>${inp(o, 'who', 'Received by (name)', 'maxlength="60"')}
      <label class="tick"><input type="checkbox" id="age-${esc(o.id)}"> They are older than 14</label>
      <p class="siglabel">Signature<button type="button" class="quiet" id="wipe-${esc(o.id)}">Clear</button></p>${sigSvg(ink[o.id] || [], `class="sig pad" data-pad="${esc(o.id)}" role="img" aria-label="Sign here"`)}</div>
      <div class="actions">${pin(o)}${btn(o, 'handover', 'Delivered', 1)}</div><p class="err" role="alert">${esc(errs[o.id] || '')}</p>
      <details><summary>Could not deliver</summary><label>Reason<select id="why-${esc(o.id)}"><option>Nobody home</option><option>Wrong address</option><option>Patient refused it</option><option>Unsafe to deliver</option></select></label>${btn(o, 'fail', 'Return to pharmacy')}</details></article>`).join('');
  }
  function print(o) {
    slip.innerHTML = `<h2>${esc(shop)}</h2><p>DEMO SLIP, NOT A TAX INVOICE</p><p>${esc(o.ref)}<br>${esc(o.name)}<br>${new Date().toLocaleString()}</p>${lines(o)}${totals(o)}${o.paid.map(p => row(esc(p.how), rand(p.amount))).join('')}${o.change ? row('Change', rand(o.change)) : ''}`;
    window.print();
  }
  function retry() { clearTimeout(timer); if (!denied) timer = setTimeout(connect, 3000); }
  function connect() {
    clearTimeout(timer);
    if (!peer || peer.destroyed) {
      net('Connecting…'); peer = makePeer(); peer.on('open', () => iceReady.then(connect));
      peer.on('error', e => { net(e.type === 'peer-unavailable' ? 'Pharmacist screen is closed. Retrying…' : 'Connection problem. Retrying…'); retry(); });
      return;
    }
    if (peer.disconnected) { peer.reconnect(); return retry(); }
    if (!peer.open || conn?.open) return;
    const k = conn = peer.connect('rxdemo-' + code, { reliable: true });
    timer = setTimeout(() => { if (!k.open) { net('Network blocked. Retrying…'); k.close(); connect(); } }, 12000);
    k.on('open', () => { clearTimeout(timer); net('Connected', true); k.send({ t: 'staff', role, key }); });
    k.on('data', m => {
      if (conn !== k) return;
      if (m.t === 'orders') { setShop(m.shop); const same = JSON.stringify(m.orders) === JSON.stringify(orders); orders = m.orders; if (!same) { errs = {}; draw(); } }
      if (m.t === 'err') { errs[m.id] = m.msg; draw(); }
      if (m.t === 'denied') { denied = true; net('Not allowed'); draw(); peer.destroy(); }
    });
    k.on('close', () => { if (conn === k && !denied) { net('Reconnecting…'); retry(); } });
  }
  draw(); connect();
}

/* ---------- start ---------- */
addEventListener('hashchange', () => location.reload());
const [, who, code, key, named] = location.hash.match(/^#([ptd])=([a-z0-9]{8})(?:-([a-z0-9]{8}))?(?:&n=(.*))?$/) || [];
if (named) try { setShop(decodeURIComponent(named)); } catch { /* damaged link: keep the default name */ }
if (who === 'p') patient(code); else if (who) staff(who === 't' ? 'till' : 'driver', code, key); else pharmacist();
