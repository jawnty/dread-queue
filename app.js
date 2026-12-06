// Dread Queue: a shared horror watchlist. Plain JS + Supabase (data) + TMDB (movie info).
// Home = search bar + the queue (drag to reorder, checkbox for watched). Tap anything for its movie page.
{
const CFG = window.DREAD_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const okUrl = u => /^https:\/\/[^\s]+$/i.test(String(u || '').trim()) ? String(u).trim() : '';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
const TM = window.DQ_TMDB || { enabled: false, img: () => '', ytThumb: () => '', ytId: () => '', serviceLink: () => '', serviceOf: () => '', tmdbUrl: () => '' };

const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
let queues = []; try { queues = JSON.parse(store.get('dq-queues') || '[]'); } catch {}
let cur = queues.find(x => x.id === store.get('dq-cur')) || queues[0] || null;
let pass = cur ? cur.pass : '', me = store.get('dq-name');
const saveQueues = () => { store.set('dq-queues', JSON.stringify(queues)); store.set('dq-cur', cur ? cur.id : ''); };
let movies = [], loaded = false, started = false, drag = null;

const toast = m => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 3200); };
const hue = s => { let h = 0; for (const c of String(s)) h = (h*31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const PAL = [["#5c0b12","#14080a"],["#1e3a2e","#0a0f0c"],["#3b2350","#0e0812"],["#4a3410","#120d06"],["#123445","#070d11"],["#5a1f3a","#12070c"]];
const posterSrc = (m, size) => { const x = m.meta || {}; return TM.img(x.poster || m.poster || (m.id && posterCache[m.id]), size) || TM.ytThumb(x.youtube); };
const poster = (m, size, cls) => { const src = posterSrc(m, size);
  if (src) return `<div class="poster img ${cls || ''}" aria-hidden="true"><img src="${esc(src)}" alt="" loading="lazy"></div>`;
  const p = PAL[hue(m.title) % PAL.length]; const L = (String(m.title || '?').replace(/^(the|a|an)\s+/i,'').trim()[0] || '?').toUpperCase();
  return `<div class="poster ${cls || ''}" style="background:radial-gradient(90% 70% at 30% 20%,${p[0]},${p[1]})" aria-hidden="true">${esc(L)}</div>`; };
const fmtRuntime = (min, tv) => !min ? '' : tv ? min + ' min episodes' : Math.floor(min / 60) ? `${Math.floor(min / 60)} h ${min % 60} min` : min + ' min';
const inQueue = (type, id) => movies.find(m => m.meta && m.meta.tmdb && m.meta.tmdb.id === id && m.meta.tmdb.type === type);
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></g></svg>';

/* ---------- backend: Supabase functions that check the passcode ---------- */
async function rpc(fn, args) {
  const r = await fetch(CFG.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'POST', headers: { apikey: CFG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pass, ...args }) });
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) { const msg = (data && data.message) || ('Error ' + r.status); if (/bad passcode/.test(msg)) lockOut(); throw new Error(msg); }
  return data;
}

