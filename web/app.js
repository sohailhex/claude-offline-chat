'use strict';
const $ = s => document.querySelector(s);
let chats = [], projects = [], current = { type: 'home' }, db;

/* ---------- storage ---------- */
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDB() {
  const r = indexedDB.open('chat-shelf', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('chats', { keyPath: 'id' }); r.result.createObjectStore('projects', { keyPath: 'id' }); };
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
const toChat = c => ({
  id: c.uuid, name: c.name || 'Untitled chat', at: c.updated_at || c.created_at || '',
  project: c.project_uuid || (c.project && c.project.uuid) || null,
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
    if (Array.isArray(item.chat_messages)) found.chats.push(toChat(item));
    else if ('prompt_template' in item || Array.isArray(item.docs)) found.projects.push(toProject(item));
  }
}
async function readFiles(files) {
  const found = { chats: [], projects: [], skipped: 0 };
  const parse = text => { try { classify(JSON.parse(text), found); } catch (e) { console.warn(e); found.skipped++; } };
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(await f.arrayBuffer());
      for (const entry of Object.values(zip.files))
        if (!entry.dir && /\.json$/i.test(entry.name)) parse(await entry.async('string'));
    } else parse(await f.text());
  }
  return found;
}
async function importFiles(files) {
  toast('Importing…', true);
  try {
    const found = await readFiles(files);
    if (!found.chats.length && !found.projects.length) return toast('No chats or projects found in this file.');
    const old = new Map(chats.map(c => [c.id, c]));
    for (const c of found.chats) {
      const o = old.get(c.id);
      if (o) { c.star = o.star; if (o.moved) { c.project = o.project; c.moved = true; } }
    }
    await save('chats', found.chats);
    await save('projects', found.projects);
    await load();
    show({ type: 'home' });
    toast(`Imported ${found.chats.length} chats and ${found.projects.length} projects.` + (found.skipped ? ` ${found.skipped} files could not be read.` : ''));
  } catch (e) { console.error(e); toast('Import failed: ' + e.message); }
}
async function load() {
  chats = (await all('chats')).sort((a, b) => b.at.localeCompare(a.at));
  projects = (await all('projects')).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- ui ---------- */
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
  const q = $('#search').value.trim().toLowerCase();
  const chatRow = (c, sub, index) => row(c.name, current.id === c.id, () => show({ type: 'chat', id: c.id, index }), sub);
  if (q) {
    const hits = chats.map(c => [c, match(c, q)]).filter(x => x[1]);
    nav.append(el('h3', { textContent: hits.length + ' results' }), ...hits.map(([c, m]) => chatRow(c, m.text, m.index)));
    return;
  }
  nav.append(el('h3', { textContent: 'Projects' }),
    ...projects.map(p => row('▤ ' + p.name, current.id === p.id, () => show({ type: 'project', id: p.id }))),
    row('+ New project', false, newProject));
  const stars = chats.filter(c => c.star);
  if (stars.length) nav.append(el('h3', { textContent: 'Starred' }), ...stars.map(c => chatRow(c)));
  let last;
  for (const c of chats.filter(c => !c.star)) {
    const group = c.at ? new Date(c.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Older';
    if (group !== last) nav.append(el('h3', { textContent: last = group }));
    nav.append(chatRow(c));
  }
}
async function newProject() {
  stopSync();
  const box = el('input', { placeholder: 'Project name', required: true });
  const form = el('form', { className: 'col' }, el('h2', { textContent: 'New project' }), box, ' ', el('button', { className: 'primary', textContent: 'Create' }));
  form.onsubmit = async e => {
    e.preventDefault();
    if (!box.value.trim()) return;
    const p = { id: 'local-' + Date.now(), name: box.value.trim(), description: '', instructions: '', docs: [] };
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
      ...projects.map(p => el('option', { value: p.id, textContent: p.name })));
    pick.value = chat.project || '';
    pick.onchange = async () => { chat.project = pick.value || null; chat.moved = true; await save('chats', [chat]); toast('Moved'); };
    tools.append(pick, el('button', { textContent: chat.star ? '★' : '☆', title: 'Star', onclick: async () => { chat.star = !chat.star; await save('chats', [chat]); sidebar(); render(); } }));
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
    if (project.description) col.append(el('p', { textContent: project.description, dir: 'auto' }));
    if (project.instructions) col.append(lazy('Project instructions', project.instructions));
    project.docs.forEach(d => col.append(lazy('File: ' + d.name, d.text)));
    const mine = chats.filter(c => c.project === project.id);
    col.append(el('h2', { textContent: `Chats (${mine.length})` }));
    if (!mine.length) col.append(el('p', { textContent: 'No chats here yet. Open a chat and choose this project at the top.' }));
    mine.forEach(c => col.append(card(c)));
    view.scrollTop = 0;
  } else if (chats.length) {
    col.append(el('h2', { textContent: 'Recent chats' }), ...chats.slice(0, 30).map(card));
  } else {
    col.append(el('div', { className: 'empty' }, el('h2', { textContent: 'Read your chats offline' }),
      el('p', { textContent: 'Press “Import export file” and choose the ZIP you downloaded from Claude.' })));
  }
}
const card = c => el('button', { className: 'card', onclick: () => show({ type: 'chat', id: c.id }) },
  c.name, el('small', { textContent: `${day(c.at)} · ${c.messages.length} messages` }));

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
