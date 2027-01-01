'use strict';
const $ = s => document.querySelector(s);
let chats = [], projects = [], accounts = [], current = { type: 'home' }, db;

/* ---------- storage ---------- */
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDB() {
  const r = indexedDB.open('chat-shelf', 2);
  r.onupgradeneeded = () => {
    for (const name of ['chats', 'projects', 'accounts'])
      if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath: 'id' });
  };
  return req(r);
}
const all = name => req(db.transaction(name).objectStore(name).getAll());
function save(name, items) {
  return new Promise((ok, no) => {
    const t = db.transaction(name, 'readwrite');
    items.forEach(i => t.objectStore(name).put(i));
    t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
  });
}

/* ---------- import ---------- */
function toMessage(m) {
  const parts = [];
  for (const c of m.content || []) {
    if (c.type === 'text' && c.text) parts.push({ kind: 'text', text: c.text });
    else if (c.type === 'thinking' && c.thinking) parts.push({ kind: 'extra', label: 'Thinking', text: c.thinking });
    else if (c.type === 'tool_use') {
      const i = c.input || {};
      const body = i.content || i.file_text || i.code || i.command || '';
      if (body) parts.push({ kind: 'extra', label: i.title || i.path || c.name || 'Tool', text: '~~~~~~\n' + body + '\n~~~~~~' });
    }
  }
  if (!parts.some(p => p.kind === 'text') && m.text) parts.unshift({ kind: 'text', text: m.text });
  for (const a of m.attachments || [])
    parts.push({ kind: 'extra', label: 'Attachment: ' + (a.file_name || 'pasted text'), text: '~~~~~~\n' + (a.extracted_content || '') + '\n~~~~~~' });
  for (const f of m.files || []) if (f.file_name) parts.push({ kind: 'file', text: f.file_name });
  return { who: m.sender === 'human' ? 'human' : 'assistant', at: m.created_at || '', parts };
}
// Claude's export does not say which project a chat is in. A chat that used the memory of a
// project has "/projects/<id>/" in that tool call. Saving to it counts first, then reading.
function guessProject(c) {
  const saved = new Set(), read = new Set();
  for (const m of c.chat_messages) for (const part of m.content || []) {
    if (part.type !== 'tool_use' || !/memory_/.test(part.name || '')) continue;
    for (const path of [].concat((part.input || {}).path || [])) {
      const hit = /^\/projects\/([0-9a-f-]{36})\//i.exec(path);
      if (hit) (/write|append|replace|delete/.test(part.name) ? saved : read).add(hit[1]);
    }
  }
  const found = saved.size ? saved : read;
  return found.size === 1 ? [...found][0] : null;
}
const toChat = c => ({
  id: c.uuid, name: c.name || 'Untitled chat', at: c.updated_at || c.created_at || '',
  project: c.project_uuid || (c.project && c.project.uuid) || guessProject(c),
  messages: c.chat_messages.map(toMessage)
});
const toProject = p => ({
  id: p.uuid, name: p.name || 'Untitled project', description: p.description || '',
  instructions: p.prompt_template || '',
  docs: (p.docs || []).map(d => ({ name: d.filename || 'Document', text: d.content || '' }))
});
function classify(data, found) {
  for (const item of Array.isArray(data) ? data : [data]) {
    if (!item || !item.uuid) continue;
    if (Array.isArray(item.chat_messages)) found.chats.push(item);
    else if ('prompt_template' in item || Array.isArray(item.docs)) found.projects.push(item);
    else if ('email_address' in item) found.users.push(item);
  }
}
// Notes what a file holds (names only, never chat text) and any download links in it.
function describe(data, name, result) {
  const first = Array.isArray(data) ? data[0] : data;
  const keys = first && typeof first === 'object' ? Object.keys(first).slice(0, 12).join(', ') : typeof first;
  result.seen.push(`${name}: ${keys || 'empty'}`);
  if (!/manifest[^/]*\.json$/i.test(name)) return;
  const walk = v => {
    if (typeof v === 'string') { if (/^https:\/\//i.test(v)) result.links.add(v); }
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
}
function explain(found) {
  toast('No chats found. See the help on screen.');
  const col = panel('Import help');
  if (found.links.size) {
    col.append(el('p', { textContent: 'This file is only a list of download links, not your chats. Sign in to the same Claude account in your browser, then open each link and let it finish downloading. Import the downloaded ZIP files here. A link may work only once and expires 24 hours after it was made.' }),
      ...[...found.links].map((url, i) => el('p', {}, el('a', { href: url, target: '_blank', rel: 'noreferrer', textContent: 'Download file ' + (i + 1) }))));
  } else {
    col.append(el('p', { textContent: 'Choose the ZIP file from Claude, without unzipping it. If you did that, send a screenshot of this list. It shows field names only, not your chat text.' }),
      el('pre', { textContent: found.seen.slice(0, 30).join('\n') || 'No JSON files could be read.' }));
  }
}
// One export file belongs to one account, so each file is read separately.
async function readFile(f, result) {
  const found = { chats: [], projects: [], users: [] };
  const parse = (text, name) => {
    try {
      const data = JSON.parse(text);
      classify(data, found);
      describe(data, name, result);
    } catch (e) { console.warn(e); result.skipped++; }
  };
  if (/\.zip$/i.test(f.name)) {
    const zip = await JSZip.loadAsync(await f.arrayBuffer());
    for (const entry of Object.values(zip.files))
      if (!entry.dir && /\.json$/i.test(entry.name)) parse(await entry.async('string'), entry.name);
  } else parse(await f.text(), f.name);

  for (const u of found.users)
    result.accounts.set(u.uuid, { id: u.uuid, name: u.email_address || u.full_name || '' });
  const owner = found.users.length === 1 ? found.users[0].uuid : null;
  const own = c => (c.account && c.account.uuid) || owner || 'unknown';
  const fromChats = found.chats.length ? own(found.chats[0]) : null;
  for (const c of found.chats) result.chats.push({ ...toChat(c), account: own(c) });
  for (const p of found.projects)
    result.projects.push({ ...toProject(p), account: owner || fromChats || (p.creator && p.creator.uuid) || 'unknown' });
}
// Saves new data but keeps what the user changed on this device (stars, moves, account names).
async function merge(data) {
  const oldChats = new Map(chats.map(c => [c.id, c]));
  for (const c of data.chats) {
    const o = oldChats.get(c.id);
    if (!o) continue;
    if (o.star !== undefined) c.star = o.star;
    if (o.moved) { c.project = o.project; c.moved = true; }
  }
  const known = new Map(accounts.map(a => [a.id, a]));
  const incoming = new Map(data.accounts.map(a => [a.id, a]));
  for (const item of [...data.chats, ...data.projects])
    if (!incoming.has(item.account || 'unknown')) incoming.set(item.account || 'unknown', { id: item.account || 'unknown', name: '' });
  let number = known.size;
  const changed = [];
  for (const a of incoming.values()) {
    const o = known.get(a.id);
    if (o && (o.renamed || !a.name)) continue;
    const name = a.name || (a.id === 'unknown' ? 'Unknown account' : 'Account ' + ++number);
    changed.push({ ...a, name });
  }
  await save('accounts', changed);
  await save('chats', data.chats);
  await save('projects', data.projects);
  await load();
}
async function importFiles(files) {
  toast('Importing…', true);
  try {
    const found = { chats: [], projects: [], accounts: new Map(), skipped: 0, seen: [], links: new Set() };
    for (const f of files) await readFile(f, found);
    if (!found.chats.length && !found.projects.length) {
      if (!found.accounts.size) return explain(found);
      await merge({ ...found, accounts: [...found.accounts.values()] });
      selectAccount(account);
      return toast('Account name updated.');
    }
    await merge({ ...found, accounts: [...found.accounts.values()] });
    const ids = new Set([...found.chats, ...found.projects].map(x => x.account));
    selectAccount(ids.size === 1 ? [...ids][0] : '');
    toast(`Imported ${found.chats.length} chats and ${found.projects.length} projects from ${ids.size === 1 ? accountName([...ids][0]) : ids.size + ' accounts'}.` + (found.skipped ? ` ${found.skipped} files could not be read.` : ''));
  } catch (e) { console.error(e); toast('Import failed: ' + e.message); }
}
async function load() {
  chats = (await all('chats')).sort((a, b) => b.at.localeCompare(a.at));
  projects = (await all('projects')).sort((a, b) => a.name.localeCompare(b.name));
  accounts = (await all('accounts')).sort((a, b) => a.name.localeCompare(b.name));
  // Data saved by the first version has no account.
  for (const x of [...chats, ...projects]) x.account = x.account || 'unknown';
  if (!accounts.some(a => a.id === 'unknown') && [...chats, ...projects].some(x => x.account === 'unknown'))
    accounts.push({ id: 'unknown', name: 'Unknown account' });
}

/* ---------- ui ---------- */
let account = ''; // '' means all accounts
const accountName = id => (accounts.find(a => a.id === id) || {}).name || 'Unknown account';
const visible = list => account ? list.filter(x => x.account === account) : list;
const tag = x => !account && accounts.length > 1 ? accountName(x.account) : '';
function accountBar() {
  if (account && !accounts.some(a => a.id === account)) account = '';
  const pick = $('#account');
  pick.replaceChildren(el('option', { value: '', textContent: 'All accounts' }),
    ...accounts.map(a => el('option', { value: a.id, textContent: a.name })));
  pick.value = account;
  $('#accountBar').hidden = !accounts.length;
  $('#rename').hidden = !account;
}
function selectAccount(id) {
  account = id; setting('account', id);
  show({ type: 'home' });
}
function renameAccount() {
  const a = accounts.find(x => x.id === account);
  if (!a) return;
  const box = el('input', { value: a.name, required: true });
  const form = el('form', { className: 'col' }, el('h2', { textContent: 'Rename account' }), box, ' ', el('button', { className: 'primary', textContent: 'Save' }));
  form.onsubmit = async e => {
    e.preventDefault();
    if (!box.value.trim()) return;
    await save('accounts', [{ ...a, name: box.value.trim(), renamed: true }]);
    await load(); show({ type: 'home' });
  };
  stopSync();
  document.body.classList.remove('open');
  $('#title').textContent = 'Rename account'; $('#tools').textContent = '';
  $('#view').replaceChildren(form); box.focus();
}
function el(tag, props, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
}
let timer;
function toast(text, stay) {
  const t = $('#toast'); t.textContent = text; t.className = 'show';
  clearTimeout(timer); if (!stay) timer = setTimeout(() => t.className = '', 4000);
}
const day = at => at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
function copy(text) {
  const fallback = () => {
    const a = el('textarea', { value: text }); document.body.append(a); a.select();
    const ok = document.execCommand('copy'); a.remove(); toast(ok ? 'Copied' : 'Could not copy');
  };
  navigator.clipboard ? navigator.clipboard.writeText(text).then(() => toast('Copied'), fallback) : fallback();
}
function markdown(text) {
  const box = el('div', { dir: 'auto' });
  box.innerHTML = DOMPurify.sanitize(marked.parse(text, { breaks: true }), { FORBID_TAGS: ['style', 'form', 'input', 'img'] });
  box.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noreferrer'; });
  box.querySelectorAll('pre').forEach(p => {
    const code = p.textContent;
    p.append(el('button', { className: 'copy', textContent: 'Copy', onclick: () => copy(code) }));
  });
  return box;
}
function lazy(label, text) {
  const d = el('details', {}, el('summary', { textContent: label }));
  d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) d.append(markdown(text)); });
  return d;
}
const row = (label, on, click, sub) => el('button', { className: 'row' + (on ? ' on' : ''), onclick: click, title: label }, label, sub ? el('small', { textContent: sub }) : null);