/* ---------- sign-in: shared passcode + your name ---------- */
function showGate(msg, note) {
  $('#app').hidden = true; $('#gate').hidden = false;
  if (msg) $('#gate-msg').textContent = msg;
  $('#gate-note').textContent = note || '';
  $('#name').value = me; $('#pass').value = '';
}
function lockOut() { const name = cur ? cur.name : 'this queue'; forget(); showGate(`The passcode for ${name} has changed. Enter the new one.`); }
function forget() { if (cur) queues = queues.filter(x => x.id !== cur.id); cur = queues[0] || null; pass = cur ? cur.pass : ''; saveQueues(); }
async function join(code) {
  const prev = pass; pass = code;
  let q; try { q = await rpc('dq_check', {}); } catch (err) { pass = prev; throw err; }
  if (!q) { pass = prev; return null; }
  queues = queues.filter(x => x.id !== q.id).concat({ id: q.id, name: q.name, pass: code });
  cur = queues.find(x => x.id === q.id); saveQueues(); return q;
}
function switchTo(id) { cur = queues.find(x => x.id === id) || cur; pass = cur.pass; saveQueues(); movies = []; loaded = false; closeSheet(); renderQueues(); if (location.hash) location.hash = ''; render(); loadAll(); }
function renderQueues() { $('#qname').textContent = cur ? cur.name : 'Queue'; }
$('#f-pass').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#name').value.trim().slice(0, 40), code = $('#pass').value.trim();
  if (!name || !code) return;
  const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Checking…';
  try {
    const q = await join(code);
    if (!q) { $('#gate-note').textContent = "That passcode isn't right. Ask whoever runs the queue."; return; }
    me = name; store.set('dq-name', me); enter();
  } catch (err) { $('#gate-note').textContent = "Couldn't reach the queue: " + err.message; }
  finally { b.disabled = false; b.textContent = 'Enter'; }
});
async function enter() {
  $('#gate').hidden = true; $('#app').hidden = false;
  renderQueues(); route();
  await loadAll();
  if (!started) { started = true; setInterval(() => { if (!document.hidden && pass) loadAll(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && pass) loadAll(); }); }
}
function signOut() { const name = cur ? cur.name : ''; forget(); closeSheet();
  if (cur) { toast('Left ' + name + ' on this phone'); switchTo(cur.id); } else showGate('Signed out. Come back soon.'); }

/* ---------- data ---------- */
async function loadAll() {
  if (drag) return;
  let d;
  try { d = await rpc('dq_load', {}); } catch (err) { if (pass) $('#status').textContent = "Couldn't load the queue. It will keep trying."; return; }
  if (drag) return;
  movies = (d.movies || []).map(m => ({ ...m, meta: (m.meta && typeof m.meta === 'object') ? m.meta : {} }));
  if (d.queue && cur && cur.name !== d.queue) { cur.name = d.queue; saveQueues(); renderQueues(); }
  loaded = true; $('#status').textContent = '';
  render(); renderPageActions(); backfill();
}
// Posters aren't stored in the database: for titles without one, each phone looks it up on TMDB
// and remembers the result locally (a few bytes per movie in this browser only).
let posterCache = {}; try { posterCache = JSON.parse(store.get('dq-posters') || '{}'); } catch {}
const tried = new Set();
async function backfill() {
  if (!TM.enabled) return;
  let changed = false;
  for (const m of movies) {
    const x = m.meta || {};
    if (x.poster || x.youtube || tried.has(m.id) || posterCache[m.id] !== undefined) continue;
    tried.add(m.id);
    try {
      const res = await TM.search(m.title);
      const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
      const hit = x.tmdb ? res.find(r => r.id === x.tmdb.id && r.type === x.tmdb.type)
        : res.find(r => norm(r.title) === norm(m.title) && (!m.year || r.year === String(m.year))) || res.find(r => norm(r.title) === norm(m.title))
          || res.find(r => norm(r.title).includes(norm(m.title)) || norm(m.title).includes(norm(r.title)));
      posterCache[m.id] = hit && hit.poster ? hit.poster : '';
      if (hit && !x.tmdb) posterCache[m.id + ':tmdb'] = hit.type + '-' + hit.id;
      changed = true;
    } catch {}
  }
  if (changed) { store.set('dq-posters', JSON.stringify(posterCache)); render(); }
}
async function save(m, ok) {
  try { await rpc('dq_save_movie', { m }); } catch (err) { toast("Couldn't save that. " + err.message); await loadAll(); return false; }
  if (ok) toast(ok); await loadAll(); return true;
}

