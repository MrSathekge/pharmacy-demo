'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const rand = n => 'R' + Number(n).toFixed(2);
const app = $('#app');
$('#brand').textContent = PHARMACY.name;
const net = (t, ok) => { $('#net').textContent = t; $('#net').className = ok ? 'ok' : ''; };
const text = (v, n = 300) => String(v ?? '').trim().slice(0, n);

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

/* ---------- shared ---------- */
const LABEL = { waiting: 'Waiting', in_call: 'In consult', ordered: 'Awaiting payment', claim: 'Medical aid check', paid: 'Paid, ready to pack', packed: 'Packed', out: 'On its way', done: 'Complete', advice: 'Advice given', referred: 'Referred' };
const lines = o => `<ul class="lines">${o.items.map(i => `<li><span>${i.qty} × ${esc(i.name)}<small>${esc(i.directions)}</small></span><b>${rand(i.qty * i.price)}</b></li>`).join('')}</ul>`;
const totals = (o, fulfil) => { const d = fulfil === 'delivery' ? PHARMACY.deliveryFee : 0; return `<p class="sum"><span>${d ? 'Delivery' : 'Collect in store'}</span><span>${rand(d)}</span></p><p class="sum total"><span>Total</span><span>${rand(o.subtotal + d)}</span></p>`; };

