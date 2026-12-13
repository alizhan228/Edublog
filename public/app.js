const CATS = ['Business','TV','Society','Travel','Education','Kids','Grammar','Pronunciation','Communication'];
const LEVELS = {1:'Beginner',2:'Intermediate',3:'Advanced',4:'Native'};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = s => { s = Math.round(s || 0); return String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0'); };
const main = $('#main');
let token = localStorage.getItem('token') || '', user = null;
const filters = { q: '', level: '' };

async function api(url, opts = {}) {
  opts.headers = { ...(opts.headers || {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) };
  if (opts.body && !(opts.body instanceof FormData)) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.body); }
  const r = await fetch(url, opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}

// ---------- shared UI ----------
const badge = l => `<span class="lv ${l<=2?'g':l<=4?'o':l<=6?'r':'k'}"><b>${l}</b>${LEVELS[l]}</span>`;
const card = v => `<a class="card" href="#/watch/${v.id}">
  <div class="thumb">${v.thumb ? `<img src="${v.thumb}" alt="">` : ''}<span class="dur">${fmt(v.duration)}</span></div>
  <div class="cbody"><h3>${esc(v.title)}</h3><p class="sub">${esc(v.category)}${v.topic ? ': ' + esc(v.topic) : ''}</p><p class="tutor">by ${esc(v.tutor)}</p></div>
  <div class="lvl">${badge(v.level)}</div></a>`;

const previewCard = (v, id = 'preview') => `<div class="preview-editor">
  <div class="preview-label">Live preview</div>
  <div class="card preview-card" id="${id}">
    <div class="thumb">${v.thumb ? `<img id="${id}-image" src="${v.thumb}" alt="">` : '<div class="preview-placeholder">Thumbnail</div>'}<span class="dur">${fmt(v.duration)}</span></div>
    <div class="cbody"><h3 id="${id}-title">${esc(v.title || 'Untitled video')}</h3><p class="sub" id="${id}-meta">${esc(v.category || 'Education')}${v.topic ? ': ' + esc(v.topic) : ''}</p><p class="tutor">by ${esc(v.tutor || user?.name || 'Tutor')}</p></div>
    <div class="lvl" id="${id}-level">${badge(v.level || 1)}</div>
  </div></div>`;

function renderChrome(activeCat) {
  $('#cats').innerHTML = `<a href="#/" class="${!activeCat?'on':''}">☰ All videos</a>` +
    CATS.map(c => `<a href="#/cat/${encodeURIComponent(c)}" class="${c===activeCat?'on':''}">${c}</a>`).join('');
  $('#navUpload').hidden = !(user && user.role === 'tutor');
  $('#authBox').innerHTML = user
    ? `<span>Hi, <b>${esc(user.name)}</b> <small>(${user.role})</small></span><button class="btn ghost" id="logout">Log out</button>`
    : `<button class="btn ghost" id="login">Log in</button><button class="btn" id="signup">Sign up</button>`;
  $('#logout')?.addEventListener('click', () => { token = ''; user = null; localStorage.removeItem('token'); renderChrome(); route(); });
  $('#login')?.addEventListener('click', () => authModal('login'));
  $('#signup')?.addEventListener('click', () => authModal('register'));
}

function authModal(mode) {
  const m = $('#modal'); m.hidden = false;
  const reg = mode === 'register';
  m.innerHTML = `<form id="af"><h2>${reg ? 'Create account' : 'Log in'}</h2>
    ${reg ? '<input name="name" placeholder="Your name" required>' : ''}
    <input name="email" type="email" placeholder="Email" required>
    <input name="password" type="password" placeholder="Password (6+ chars)" required>
    ${reg ? '<select name="role"><option value="student">I am a student</option><option value="tutor">I am a tutor (can upload videos)</option></select>' : ''}
    <div class="err" id="aerr"></div>
    <button class="btn">${reg ? 'Sign up' : 'Log in'}</button>
    <button type="button" class="btn ghost" id="cancel">Cancel</button></form>`;
  $('#cancel').onclick = () => m.hidden = true;
  $('#af').onsubmit = async e => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(new FormData(e.target));
      const d = await api('/api/' + (reg ? 'register' : 'login'), { method: 'POST', body });
      token = d.token; user = d.user; localStorage.setItem('token', token);
      m.hidden = true; renderChrome(); route();
    } catch (err) { $('#aerr').textContent = err.message; }
  };
}