/* ---------- home: the queue ---------- */
const byPos = (a, b) => (a.pos ?? 1e12) - (b.pos ?? 1e12) || String(a.added_at).localeCompare(String(b.added_at));
function row(m, watched) {
  const x = m.meta || {}; const tv = x.tmdb && x.tmdb.type === 'tv';
  const sub = [m.year, tv ? 'Series' : (m.kind && m.kind !== 'Feature' ? m.kind : ''), (m.where_to || []).filter(s => s !== 'Rent / buy').slice(0, 2).join(', ')].filter(Boolean).join(' · ');
  return `<li class="qi${watched ? ' done' : ''}" data-id="${esc(m.id)}">
    ${watched ? '' : `<button class="handle" aria-label="Drag to reorder ${esc(m.title)}">${GRIP}</button>`}
    <button class="chk" role="checkbox" aria-checked="${watched}" data-toggle="${esc(m.id)}" aria-label="Watched ${esc(m.title)}">${CHECK}</button>
    <a class="qlink" href="#item-${esc(m.id)}">${poster(m, 'w154', 'sm')}<span class="qt"><b>${esc(m.title)}</b><span class="meta">${esc(sub)}</span></span></a></li>`;
}
function render() {
  if (drag) return;
  const queue = movies.filter(m => m.status !== 'watched').sort(byPos);
  const done = movies.filter(m => m.status === 'watched').sort((a, b) => String(b.watched_at || '').localeCompare(String(a.watched_at || '')));
  $('#q-head').textContent = queue.length ? `Up next · ${queue.length}` : 'Up next';
  $('#queue').innerHTML = queue.length ? queue.map(m => row(m, false)).join('')
    : loaded ? `<li class="empty"><h3>The crypt is empty</h3>Search above to add your first movie.</li>` : `<li class="empty">Loading your queue…</li>`;
  $('#w-box').hidden = !done.length;
  $('#w-head').textContent = `Watched · ${done.length}`;
  $('#watched').innerHTML = done.map(m => row(m, true)).join('');
  if (hits.length) refreshHits();
}
async function toggleWatched(id) {
  const m = movies.find(x => x.id === id); if (!m) return;
  const w = m.status !== 'watched';
  m.status = w ? 'watched' : 'queue'; if (w) m.watched_at = today(); render(); renderPageActions();
  if (w) toast('Marked watched: ' + m.title);
  await save(w ? { id, status: 'watched', watched_at: today() } : { id, status: 'queue', pos: Math.max(0, ...movies.map(x => x.pos || 0)) + 1 });
}
async function remove(id) {
  const m = movies.find(x => x.id === id); if (!m) return;
  movies = movies.filter(x => x.id !== id); render();
  try { await rpc('dq_delete_movie', { movie: id }); toast('Removed ' + m.title); } catch (err) { toast("Couldn't remove it. " + err.message); }
  await loadAll();
}

/* drag to reorder: grab the handle, move, let go */
$('#queue').addEventListener('pointerdown', e => {
  const h = e.target.closest('.handle'); if (!h) return;
  e.preventDefault();
  const li = h.closest('li'); h.setPointerCapture(e.pointerId);
  drag = { li, y0: e.clientY, before: [...$('#queue').children].map(x => x.dataset.id).join() };
  li.classList.add('drag');
});
$('#queue').addEventListener('pointermove', e => {
  if (!drag) return;
  const list = $('#queue'), y = e.clientY, li = drag.li;
  let next = null;
  for (const s of list.children) { if (s === li) continue; const r = s.getBoundingClientRect(); if (y < r.top + r.height / 2) { next = s; break; } }
  if (next !== li.nextElementSibling) { const t0 = li.offsetTop; list.insertBefore(li, next); drag.y0 += li.offsetTop - t0; }
  li.style.transform = `translateY(${y - drag.y0}px)`;
});
const endDrag = async () => {
  if (!drag) return;
  const { li, before } = drag; li.style.transform = ''; li.classList.remove('drag'); drag = null;
  const ids = [...$('#queue').children].map(x => x.dataset.id).filter(Boolean);
  if (ids.join() === before) return;
  ids.forEach((id, i) => { const m = movies.find(x => x.id === id); if (m) m.pos = i + 1; });
  try { await rpc('dq_reorder', { ids }); }
  catch (err) { toast(/dq_reorder|function/i.test(err.message) ? 'To save the order, run the database update first (see README).' : "Couldn't save the order. " + err.message); }
  await loadAll();
};
$('#queue').addEventListener('pointerup', endDrag);
$('#queue').addEventListener('pointercancel', endDrag);