/* ---------- pharmacist ---------- */
function pharmacist() {
  document.body.className = 'desk';
  const KEY = 'pharmacy-demo';
  let S; try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S?.code || !S.cases) S = { code: [...crypto.getRandomValues(new Uint8Array(8))].map(n => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join(''), next: 1, cases: {} };
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  save();
  const conns = {}; let current = null, callCase = null, peer;
  const link = location.href.split('#')[0] + '#p=' + S.code;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  app.innerHTML = `<aside><h1>Patients</h1><div id="queue"></div>
    <details id="invite" open><summary>Patient link</summary><div id="qr"></div><input id="link" readonly aria-label="Patient link" value="${esc(link)}"><button id="copy">Copy link</button>
    ${local ? '<p class="hint">This link only works on this computer. Put the demo online to use a phone.</p>' : ''}</details>
    <label class="tick permit"><input type="checkbox" id="permit"> <span>I hold a PCDT permit<small>Demo switch. Unlocks listed Schedule 3 to 5 medicines.</small></span></label>
    <button id="reset" class="quiet">Clear demo</button></aside><div id="work"><div id="info"></div><div id="act"></div></div>`;
  $('#work').insertBefore(stage, $('#act'));
  if (!local) { const q = qrcode(0, 'M'); q.addData(link); q.make(); $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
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
    if (k?.open) k.send({ t: 'view', v: { num: c.num, status: c.status, message: c.message, order: c.order, ahead: Object.values(S.cases).filter(x => x.status === 'waiting' && x.num < c.num).length } });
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
      c.order = { items, subtotal: items.reduce((n, i) => n + i.qty * i.price, 0) };
      finish('ordered');
    };
    const needMsg = status => () => c.status !== 'in_call' ? fail('Speak to the patient on video first.') : d.message.trim() ? finish(status) : fail('Write a message to the patient first.');
    $('#adv').onclick = needMsg('advice'); $('#ref').onclick = needMsg('referred');
  }
  function order(c, act) {
    const o = c.order, p = o?.pay;
    let h = c.message ? `<h3>Message sent</h3><p>${esc(c.message)}</p>` : '';
    if (o) {
      h += `<h3>Order</h3>${lines(o)}${p ? totals(o, o.fulfil) : `<p class="sum total"><span>Medicine</span><span>${rand(o.subtotal)}</span></p>`}`;
      h += o.items.filter(i => i.reason).map(i => `<p class="hint">Supplied under permit: ${esc(i.name)}, Schedule ${i.s}, for ${esc(i.reason.toLowerCase())}.</p>`).join('');
      if (p) h += `<p>${p.method === 'aid' ? `Medical aid: ${esc(p.scheme)}, member ${esc(p.member)}` : 'Paid by card (demo)'}. ${o.fulfil === 'delivery' ? 'Deliver to ' + esc(c.intake.address) : 'Patient will collect'}.</p>`;
      const locked = ['ordered', 'claim'].includes(c.status);
      h += `<div class="lock ${locked ? '' : 'open'}">${locked ? 'Locked until paid' : 'Payment cleared'}</div><p id="err" role="alert"></p><div class="actions">`;
      if (c.status === 'claim') h += '<button class="primary" data-go="paid">Approve claim (demo)</button><button data-go="ordered">Decline, ask for card</button>';
      if (c.status === 'paid') h += '<button class="primary" data-go="packed">Mark as packed</button>';
      if (c.status === 'packed' && o.fulfil === 'delivery') h += '<button class="primary" data-go="out">Hand to driver</button>';
      if (c.status === 'out' || (c.status === 'packed' && o.fulfil === 'collect')) h += '<label>Patient PIN<input id="pin" inputmode="numeric" maxlength="4" autocomplete="off"></label><button class="primary" id="hand">Confirm handover</button>';
      h += '</div>';
    }
    if (c.draft?.notes) h += `<h3>Private notes</h3><p>${esc(c.draft.notes)}</p>`;
    act.innerHTML = h;
    $$('[data-go]', act).forEach(b => b.onclick = () => {
      if (b.dataset.go === 'ordered') { delete o.pay; delete o.fulfil; o.declined = true; }
      if (b.dataset.go === 'paid') clear(c);
      set(c, b.dataset.go);
    });
    if ($('#hand')) $('#hand').onclick = () => $('#pin').value === o.pin ? set(c, 'done') : ($('#err').textContent = 'That PIN does not match.');
  }
  const clear = c => { c.order.pin = String(1000 + crypto.getRandomValues(new Uint16Array(1))[0] % 9000); };

  function cleanIntake(x) {
    const k = {};
    for (const f of ['name', 'age', 'phone', 'address', 'issue', 'duration', 'allergies', 'meds']) if (!(k[f] = text(x?.[f]))) return null;
    k.conditions = Array.isArray(x.conditions) ? x.conditions.filter(v => Object.hasOwn(CONDITIONS, v)) : [];
    return k;
  }
  function receive(k, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join' || m.t === 'resume') {
      const id = text(m.id, 60); if (!/^[0-9a-f-]{36}$/.test(id)) return;
      let c = S.cases[id];
      if (!c && m.t === 'join') { const intake = cleanIntake(m.intake); if (intake) c = S.cases[id] = { id, num: S.next++, status: 'waiting', intake }; }
      if (!c) { k.send({ t: 'gone' }); return; }
      const old = conns[id]; conns[id] = k; k.caseId = id; if (old && old !== k) old.close();
      push(c); queue(); if (!current) { current = id; queue(); show(); }
    }
    const c = S.cases[k.caseId];
    if (m.t === 'pay' && c?.status === 'ordered') {
      const aid = m.method === 'aid', scheme = text(m.scheme, 60), member = text(m.member, 30);
      if (aid && (!scheme || !member)) return;
      c.order.fulfil = m.fulfil === 'collect' ? 'collect' : 'delivery'; delete c.order.declined;
      c.order.pay = aid ? { method: 'aid', scheme, member } : { method: 'card' };
      if (!aid) clear(c);
      set(c, aid ? 'claim' : 'paid');
    }
  }
  onCallEnd = () => { callCase = null; if (S.cases[current]) show(); };
  function start() {
    net('Connecting…'); peer = new Peer('rxdemo-' + S.code);
    const me = peer;
    peer.on('open', () => net('Online', true));
    peer.on('connection', k => { k.on('data', m => receive(k, m)); k.on('close', () => { if (conns[k.caseId] === k) { delete conns[k.caseId]; if (callCase === k.caseId) endCall(); queue(); } }); });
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
  let view = null, peer, conn, timer, joined = false;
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
    if (!v) { body.innerHTML = '<div class="wait"><h1>Connecting to the pharmacy…</h1><p>Keep this page open.</p></div>'; return; }
    const o = v.order, msg = v.message ? `<blockquote><b>From your pharmacist</b><p>${esc(v.message)}</p></blockquote>` : '';
    if (v.status === 'waiting') body.innerHTML = `<div class="wait"><p>You are number</p><strong class="big">${v.ahead + 1}</strong><h1>in the queue</h1><p>The video opens here when the pharmacist is ready. Keep this page open.</p>${mediaNote ? `<p class="warn">${esc(mediaNote)}</p>` : ''}</div>`;
    else if (v.status === 'in_call') body.innerHTML = '<div class="wait"><h1>You are with the pharmacist</h1><p>Anything they recommend will appear here.</p></div>';
    else if (v.status === 'advice') body.innerHTML = `<h1>No medicine needed</h1>${msg}`;
    else if (v.status === 'referred') body.innerHTML = `<h1>Please see a doctor</h1>${msg}`;
    else if (v.status === 'ordered') pay(o, msg);
    else {
      const steps = o.fulfil === 'delivery' ? ['paid', 'packed', 'out', 'done'] : ['paid', 'packed', 'done'];
      const names = { paid: 'Payment cleared', packed: o.fulfil === 'delivery' ? 'Packed' : 'Ready to collect', out: 'On its way', done: o.fulfil === 'delivery' ? 'Delivered' : 'Collected' };
      const at = steps.indexOf(v.status);
      body.innerHTML = `<h1>${v.status === 'claim' ? 'Checking with your medical aid' : names[v.status]}</h1>
        <ol class="track">${steps.map((s, i) => `<li class="${i <= at ? 'did' : ''}">${names[s]}</li>`).join('')}</ol>
        ${o.pin && v.status !== 'done' ? `<div class="pin"><p>Give this PIN when you get your medicine</p><strong>${esc(o.pin)}</strong></div>` : ''}${msg}${lines(o)}${totals(o, o.fulfil)}`;
    }
  }
  function pay(o, msg) {
    body.innerHTML = `<h1>Your medicine</h1>${o.declined ? '<p class="warn">Your medical aid did not approve this. Please pay by card.</p>' : ''}${msg}${lines(o)}<form>
      <fieldset class="pick"><legend>How do you want it?</legend><label><input type="radio" name="fulfil" value="delivery" checked> Deliver to me</label><label><input type="radio" name="fulfil" value="collect"> I will collect</label></fieldset>
      <fieldset class="pick"><legend>How are you paying?</legend><label><input type="radio" name="method" value="card" checked> Card</label><label><input type="radio" name="method" value="aid"> Medical aid</label></fieldset>
      <div id="aid" hidden><label>Scheme<input name="scheme" maxlength="60"></label><label>Member number<input name="member" maxlength="30" placeholder="Use a made-up number"></label></div>
      <div id="tot"></div><button class="primary"></button></form>`;
    const f = $('form', body), el = f.elements;
    const upd = () => { const aid = el.method.value === 'aid'; $('#aid').hidden = !aid; el.scheme.required = el.member.required = aid; $('#tot').innerHTML = totals(o, el.fulfil.value); $('button', f).textContent = aid ? 'Send to medical aid (demo)' : 'Pay now (demo)'; };
    f.onchange = upd; upd();
    f.onsubmit = e => {
      e.preventDefault();
      if (!conn?.open) { $('button', f).textContent = 'Reconnecting, try again in a moment'; return; }
      $('button', f).disabled = true;
      conn.send({ t: 'pay', method: el.method.value, fulfil: el.fulfil.value, scheme: el.scheme.value, member: el.member.value });
    };
  }
  function retry() { clearTimeout(timer); timer = setTimeout(connect, 3000); }
  function connect() {
    clearTimeout(timer);
    if (!me) return;
    if (!peer || peer.destroyed) {
      net('Connecting…'); peer = new Peer();
      peer.on('open', connect);
      peer.on('call', async c => { await getMedia(); c.answer(media); attach(c); });
      peer.on('error', e => { net(e.type === 'peer-unavailable' ? 'Pharmacy is offline. Retrying…' : 'Connection problem. Retrying…'); retry(); });
      return;
    }
    if (peer.disconnected) { peer.reconnect(); return retry(); }
    if (!peer.open || conn?.open) return;
    const k = conn = peer.connect('rxdemo-' + code, { reliable: true });
    timer = setTimeout(() => { if (!k.open) { k.close(); connect(); } }, 12000);
    k.on('open', () => { clearTimeout(timer); net('Connected', true); k.send(joined ? { t: 'resume', id: me.id } : { t: 'join', id: me.id, intake: me.intake }); });
    k.on('data', m => {
      if (conn !== k) return;
      if (m.t === 'view') { joined = true; const same = JSON.stringify(m.v) === JSON.stringify(view); view = m.v; if (!same) draw(); }
      if (m.t === 'gone') { sessionStorage.removeItem(KEY); me = view = null; joined = false; form(); }
    });
    k.on('close', () => { if (conn === k) { net('Reconnecting…'); retry(); } });
  }
  if (me) { draw(); connect(); } else form();
}

/* ---------- start ---------- */
addEventListener('hashchange', () => location.reload());
const code = location.hash.match(/^#p=([a-z0-9]{8})$/)?.[1];
if (code) patient(code); else pharmacist();