// ---------- views ----------
async function renderBrowse(cat) {
  renderChrome(cat);
  const qs = new URLSearchParams({ ...(cat ? { category: cat } : {}), ...(filters.level ? { level: filters.level } : {}), ...(filters.q ? { q: filters.q } : {}) });
  const vids = await api('/api/videos?' + qs);
  const toolbar = `<div class="toolbar"><select id="lvlSel"><option value="">All levels</option>
    ${[1,2,3,4].map(l => `<option value="${l}" ${filters.level==l?'selected':''}>${l} · ${LEVELS[l]}</option>`).join('')}</select></div>`;
  let body;
  if (!vids.length) body = `<div class="empty"><h2>No videos yet</h2><p>${user?.role === 'tutor' ? '<a href="#/upload" class="btn">Upload the first one</a>' : 'Tutors can sign up and upload lessons.'}</p></div>`;
  else if (cat) body = `<section class="row"><div class="row-head"><h2>${esc(cat)}</h2></div><div class="grid">${vids.map(card).join('')}</div></section>`;
  else {
    const row = (title, list, link) => `<section class="row"><div class="row-head"><h2>${esc(title)}</h2>${link ? `<a href="${link}">SHOW MORE</a>` : ''}</div><div class="grid">${list.map(card).join('')}</div></section>`;
    body = row('New', vids.slice(0, 6));
    for (const c of CATS) { const l = vids.filter(v => v.category === c); if (l.length) body += row(c, l.slice(0, 6), '#/cat/' + encodeURIComponent(c)); }
  }
  main.innerHTML = toolbar + body;
  $('#lvlSel').onchange = e => { filters.level = e.target.value; route(); };
}

async function renderWatch(id, openEditor = false) {
  renderChrome();
  const v = await api('/api/videos/' + id);
  const related = (await api('/api/videos?category=' + encodeURIComponent(v.category))).filter(x => x.id !== v.id).slice(0, 6);
  main.innerHTML = `<div class="watch"><div>
    <video src="${v.file}" controls autoplay></video>
    <h1>${esc(v.title)}</h1>
    <div class="meta">${badge(v.level)}<span>${esc(v.category)}${v.topic ? ': ' + esc(v.topic) : ''}</span><span>👁 ${v.views} views</span><span>Tutor: <b>${esc(v.tutor)}</b></span>
      ${user && user.id === v.tutor_id ? '<button class="btn" id="edit">Edit</button><button class="btn dark" id="del">Delete</button>' : ''}</div>
    ${v.description ? `<div class="desc">${esc(v.description)}</div>` : ''}</div>
    <aside class="side"><h3>More in ${esc(v.category)}</h3>${related.map(card).join('') || '<p class="sub">Nothing else yet.</p>'}</aside></div>`;
  $('#edit')?.addEventListener('click', () => editModal(v));
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('Delete this video?')) return;
    await api('/api/videos/' + v.id, { method: 'DELETE' }); location.hash = '#/';
  });
  if (openEditor) editModal(v);
}