/* ---------- search ---------- */
let searchT, searchN = 0, hits = [];
function refreshHits() {
  $('#s-res').innerHTML = hits.map(x => { const have = x.youtube ? movies.find(m => m.meta && m.meta.youtube === x.youtube) : inQueue(x.type, x.id);
    const href = x.youtube ? (have ? '#item-' + have.id : '') : `#${x.type}-${Number(x.id)}`;
    const img = x.youtube ? TM.ytThumb(x.youtube) : TM.img(x.poster, 'w92');
    return `<div class="hit">${href ? `<a href="${esc(href)}" class="hl">` : '<span class="hl">'}${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
      <span><b>${esc(x.title)}</b><span class="meta">${esc([x.year, x.youtube ? 'YouTube' : x.type === 'tv' ? 'Series' : 'Movie'].filter(Boolean).join(' · '))}</span></span>${href ? '</a>' : '</span>'}
      ${have ? `<span class="have">${have.status === 'watched' ? 'Watched' : 'In queue'}</span>` : `<button class="pri add" data-add="${esc(x.youtube ? 'yt:' + x.youtube : x.type + ':' + Number(x.id))}" aria-label="Add ${esc(x.title)}">+ Add</button>`}</div>`; }).join('');
}
async function runSearch(q) {
  const n = ++searchN; q = q.trim();
  if (!q) { hits = []; $('#s-res').innerHTML = ''; return; }
  const yt = TM.ytId(q);
  try {
    if (yt) { const y = await TM.youtube(q); if (n !== searchN) return; hits = y ? [{ youtube: yt, title: y.title, year: '', data: y }] : []; }
    else if (!TM.enabled) { hits = []; $('#s-res').innerHTML = '<p class="sample">Movie search is off. Paste a YouTube link instead.</p>'; return; }
    else if (q.length < 2) return;
    else { const res = await TM.search(q); if (n !== searchN) return; hits = res.sort((a, b) => b.horror - a.horror); }
    if (!hits.length) { $('#s-res').innerHTML = '<p class="sample">No matches. Try another spelling.</p>'; return; }
    refreshHits();
  } catch (err) { if (n === searchN) { hits = []; $('#s-res').innerHTML = `<p class="sample">${esc(err.message)}</p>`; } }
}
async function addFrom(key, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }
  let data;
  if (key.startsWith('yt:')) { const h = hits.find(x => x.youtube === key.slice(3)); data = h && h.data; }
  else { const [type, id] = key.split(':'); const t = type === 'tv' ? 'tv' : 'movie', i = Number(id);
    if (inQueue(t, i)) return toast('Already in the queue');
    if (pageData && pageData.meta && pageData.meta.tmdb && pageData.meta.tmdb.id === i && pageData.meta.tmdb.type === t && pageData.providers) data = pageData;
    else try { data = await TM.details(t, i); } catch { const h = hits.find(x => x.type === t && x.id === i);
      data = h && { title: h.title, year: h.year, kind: t === 'tv' ? 'Series' : 'Feature', meta: { tmdb: { id: i, type: t }, poster: h.poster, overview: h.overview } }; } }
  if (!data) return;
  const m = { title: data.title, year: data.year || '', kind: data.kind || 'Feature', trailer: data.trailer || '', rating: data.rating || '', where_to: data.where_to || [], meta: data.meta || {} };
  if (await save({ ...m, status: 'queue', added_by: me }, 'Added ' + m.title + ' to the queue') && !pageKey()) { $('#s-q').value = ''; hits = []; $('#s-res').innerHTML = ''; }
}

/* ---------- movie page (built on the fly from TMDB, nothing extra stored) ---------- */
const pageKey = () => { const h = location.hash.slice(1); return /^(movie|tv)-\d+$/.test(h) || /^item-[\w-]+$/.test(h) ? h : ''; };
const pageItem = () => { const k = pageKey(); if (!k) return null;
  if (k.startsWith('item-')) return movies.find(m => m.id === k.slice(5)) || null;
  const [t, i] = k.split('-'); return inQueue(t, Number(i)) || null; };
