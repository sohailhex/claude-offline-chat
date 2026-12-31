'use strict';
/* Desktop: shows a QR code. Phone: scans it, downloads once, saves into its own database. */
const isPhone = !!(window.Capacitor && window.Capacitor.isNativePlatform());
let stopSync = () => {};

function panel(title, ...kids) {
  stopSync();
  document.body.classList.remove('open');
  $('#title').textContent = title; $('#tools').textContent = '';
  const col = el('div', { className: 'col center' }, ...kids);
  $('#view').replaceChildren(col);
  return col;
}

function setupSync() {
  const button = $('#syncBtn');
  if (window.desktop) {
    button.textContent = 'Sync to phone'; button.hidden = false; button.onclick = sendToPhone;
    window.desktop.onSync(state => toast(state === 'sent' ? 'Data sent to the phone.' : 'QR code expired. Press Sync to phone again.'));
    window.desktop.onSync(() => { if ($('#title').textContent === 'Sync to phone') show({ type: 'home' }); });
  } else if (isPhone) {
    button.textContent = 'Sync from computer (QR)'; button.hidden = false; button.onclick = scan;
  }
}

async function sendToPhone() {
  if (!chats.length) return toast('Import your export file first.');
  try {
    toast('Preparing…', true);
    const zip = new JSZip();
    zip.file('data.json', JSON.stringify({ chats, projects, accounts }));
    const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const { qr, link } = await window.desktop.startSync(data);
    toast('Ready. The code works once, for 5 minutes.');
    panel('Sync to phone',
      el('p', { textContent: 'Connect the phone and this computer to the same Wi-Fi. On the phone press “Sync from computer” and scan:' }),
      el('img', { src: qr, alt: 'Sync QR code', className: 'qr' }),
      el('p', { textContent: 'If Windows asks about the firewall, allow access on private networks. Do not share this code.' }),
      el('button', { textContent: 'Copy link instead', onclick: () => copy(link) }));
    stopSync = () => { stopSync = () => {}; window.desktop.stopSync(); };
  } catch (e) { console.error(e); toast('Sync failed: ' + e.message); }
}

const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

async function receive(link) {
  if (!link.startsWith('chatshelf://sync?')) return toast('This is not a Chat Shelf sync code.');
  const q = new URLSearchParams(link.slice(link.indexOf('?')));
  toast('Downloading from computer…', true);
  let body;
  for (const host of q.get('h').split(',')) {
    try {
      const url = `http://${host}:${q.get('p')}/${q.get('t')}`;
      const native = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
      if (native) {
        const r = await native.get({ url, responseType: 'text', connectTimeout: 8000, readTimeout: 60000 });
        if (r.status === 200) { body = r.data; break; }
      } else {
        const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (r.ok) { body = await r.text(); break; }
      }
    } catch (e) { console.warn(host, e); }
  }
  if (!body) return toast('Could not reach the computer. Use the same Wi-Fi, allow the firewall, and make a new code.');
  try {
    const raw = bytes(body.trim());
    const key = await crypto.subtle.importKey('raw', bytes(q.get('k').replace(/-/g, '+').replace(/_/g, '/')), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12));
    const data = JSON.parse(await (await JSZip.loadAsync(plain)).file('data.json').async('string'));
    await merge({ ...data, accounts: data.accounts || [] });
    selectAccount('');
    toast(`Synced ${data.chats.length} chats and ${data.projects.length} projects from ${(data.accounts || []).length} account(s). They are now saved on this phone.`);
  } catch (e) { console.error(e); toast('Sync failed: ' + e.message); }
}

async function scan() {
  const video = el('video', { muted: true, playsInline: true, className: 'camera' });
  const box = el('input', { placeholder: 'Or paste the sync link here' });
  const use = () => { const link = box.value.trim(); if (link) { stopSync(); receive(link); } };
  panel('Scan QR code', video, box, el('button', { textContent: 'Use link', onclick: use }));
  let stream, frame, stopped = false;
  stopSync = () => {
    stopSync = () => {};
    stopped = true; cancelAnimationFrame(frame);
    if (stream) stream.getTracks().forEach(t => t.stop());
  };
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (stopped) return s.getTracks().forEach(t => t.stop());
    stream = s; video.srcObject = s; await video.play();
  } catch (e) { console.warn(e); return toast('Camera not available. Allow the camera, or paste the link.'); }
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (stopped) return;
    if (video.videoWidth) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      g.drawImage(video, 0, 0);
      const hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (hit && hit.data.startsWith('chatshelf://')) { stopSync(); return receive(hit.data); }
    }
    frame = requestAnimationFrame(tick);
  };
  tick();
}