function editModal(v) {
  const m = $('#modal'); m.hidden = false;
  m.innerHTML = `<form id="ef"><div class="edit-header"><h2>Edit video</h2><button type="button" class="modal-close" id="eclose" aria-label="Close edit window">×</button></div>
    <label>Title<input name="title" required maxlength="120" value="${esc(v.title)}"></label>
    <label>Category<select name="category">${CATS.map(c => `<option ${c === v.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    <label>Topic (e.g. Career, Daily Life)<input name="topic" maxlength="60" value="${esc(v.topic)}"></label>
    <label>Level<select name="level">${[1,2,3,4].map(l => `<option value="${l}" ${l === v.level ? 'selected' : ''}>${l} · ${LEVELS[l]}</option>`).join('')}</select></label>
    <label>Description<textarea name="description" rows="5">${esc(v.description)}</textarea></label>
    <label>Thumbnail image<input type="file" id="ethumb" accept="image/*"></label>
    ${previewCard(v, 'epreview')}
    <div class="err" id="eerr"></div>
    <button class="btn" type="submit">Save changes</button>
    <button type="button" class="btn ghost" id="ecancel">Cancel</button></form>`;
  const closeEditor = () => m.hidden = true;
  $('#eclose').onclick = closeEditor;
  m.onclick = e => { if (e.target === m) closeEditor(); };
  $('#ecancel').onclick = () => m.hidden = true;
  const updatePreview = () => {
    const title = $('#ef [name="title"]').value;
    const category = $('#ef [name="category"]').value;
    const topic = $('#ef [name="topic"]').value;
    const level = +$('#ef [name="level"]').value;
    $('#epreview-title').textContent = title || 'Untitled video';
    $('#epreview-meta').textContent = category + (topic ? ': ' + topic : '');
    $('#epreview-level').innerHTML = badge(level);
  };
  $('#ef [name="title"]').oninput = updatePreview;
  $('#ef [name="category"]').onchange = updatePreview;
  $('#ef [name="topic"]').oninput = updatePreview;
  $('#ef [name="level"]').onchange = updatePreview;
  $('#ethumb').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    let image = $('#epreview-image');
    if (!image) {
      const placeholder = $('#epreview').querySelector('.thumb');
      placeholder.innerHTML = '<img id="epreview-image" alt=""><span class="dur">00:00</span>';
      image = $('#epreview-image');
    }
    image.src = URL.createObjectURL(file);
  };
  $('#ef').onsubmit = async e => {
    e.preventDefault();
    const submit = e.submitter; submit.disabled = true;
    try {
      const fd = new FormData(e.target);
      const thumb = $('#ethumb').files[0];
      if (thumb) fd.append('thumb', thumb);
      await api('/api/videos/' + v.id, { method: 'PUT', body: fd });
      m.hidden = true;
      await renderWatch(v.id);
    } catch (err) {
      $('#eerr').textContent = err.message;
      submit.disabled = false;
    }
  };
}

function renderUpload() {
  renderChrome();
  if (!user || user.role !== 'tutor') { main.innerHTML = '<div class="empty"><h2>Tutors only</h2><p>Log in with a tutor account to upload videos.</p></div>'; return; }
  main.innerHTML = `<form class="form" id="uf"><h1>Upload a video</h1>
    <label>Video file<input type="file" id="file" accept="video/*" required></label>
    <label>Title<input name="title" required maxlength="120"></label>
    <label>Category<select name="category">${CATS.map(c => `<option>${c}</option>`).join('')}</select></label>
    <label>Topic (e.g. Career, Daily Life)<input name="topic" maxlength="60"></label>
    <label>Level<select name="level">${[1,2,3,4].map(l => `<option value="${l}">${l} · ${LEVELS[l]}</option>`).join('')}</select></label>
    <label>Description<textarea name="description" rows="4"></textarea></label>
    <label>Custom thumbnail (optional)<input type="file" id="uploadThumb" accept="image/*"></label>
    ${previewCard({ title: '', category: 'Business', topic: '', level: 1, duration: 0 }, 'upreview')}
    <div class="bar" hidden id="bar"><i></i></div><div class="err" id="uerr"></div>
    <button class="btn" id="ubtn">Publish</button></form>`;
  let duration = 0, thumb = null;
  $('#file').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = URL.createObjectURL(f);
    v.onloadedmetadata = () => { duration = v.duration; v.currentTime = Math.min(1, v.duration / 2); };
    v.onseeked = () => {
      const c = document.createElement('canvas'); c.width = 640; c.height = Math.round(640 * v.videoHeight / v.videoWidth) || 360;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      c.toBlob(b => thumb = b, 'image/jpeg', .8);
    };
  };
  const updateUploadPreview = () => {
    const title = $('#uf [name="title"]').value;
    const category = $('#uf [name="category"]').value;
    const topic = $('#uf [name="topic"]').value;
    const level = +$('#uf [name="level"]').value;
    $('#upreview-title').textContent = title || 'Untitled video';
    $('#upreview-meta').textContent = category + (topic ? ': ' + topic : '');
    $('#upreview-level').innerHTML = badge(level);
  };
  $('#uf [name="title"]').oninput = updateUploadPreview;
  $('#uf [name="category"]').onchange = updateUploadPreview;
  $('#uf [name="topic"]').oninput = updateUploadPreview;
  $('#uf [name="level"]').onchange = updateUploadPreview;
  $('#uploadThumb').onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    let image = $('#upreview').querySelector('img');
    if (!image) {
      const box = $('#upreview').querySelector('.thumb');
      box.innerHTML = '<img id="upreview-image" alt=""><span class="dur">00:00</span>';
      image = $('#upreview-image');
    }
    image.src = URL.createObjectURL(file);
  };
  $('#uf').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    fd.append('video', $('#file').files[0]); fd.append('duration', duration);
    const customThumb = $('#uploadThumb').files[0];
    if (customThumb) fd.append('thumb', customThumb);
    else if (thumb) fd.append('thumb', thumb, 'thumb.jpg');
    const x = new XMLHttpRequest(); x.open('POST', '/api/videos'); x.setRequestHeader('Authorization', 'Bearer ' + token);
    $('#bar').hidden = false; $('#ubtn').disabled = true;
    x.upload.onprogress = p => $('#bar i').style.width = (p.loaded / p.total * 100) + '%';
    x.onload = () => {
      const d = JSON.parse(x.responseText || '{}');
      if (x.status === 200) location.hash = '#/edit/' + d.id;
      else { $('#uerr').textContent = d.error || 'Upload failed'; $('#ubtn').disabled = false; }
    };
    x.onerror = () => { $('#uerr').textContent = 'Network error'; $('#ubtn').disabled = false; };
    x.send(fd);
  };
}

// ---------- router ----------
async function route() {
  const [, page, arg] = (location.hash || '#/').split('/');
  try {
    if (page === 'watch') await renderWatch(arg);
    else if (page === 'edit') await renderWatch(arg, true);
    else if (page === 'upload') renderUpload();
    else if (page === 'cat') await renderBrowse(decodeURIComponent(arg));
    else await renderBrowse();
  } catch (e) { main.innerHTML = `<div class="empty"><h2>${esc(e.message)}</h2></div>`; }
  window.scrollTo(0, 0);
}
$('#searchForm').onsubmit = e => { e.preventDefault(); filters.q = $('#q').value.trim(); location.hash = '#/'; route(); };
window.addEventListener('hashchange', route);
(async () => {
  if (token) { try { user = (await api('/api/me')).user; } catch { token = ''; localStorage.removeItem('token'); } }
  route();
})();