let pageN = 0, pageData = null;
async function route() {
  const k = pageKey();
  $('#home').hidden = !!k; $('#page').hidden = !k;
  if (!k) { pageData = null; return; }
  window.scrollTo(0, 0);
  const n = ++pageN; let item = pageItem(), t, id;
  if (k.startsWith('item-')) {
    if (!item && !loaded) { $('#page').innerHTML = '<p class="status">Loading…</p>'; await loadAll(); if (n !== pageN) return; item = pageItem(); }
    if (!item) { $('#page').innerHTML = `${back()}<p class="empty">That movie isn't in this queue anymore.</p>`; return; }
    t = item.meta.tmdb && item.meta.tmdb.type; id = item.meta.tmdb && item.meta.tmdb.id;
    const guess = !t && posterCache[item.id + ':tmdb']; if (guess) { [t, id] = [guess.split('-')[0], Number(guess.split('-')[1])]; }
  } else { t = k.split('-')[0]; id = Number(k.split('-')[1]); }
  pageData = item ? { ...item, providers: null } : null;
  if (pageData) drawPage(); else $('#page').innerHTML = `${back()}<p class="status">Summoning the details…</p>`;
  if (t && id && TM.enabled) {
    try { const d = await TM.details(t, id); if (n !== pageN) return;
      pageData = { ...(item || {}), ...d, meta: { ...(item ? item.meta : {}), ...d.meta } }; drawPage(); }
    catch (err) { if (n === pageN && !pageData) $('#page').innerHTML = `${back()}<p class="empty">${esc(err.message)}</p>`; }
  }
}
const back = () => `<button class="ghost back" id="back">‹ Back</button>`;
function drawPage() {
  const m = pageData, x = m.meta || {}, tv = x.tmdb && x.tmdb.type === 'tv';
  const facts = [m.year, tv ? 'Series' : m.kind, fmtRuntime(x.runtime, tv), x.seasons ? x.seasons + (x.seasons > 1 ? ' seasons' : ' season') : '', m.rating].filter(Boolean);
  const tr = okUrl(m.trailer);
  $('#page').innerHTML = `${back()}
  <div class="mp">${poster(m, 'w500', 'big')}
   <div class="mp-info"><h2 class="mp-t">${esc(m.title)}</h2>
    <p class="meta">${esc(facts.join(' · '))}</p>
    ${(x.genres || []).length ? `<div class="chips">${x.genres.map(g => `<span class="chip">${esc(g)}</span>`).join('')}</div>` : ''}
    ${x.channel ? `<p class="meta">by ${esc(x.channel)}</p>` : ''}
    <div class="mp-acts" id="mp-acts"></div></div></div>
  ${x.overview ? `<p class="mp-ov">${esc(x.overview)}</p>` : ''}
  ${tr ? `<a class="btn pri wide" href="${esc(tr)}" target="_blank" rel="noopener">Watch the trailer</a>` : ''}
  <div class="sec">${watchHtml(m)}</div>
  <div class="sec"><span class="k">More about it</span>${links(m)}</div>`;
  renderPageActions();
}
function renderPageActions() {
  const el = $('#mp-acts'); if (!el || !pageData || !pageKey()) return;
  const item = pageItem();
  if (item) el.innerHTML = `<button class="chkrow" role="checkbox" aria-checked="${item.status === 'watched'}" data-toggle="${esc(item.id)}"><span class="chk" aria-hidden="true">${CHECK}</span>${item.status === 'watched' ? 'Watched' : 'Mark as watched'}</button>
    <button class="ghost" data-remove="${esc(item.id)}">Remove from queue</button>`;
  else { const x = pageData.meta || {}; el.innerHTML = x.tmdb ? `<button class="pri" data-add="${esc(x.tmdb.type + ':' + x.tmdb.id)}">+ Add to queue</button>` : ''; }
}
function watchHtml(m) {
  const p = m.providers;
  const svcs = p ? [...new Set(p.stream.map(s => TM.serviceOf(s.name)).filter(Boolean))] : (m.where_to || []).filter(s => TM.serviceLink(s, m.title));
  const other = p ? [...new Set(p.stream.filter(s => !TM.serviceOf(s.name)).map(s => s.name))] : [];
  const rent = p ? [...new Set([...p.rent, ...p.buy].map(s => s.name))] : [];
  const btn = s => `<a class="btn" href="${esc(TM.serviceLink(s, m.title))}" target="_blank" rel="noopener">Open in ${esc(s)}</a>`;
  if (!svcs.length && !other.length && !rent.length && !(p && p.link)) return `<span class="k">Where to watch</span><p class="sample">${p ? 'Not streaming in the US right now.' : 'No streaming info yet.'}</p>`;
  return `<span class="k">Where to watch</span>
    ${svcs.length ? `<div class="acts">${svcs.map(btn).join('')}</div>` : ''}
    ${other.length ? `<p class="meta">Also on ${esc(other.join(', '))}</p>` : ''}
    ${rent.length ? `<p class="meta">Rent or buy on ${esc(rent.slice(0, 5).join(', '))}</p>` : ''}
    ${p && p.link ? `<div class="links"><a href="${esc(p.link)}" target="_blank" rel="noopener">All watch options</a></div>` : ''}`;
}
function links(m) { const x = m.meta || {}; const t = encodeURIComponent(m.title + (m.year ? ' ' + m.year : ''));
  const a = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  return `<div class="links">${x.homepage ? a(x.homepage, 'Official site') : ''}
    ${x.imdb ? a('https://www.imdb.com/title/' + x.imdb + '/', 'IMDb') : a('https://www.imdb.com/find/?q=' + t, 'IMDb')}
    ${a('https://www.rottentomatoes.com/search?search=' + t, 'Rotten Tomatoes')}${a('https://letterboxd.com/search/' + t + '/', 'Letterboxd')}
    ${x.tmdb ? a(TM.tmdbUrl(x.tmdb), 'TMDB') : ''}${okUrl(m.trailer) ? '' : a('https://www.youtube.com/results?search_query=' + t + '%20trailer', 'Find trailer')}</div>`; }