function match(chat, q) {
  if (chat.name.toLowerCase().includes(q)) return { index: -1, text: day(chat.at) };
  for (let i = 0; i < chat.messages.length; i++)
    for (const p of chat.messages[i].parts) {
      const at = p.text.toLowerCase().indexOf(q);
      if (at >= 0) return { index: i, text: p.text.slice(Math.max(0, at - 20), at + 60).replace(/\s+/g, ' ') };
    }
  return null;
}
function sidebar() {
  const nav = $('#nav'); nav.textContent = '';
  accountBar();
  const q = $('#search').value.trim().toLowerCase();
  const chatRow = (c, sub, index) => row(c.name, current.id === c.id, () => show({ type: 'chat', id: c.id, index }), [tag(c), sub].filter(Boolean).join(' · '));
  if (q) {
    const hits = visible(chats).map(c => [c, match(c, q)]).filter(x => x[1]);
    nav.append(el('h3', { textContent: hits.length + ' results' }), ...hits.map(([c, m]) => chatRow(c, m.text, m.index)));
    return;
  }
  nav.append(el('h3', { textContent: 'Projects' }),
    ...visible(projects).map(p => row('▤ ' + p.name, current.id === p.id, () => show({ type: 'project', id: p.id }), tag(p))),
    row('+ New project', false, newProject));
  const stars = visible(chats).filter(c => c.star);
  if (stars.length) nav.append(el('h3', { textContent: 'Starred' }), ...stars.map(c => chatRow(c)));
  let last;
  for (const c of visible(chats).filter(c => !c.star)) {
    const group = c.at ? new Date(c.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Older';
    if (group !== last) nav.append(el('h3', { textContent: last = group }));
    nav.append(chatRow(c));
  }
}
async function newProject() {
  stopSync();
  const owner = account || (accounts.length === 1 ? accounts[0].id : '');
  if (!owner && accounts.length) return toast('Choose an account first, then create the project.');
  const box = el('input', { placeholder: 'Project name', required: true });
  const form = el('form', { className: 'col' }, el('h2', { textContent: 'New project' }), box, ' ', el('button', { className: 'primary', textContent: 'Create' }));
  form.onsubmit = async e => {
    e.preventDefault();
    if (!box.value.trim()) return;
    const p = { id: 'local-' + Date.now(), account: owner || 'unknown', name: box.value.trim(), description: '', instructions: '', docs: [] };
    await save('projects', [p]); await load(); show({ type: 'project', id: p.id });
  };
  document.body.classList.remove('open');
  $('#title').textContent = 'New project'; $('#tools').textContent = '';
  $('#view').replaceChildren(form); box.focus();
}
function render() {
  const view = $('#view'), tools = $('#tools'), col = el('div', { className: 'col' });
  tools.textContent = ''; view.replaceChildren(col);
  const chat = current.type === 'chat' && chats.find(c => c.id === current.id);
  const project = current.type === 'project' && projects.find(p => p.id === current.id);
  $('#title').textContent = (chat || project || {}).name || 'Chat Shelf';
  if (chat) {
    const pick = el('select', { title: 'Project' }, el('option', { value: '', textContent: 'No project' }),
      ...projects.filter(p => p.account === chat.account).map(p => el('option', { value: p.id, textContent: p.name })));
    pick.value = chat.project || '';
    pick.onchange = async () => { chat.project = pick.value || null; chat.moved = true; await save('chats', [chat]); toast('Moved'); };
    tools.append(pick, el('button', { textContent: chat.star ? '★' : '☆', title: 'Star', onclick: async () => { chat.star = !chat.star; await save('chats', [chat]); sidebar(); render(); } }));
    if (accounts.length > 1) col.append(el('p', { className: 'meta', textContent: 'Account: ' + accountName(chat.account) }));
    let target;
    chat.messages.forEach((m, i) => {
      const box = el('div', { className: 'msg ' + m.who });
      let plain = '';
      for (const p of m.parts) {
        if (p.kind === 'text') { plain += p.text + '\n'; box.append(markdown(p.text)); }
        else if (p.kind === 'extra') box.append(lazy(p.label, p.text));
        else box.append(el('div', { className: 'meta', textContent: 'File (not in export): ' + p.text }));
      }
      box.append(el('div', { className: 'meta' }, (m.who === 'human' ? 'You' : 'Claude') + ' · ' + day(m.at),
        el('button', { textContent: 'Copy', onclick: () => copy(plain.trim()) })));
      col.append(box);
      if (i === current.index) target = box;
    });
    target ? target.scrollIntoView() : view.scrollTop = 0;
  } else if (project) {
    if (accounts.length > 1) col.append(el('p', { className: 'meta', textContent: 'Account: ' + accountName(project.account) }));
    if (project.description) col.append(el('p', { textContent: project.description, dir: 'auto' }));
    if (project.instructions) col.append(lazy('Project instructions', project.instructions));
    project.docs.forEach(d => col.append(lazy('File: ' + d.name, d.text)));
    const mine = chats.filter(c => c.project === project.id);
    col.append(el('h2', { textContent: `Chats (${mine.length})` }),
      el('button', { className: 'primary', textContent: 'Add chats to this project', onclick: () => addChats(project) }));
    if (!mine.length) col.append(el('p', { textContent: 'No chats here yet. Press “Add chats to this project”.' }));
    mine.forEach(c => col.append(card(c)));
    view.scrollTop = 0;
  } else if (visible(chats).length) {
    col.append(el('h2', { textContent: 'Recent chats' }), ...visible(chats).slice(0, 30).map(card));
  } else {
    col.append(el('div', { className: 'empty' }, el('h2', { textContent: 'Read your chats offline' }),
      el('p', { textContent: 'Press “Import export file” and choose the ZIP you downloaded from Claude.' })));
  }
}
function addChats(project) {
  const others = chats.filter(c => c.account === project.account && c.project !== project.id)
    .sort((a, b) => !!a.project - !!b.project);
  const picked = new Set();
  const list = el('div', {}, ...others.map(c => {
    const box = el('input', { type: 'checkbox', onchange: () => box.checked ? picked.add(c) : picked.delete(c) });
    const inside = projects.find(p => p.id === c.project);
    return el('label', { className: 'pick' }, box, el('span', {}, c.name,
      el('small', { textContent: [day(c.at), inside && 'now in ' + inside.name].filter(Boolean).join(' · ') })));
  }));
  const done = el('button', { className: 'primary', textContent: 'Add selected', onclick: async () => {
    for (const c of picked) { c.project = project.id; c.moved = true; }
    await save('chats', [...picked]);
    sidebar(); render(); toast(`${picked.size} chats added.`);
  } });
  $('#view').replaceChildren(el('div', { className: 'col' }, el('h2', { textContent: 'Add chats to ' + project.name }),
    done, ' ', el('button', { textContent: 'Cancel', onclick: render }), list));
  $('#view').scrollTop = 0;
}
const card = c => el('button', { className: 'card', onclick: () => show({ type: 'chat', id: c.id }) },
  c.name, el('small', { textContent: [tag(c), day(c.at), `${c.messages.length} messages`].filter(Boolean).join(' · ') }));

function show(next, fromHistory) {
  stopSync();
  current = next;
  if (!fromHistory) history.pushState(next, '');
  document.body.classList.remove('open');
  sidebar(); render();
}
function setting(key, value) {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { return null; }
}
let size = 16;
function applySize(n) { size = Math.min(24, Math.max(13, n)); document.documentElement.style.setProperty('--fs', size + 'px'); setting('size', size); }

async function start() {
  if (setting('dark') === '1') document.documentElement.classList.add('dark');
  applySize(+setting('size') || 16);
  $('#importBtn').onclick = () => $('#file').click();
  $('#file').onchange = async e => { const files = [...e.target.files]; if (files.length) await importFiles(files); e.target.value = ''; };
  $('#search').oninput = sidebar;
  account = setting('account') || '';
  $('#account').onchange = e => selectAccount(e.target.value);
  $('#rename').onclick = renameAccount;
  $('#menu').onclick = () => document.body.classList.add('open');
  $('#shade').onclick = () => document.body.classList.remove('open');
  $('#theme').onclick = () => setting('dark', document.documentElement.classList.toggle('dark') ? '1' : '0');
  $('#bigger').onclick = () => applySize(size + 1);
  $('#smaller').onclick = () => applySize(size - 1);
  setupSync();
  window.onpopstate = e => show(e.state || { type: 'home' }, true);
  try { db = await openDB(); await load(); } catch (e) { console.error(e); toast('Could not open storage: ' + e.message, true); return; }
  history.replaceState(current, '');
  sidebar(); render();
}
start();