/* ---------- queue switcher ---------- */
function openSheet(html) { $('#sheet').innerHTML = html; $('#ov').classList.add('on'); document.body.style.overflow = 'hidden'; }
function closeSheet() { $('#ov').classList.remove('on'); document.body.style.overflow = ''; }
function switcher() {
  openSheet(`<h2>Your queues</h2>
  <div class="qlist">${queues.map(x => `<button type="button" class="qrow" data-q="${esc(x.id)}" aria-pressed="${x.id === cur?.id}"><span>${esc(x.name)}</span>${x.id === cur?.id ? '<span class="cur">Open</span>' : ''}</button>`).join('')}</div>
  <div class="acts qacts"><button type="button" id="newq">+ New queue</button><button type="button" id="renq">Rename ${esc(cur?.name || 'queue')}</button></div>
  <div id="qform"></div>
  <form id="f-join" class="joinrow"><input id="join-pass" type="password" autocomplete="off" placeholder="Have a passcode? Enter it here" aria-label="Passcode for another queue"><button type="submit">Open</button></form>
  <p class="foot"><button type="button" class="linkish" id="copylink">Copy app link</button> · <button type="button" class="linkish" id="rename">You're ${esc(me)}</button> · <button type="button" class="linkish" id="signout">Forget this queue</button></p>`); }
function queueForm(kind) {
  $('#qform').innerHTML = kind === 'new'
    ? `<form id="f-newq" class="qbox"><label class="k" for="nq-name">Name for the new queue</label><input id="nq-name" maxlength="40" placeholder="e.g. Halloween marathon" required>
       <label class="k" for="nq-pass">Its passcode (share it with whoever should see this queue)</label><input id="nq-pass" autocomplete="off" minlength="4" maxlength="60" placeholder="At least 4 characters" required>
       <div class="acts"><button class="pri" type="submit">Create queue</button><button type="button" class="ghost" id="qcancel">Cancel</button></div></form>`
    : `<form id="f-renq" class="qbox"><label class="k" for="rq-name">New name</label><input id="rq-name" maxlength="40" value="${esc(cur?.name || '')}" required>
       <div class="acts"><button class="pri" type="submit">Save name</button><button type="button" class="ghost" id="qcancel">Cancel</button></div></form>`;
  $('#qform input').focus();
}
const sqlHint = err => /dq_create_queue|dq_rename_queue|function/i.test(err.message) ? 'Run the latest database update first (update-3-queues.sql).' : err.message;

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  if (e.target === $('#ov')) return closeSheet();
  const b = e.target.closest('button,[data-q]'); if (!b) return; const d = b.dataset;
  if (d.q) { e.preventDefault(); if (!cur || d.q !== cur.id) { switchTo(d.q); toast('Switched to ' + cur.name); } else closeSheet(); return; }
  if (d.toggle) return toggleWatched(d.toggle);
  if (d.add) return addFrom(d.add, b);
  if (d.remove) { if (d.sure) { await remove(d.remove); location.hash = ''; } else { d.sure = '1'; b.textContent = 'Tap again to remove'; b.classList.add('pri'); } return; }
  if (b.id === 'back') { location.hash = ''; return; }
  if (b.id === 'qswitch') return switcher();
  if (b.id === 'newq') return queueForm('new');
  if (b.id === 'renq') return queueForm('rename');
  if (b.id === 'qcancel') { $('#qform').innerHTML = ''; return; }
  if (b.id === 'rename') { const f = document.createElement('form'); f.id = 'f-me'; f.className = 'joinrow'; f.innerHTML = `<input id="me-name" maxlength="40" value="${esc(me)}" aria-label="Your name"><button type="submit">Save</button>`; b.closest('.foot').replaceWith(f); $('#me-name').focus(); return; }
  if (b.id === 'signout') return signOut();
  if (b.id === 'copylink') { try { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Link copied'); } catch { toast(location.origin + location.pathname); } return; }
  if ('close' in d) return closeSheet();
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'f-newq') { e.preventDefault(); const name = $('#nq-name').value.trim(), code = $('#nq-pass').value.trim(); if (!name || !code) return;
    const btn = e.target.querySelector('.pri'); btn.disabled = true; btn.textContent = 'Creating…';
    try { const q = await rpc('dq_create_queue', { new_name: name, new_pass: code });
      queues = queues.filter(x => x.id !== q.id).concat({ id: q.id, name: q.name, pass: code }); switchTo(q.id); toast('Created ' + q.name + '. Share its passcode to invite people.'); }
    catch (err) { toast(sqlHint(err)); btn.disabled = false; btn.textContent = 'Create queue'; } return; }
  if (e.target.id === 'f-renq') { e.preventDefault(); const name = $('#rq-name').value.trim(); if (!name) return;
    try { const q = await rpc('dq_rename_queue', { new_name: name }); cur.name = q.name; queues = queues.map(x => x.id === q.id ? { ...x, name: q.name } : x); cur = queues.find(x => x.id === q.id); saveQueues(); renderQueues(); closeSheet(); toast('Renamed to ' + q.name); }
    catch (err) { toast(sqlHint(err)); } return; }
  if (e.target.id === 'f-join') { e.preventDefault(); const code = $('#join-pass').value.trim(); if (!code) return;
    try { const q = await join(code); if (!q) { toast("That passcode isn't right."); return; } switchTo(q.id); toast('Added ' + q.name); } catch (err) { toast("Couldn't reach the queue: " + err.message); } return; }
  if (e.target.id === 'f-me') { e.preventDefault(); const n = $('#me-name').value.trim().slice(0, 40); if (!n) return;
    me = n; store.set('dq-name', me); toast('Name saved'); closeSheet(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ov').classList.contains('on')) closeSheet(); });
$('#s-q').addEventListener('input', e => { clearTimeout(searchT); const v = e.target.value; searchT = setTimeout(() => runSearch(v), TM.ytId(v) ? 0 : 300); });
$('#s-q').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(searchT); runSearch(e.target.value); e.target.blur(); } });
window.addEventListener('hashchange', route);

/* ---------- start ---------- */
if (!CFG.SUPABASE_URL || /YOUR-/.test(CFG.SUPABASE_URL + CFG.SUPABASE_ANON_KEY)) {
  showGate('Almost there.', 'This copy of the app has no database yet. Fill in config.js with your Supabase URL and key (see README).');
  $('#f-pass').hidden = true;
} else if (pass && me) enter(); else showGate();
}
