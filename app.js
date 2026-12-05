// Dread Queue: a shared horror watchlist. Plain JS + Supabase (auth + database).
{
const CFG = window.DREAD_CONFIG || {};
const SVC = ["Netflix","Hulu","HBO Max","Prime Video","Shudder","Peacock","Paramount+","Disney+","Apple TV+","Tubi","YouTube","Rent / buy","Theaters","Other"];
const KINDS = ["Feature","Short","Series","Documentary"];
const PRE = {in:"In",maybe:"Maybe",out:"Out"}, POST = {loved:"Loved it",fine:"It was fine",hated:"Hated it"};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const okUrl = u => /^https:\/\/[^\s]+$/i.test(String(u || '').trim()) ? String(u).trim() : '';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
const fmtDate = s => { if (!s) return ''; const [y,m,d] = String(s).split('-').map(Number); return new Date(y, m-1, d).toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'}); };

const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
let queues = []; try { queues = JSON.parse(store.get('dq-queues') || '[]'); } catch {}
let cur = queues.find(x => x.id === store.get('dq-cur')) || queues[0] || null;
let pass = cur ? cur.pass : '', me = store.get('dq-name');
const saveQueues = () => { store.set('dq-queues', JSON.stringify(queues)); store.set('dq-cur', cur ? cur.id : ''); };
let movies = [], tonightId = null, view = 'queue', q = '', svc = '', loaded = false, openId = null, form = null, started = false;

const toast = m => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 3200); };
const nameOf = who => who === me ? 'You' : (who || 'Someone');
const hue = s => { let h = 0; for (const c of String(s)) h = (h*31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const PAL = [["#5c0b12","#14080a"],["#1e3a2e","#0a0f0c"],["#3b2350","#0e0812"],["#4a3410","#120d06"],["#123445","#070d11"],["#5a1f3a","#12070c"]];
const TM = window.DQ_TMDB || { enabled: false, img: () => '', ytThumb: () => '', serviceLink: () => '', tmdbUrl: () => '' };
const posterImg = (m, size) => { const meta = m.meta || {}; return TM.img(meta.poster, size || 'w342') || TM.ytThumb(meta.youtube); };
const poster = (m, size) => { const src = posterImg(m, size);
  if (src) return `<div class="poster img${m.meta && m.meta.youtube && !m.meta.poster ? ' yt' : ''}" aria-hidden="true"><img src="${esc(src)}" alt="" loading="lazy"><small>${esc(m.kind || 'Feature')}</small></div>`;
  const p = PAL[hue(m.title) % PAL.length]; const L = (String(m.title || '?').replace(/^(the|a|an)\s+/i,'').trim()[0] || '?').toUpperCase();
  return `<div class="poster" style="background:radial-gradient(90% 70% at 30% 20%,${p[0]},${p[1]})" aria-hidden="true">${esc(L)}<small>${esc(m.kind || 'Feature')}</small></div>`; };
const chips = m => (m.where || []).map(s => `<span class="chip${s === 'Rent / buy' ? ' rent' : ''}">${esc(s)}${s === 'Rent / buy' && m.price ? ' · ' + esc(m.price) : ''}</span>`).join('');
const score = m => Object.values(m.r || {}).reduce((a, r) => a + ({in:2, maybe:1, out:-3}[r.pre] || 0), 0);
const votes = (m, post) => { const e = Object.entries(m.r || {}).filter(([,r]) => post ? r.post : r.pre);
  return e.length ? `<div class="votes">${e.map(([id,r]) => { const v = post ? r.post : r.pre; return `<span class="v"><b>${esc(nameOf(id))}</b> <span class="v-${esc(v)}">${esc((post ? POST : PRE)[v] || '')}</span></span>`; }).join('')}</div>` : ''; };
const research = m => { const t = encodeURIComponent(m.title + (m.year ? ' ' + m.year : '')); const x = m.meta || {};
  const a = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  return `<div class="links">
  ${x.homepage ? a(x.homepage, 'Official site') : ''}
  ${x.imdb ? a('https://www.imdb.com/title/' + x.imdb + '/', 'IMDb') : a('https://www.imdb.com/find/?q=' + t, 'IMDb')}
  ${a('https://www.rottentomatoes.com/search?search=' + t, 'Rotten Tomatoes')}
  ${a('https://letterboxd.com/search/' + t + '/', 'Letterboxd')}
  ${x.tmdb ? a(TM.tmdbUrl(x.tmdb), 'TMDB') : ''}
  ${okUrl(m.trailer) ? '' : a('https://www.youtube.com/results?search_query=' + t + '%20trailer', 'Find trailer')}
  ${x.tmdb ? '' : a('https://www.justwatch.com/us/search?q=' + t, 'Where to stream')}</div>`; };
const canChange = () => true;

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
  $('#app').hidden = true; $('#add').hidden = true; $('#gate').hidden = false;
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
function switchTo(id) { cur = queues.find(x => x.id === id) || cur; pass = cur.pass; saveQueues(); movies = []; tonightId = null; loaded = false; openId = null; closeSheet(); renderQueues(); render(); loadAll(); }
function renderQueues() {
  const el = $('#queues');
  el.hidden = queues.length < 2;
  el.innerHTML = queues.map(x => `<a href="#${esc(view)}" data-q="${esc(x.id)}"${cur && x.id === cur.id ? ' aria-current="page"' : ''}>${esc(x.name)}</a>`).join('');
  $('#qname').textContent = cur ? cur.name : '';
}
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
  $('#gate').hidden = true; $('#app').hidden = false; $('#add').hidden = false;
  $('#who').textContent = me; renderQueues();
  await loadAll();
  if (!started) { started = true; subscribe(); }
}
function signOut() { const name = cur ? cur.name : ''; forget(); closeSheet();
  if (cur) { toast('Left ' + name + ' on this phone'); switchTo(cur.id); } else showGate('Signed out. Come back soon.'); }

/* ---------- data ---------- */
async function loadAll() {
  let d;
  try { d = await rpc('dq_load', {}); } catch (err) { if (pass) $('#status').textContent = "Couldn't load the queue. Check your connection; it will retry."; return; }
  const r = {};
  for (const x of d.reactions || []) (r[x.movie_id] ||= {})[x.who] = { pre: x.pre, post: x.post, review: x.review };
  movies = (d.movies || []).map(m => ({ ...m, meta: (m.meta && typeof m.meta === 'object') ? m.meta : {}, where: m.where_to || [], from: m.from_who, r: r[m.id] || {} }));
  tonightId = d.tonight || null;
  loaded = true; $('#status').textContent = '';
  render();
  if (openId && !form && $('#ov').classList.contains('on') && !document.activeElement?.matches('textarea,input') && !$('[data-delyes]')) detail(openId);
}
function subscribe() {
  setInterval(() => { if (!document.hidden && pass) loadAll(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && pass) loadAll(); });
}
async function write(fn, args, ok) {
  try { await rpc(fn, args); } catch (err) { toast("Couldn't save that. " + err.message); return false; }
  if (ok) toast(ok);
  await loadAll(); return true;
}

/* ---------- views ---------- */
function setView() { const h = location.hash.slice(1); view = ['queue','suggested','watched'].includes(h) ? h : 'queue';
  document.querySelectorAll('#tabs a').forEach(a => a.dataset.v === view ? a.setAttribute('aria-current','page') : a.removeAttribute('aria-current')); render(); }

function render() {
  const by = s => movies.filter(m => (m.status || 'queue') === s);
  for (const s of ['queue','suggested','watched']) $('#n-' + s).textContent = by(s).length;
  const queue = by('queue').sort((a,b) => score(b) - score(a) || String(a.added_at).localeCompare(String(b.added_at)));
  const t = movies.find(m => m.id === tonightId && m.status !== 'watched') || null;
  const mq = $('#mq');
  if (!loaded) {}
  else if (t) { const tr = okUrl(t.trailer); mq.innerHTML = `<div class="mq-in">${poster(t)}<div><p class="lab">Tonight's feature</p><h2 class="mq-t">${esc(t.title)}</h2>
    <p class="meta">${esc([t.year,t.kind,t.rating].filter(Boolean).join(' · '))}</p><div class="chips">${chips(t)}</div>${votes(t)}
    <div class="mq-acts">${tr ? `<a class="btn pri" href="${esc(tr)}" target="_blank" rel="noopener">Watch trailer</a>` : ''}<button data-open="${esc(t.id)}">Details</button>${canChange(t) ? `<button data-watched="${esc(t.id)}">We watched it</button>` : ''}</div></div></div>`; }
  else { const top = queue[0]; mq.innerHTML = top ? `<div class="mq-in">${poster(top)}<div><p class="lab">Top of the queue</p><h2 class="mq-t">${esc(top.title)}</h2><p class="meta">Nothing picked for tonight yet. Pin a movie, or let the queue choose.</p>
    <div class="mq-acts"><button class="pri" data-tonight="${esc(top.id)}">Make it tonight's</button><button data-summon>Summon one</button></div></div></div>`
    : `<div class="empty"><h3>The crypt is empty</h3>Add the first movie you're eyeing, or a short someone sent you.</div>`; }
  const needle = q.trim().toLowerCase();
  let rows = view === 'queue' ? queue : by(view);
  if (view === 'watched') rows.sort((a,b) => String(b.watched_at || '').localeCompare(String(a.watched_at || '')));
  if (view === 'suggested') rows.sort((a,b) => String(b.added_at).localeCompare(String(a.added_at)));
  if (needle) rows = rows.filter(m => [m.title, m.notes, m.from, m.rating, nameOf(m.added_by)].join(' ').toLowerCase().includes(needle));
  if (svc) rows = rows.filter(m => (m.where || []).includes(svc));
  const L = $('#list');
  if (!rows.length) { L.innerHTML = loaded ? `<div class="empty">${needle || svc ? 'Nothing matches that. Try another search or service.' : {queue:'Your queue is empty. Add something terrifying.', suggested:'No suggestions yet. Friends you add under Crew can drop ideas here.', watched:'Nothing watched yet. Mark a movie watched to log your verdicts.'}[view]}</div>` : ''; return; }
  L.innerHTML = rows.map(m => `<article class="card" tabindex="0" data-open="${esc(m.id)}">${poster(m)}<div>
    <h3>${esc(m.title)}<span class="yr">${esc(m.year || '')}</span></h3>
    <p class="meta">${esc([m.rating, view === 'watched' && m.watched_at ? 'Watched ' + fmtDate(m.watched_at) : '', m.from ? 'From ' + m.from : '', m.id === tonightId && m.status !== 'watched' ? 'Tonight' : ''].filter(Boolean).join(' · '))}</p>
    <div class="chips">${chips(m)}</div>${votes(m, view === 'watched')}</div></article>`).join('');
}

function openSheet(html) { $('#sheet').innerHTML = html; $('#ov').classList.add('on'); document.body.style.overflow = 'hidden'; }
function closeSheet() { $('#ov').classList.remove('on'); document.body.style.overflow = ''; openId = null; form = null; }

function detail(id) { const m = movies.find(x => x.id === id); if (!m) return closeSheet(); openId = id; form = null;
  const mine = (m.r || {})[me] || {}; const tr = okUrl(m.trailer); const w = m.status === 'watched'; const can = canChange(m);
  const revs = Object.entries(m.r || {}).filter(([i,r]) => r.review && i !== me);
  openSheet(`<div class="det-top">${poster(m)}<div><h2>${esc(m.title)}</h2><p class="meta">${esc([m.year,m.kind,m.rating].filter(Boolean).join(' · '))}</p><div class="chips">${chips(m)}</div>
    <p class="meta" style="margin-top:8px">Added by ${esc(nameOf(m.added_by))}${m.from ? ' · suggested by ' + esc(m.from) : ''}${w && m.watched_at ? ' · watched ' + esc(fmtDate(m.watched_at)) : ''}</p></div></div>
    ${about(m)}
    <div class="sec" id="wtw">${whereToWatch(m, null)}</div>
    ${m.notes ? `<div class="sec"><span class="k">Buzz and notes</span><p class="notes">${esc(m.notes)}</p></div>` : ''}
    <div class="sec"><span class="k">${w ? 'Your verdict' : 'Are you in?'}</span>
     <div class="tog" style="margin-top:6px">${Object.entries(w ? POST : PRE).map(([k,v]) => `<button data-vote="${w ? 'post' : 'pre'}" data-val="${k}" aria-pressed="${(w ? mine.post : mine.pre) === k}">${v}</button>`).join('')}</div>
     ${votes(m, w)}
     ${w ? `<div class="row"><label for="myrev">Your take</label><textarea id="myrev" maxlength="2000" placeholder="What got under your skin? What fell flat?">${esc(mine.review || '')}</textarea><button id="saverev" style="justify-self:start">Save take</button></div>` : ''}
     ${revs.map(([i,r]) => `<div class="rev"><span class="k">${esc(nameOf(i))}${r.post ? ' · ' + esc(POST[r.post] || '') : ''}</span>${esc(r.review)}</div>`).join('')}
    </div>
    <div class="sec"><span class="k">Trailer and research</span>${tr ? `<p><a class="btn pri" href="${esc(tr)}" target="_blank" rel="noopener">Watch trailer</a></p>` : ''}${research(m)}</div>
    <div class="acts">
     ${can ? `${m.status !== 'queue' ? `<button data-st="queue">${w ? 'Back to queue' : 'Add to queue'}</button>` : ''}${!w ? `<button class="pri" data-st="watched">We watched it</button>` : ''}` : ''}
     ${!w && m.id !== tonightId ? `<button data-tonight="${esc(m.id)}">Make it tonight's</button>` : ''}${m.id === tonightId ? `<button data-untonight>Unpin tonight</button>` : ''}
     ${can ? `<button data-edit>Edit</button><button class="ghost" data-del>Delete</button>` : ''}
     <button class="ghost" data-close>Close</button></div>`);
  liveProviders(m); }

function about(m) { const x = m.meta || {}; const bits = [x.runtime ? (x.tmdb && x.tmdb.type === 'tv' ? x.runtime + ' min episodes' : Math.floor(x.runtime / 60) ? `${Math.floor(x.runtime / 60)} h ${x.runtime % 60} min` : x.runtime + ' min') : '', x.seasons ? x.seasons + (x.seasons > 1 ? ' seasons' : ' season') : '', (x.genres || []).join(', '), x.channel ? 'by ' + x.channel : ''].filter(Boolean);
  if (!x.overview && !bits.length) return '';
  return `<div class="sec">${bits.length ? `<p class="meta">${esc(bits.join(' · '))}</p>` : ''}${x.overview ? `<p class="notes">${esc(x.overview)}</p>` : ''}</div>`; }

// Where to watch: buttons straight to each service, from live data when we have it.
const provCache = {};
function whereToWatch(m, live) {
  const svcs = live ? [...new Set(live.stream.map(p => p.svc).filter(Boolean))] : (m.where || []).filter(s => s !== 'Rent / buy' && TM.serviceLink(s, m.title));
  const btn = s => `<a class="btn" href="${esc(TM.serviceLink(s, m.title))}" target="_blank" rel="noopener">Open in ${esc(s)}</a>`;
  const other = live ? live.stream.filter(p => !p.svc).map(p => p.name) : [];
  const rent = live ? [...new Set([...live.rent, ...live.buy].map(p => p.name))] : [];
  const all = live && live.link ? `<a href="${esc(live.link)}" target="_blank" rel="noopener">All watch options</a>` : '';
  if (!svcs.length && !other.length && !rent.length && !all) return `<span class="k">Where to watch</span><p class="sample">${live ? 'Not streaming in the US right now.' : 'No services saved yet.'}</p>`;
  return `<span class="k">Where to watch${live ? ' right now' : ''}</span>
    ${svcs.length ? `<div class="acts" style="margin-top:6px">${svcs.map(btn).join('')}</div>` : ''}
    ${other.length ? `<p class="meta">Also streaming on ${esc(other.join(', '))}</p>` : ''}
    ${rent.length ? `<p class="meta">Rent or buy: ${esc(rent.slice(0, 6).join(', '))}${m.price ? ' · ' + esc(m.price) : ''}</p>` : ''}
    ${all ? `<div class="links">${all}</div>` : ''}${live ? '<p class="sample">Streaming data from JustWatch, via TMDB.</p>' : ''}`; }
async function liveProviders(m) {
  const t = m.meta && m.meta.tmdb; if (!TM.enabled || !t || !t.id) return;
  try {
    const live = provCache[t.type + t.id] ||= await TM.providers(t.type, t.id);
    live.stream.forEach(p => { p.svc = TM.serviceOf(p.name); });
    if (openId === m.id && $('#wtw')) $('#wtw').innerHTML = whereToWatch(m, live);
  } catch {}
}

/* ---------- add: search first, then a pre-filled form ---------- */
let searchT, searchN = 0;
function picker() { openId = null; form = null;
  openSheet(`<h2>Add a movie</h2>
  <div class="row"><label for="s-q">${TM.enabled ? 'Search movies and shows, or paste a YouTube link' : 'Paste a YouTube link, or add it by hand'}</label>
   <input id="s-q" type="search" autocomplete="off" placeholder="${TM.enabled ? 'e.g. Hereditary' : 'https://youtube.com/…'}"></div>
  <div id="s-res" class="results" aria-live="polite"></div>
  <div class="acts"><button type="button" id="manual">Add by hand instead</button><button type="button" class="ghost" data-close>Cancel</button></div>
  ${TM.enabled ? '<p class="sample">Movie data from TMDB. This app uses the TMDB API but is not endorsed or certified by TMDB.</p>' : ''}`);
  $('#s-q').focus(); }
async function runSearch(q) {
  const n = ++searchN, R = $('#s-res'); if (!R) return;
  q = q.trim();
  if (TM.ytId(q)) { R.innerHTML = '<p class="sample">Reading the video…</p>'; const y = await TM.youtube(q); if (n === searchN && y) editor(y); return; }
  if (!TM.enabled || q.length < 2) { R.innerHTML = ''; return; }
  R.innerHTML = '<p class="sample">Searching…</p>';
  try {
    const res = await TM.search(q); if (n !== searchN) return;
    if (!res.length) { R.innerHTML = '<p class="sample">No matches. Try another spelling, or add it by hand.</p>'; return; }
    res.sort((a, b) => b.horror - a.horror);
    R.innerHTML = res.map(x => `<button type="button" class="hit" data-pick="${esc(x.type)}:${Number(x.id)}">
      ${x.poster ? `<img src="${esc(TM.img(x.poster, 'w92'))}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
      <span><b>${esc(x.title)}</b><span class="meta">${esc([x.year, x.type === 'tv' ? 'Series' : 'Movie'].filter(Boolean).join(' · '))}</span><span class="syn">${esc(x.overview.slice(0, 110))}${x.overview.length > 110 ? '…' : ''}</span></span></button>`).join('');
  } catch (err) { if (n === searchN) R.innerHTML = `<p class="sample">${esc(err.message)} You can still add it by hand.</p>`; }
}
async function pick(type, id) {
  const dup = movies.find(m => m.meta && m.meta.tmdb && m.meta.tmdb.id === id && m.meta.tmdb.type === type);
  if (dup) { toast('Already on the list'); return detail(dup.id); }
  $('#s-res').innerHTML = '<p class="sample">Getting the details…</p>';
  try { editor(await TM.details(type, id)); } catch (err) { toast(err.message); }
}

function editor(m) { form = { where: [...(m?.where || m?.where_to || [])], meta: m?.meta || {} }; openId = m?.id || null; const st = m?.status || 'queue'; const isNew = !m?.id;
  const img = m && posterImg(m, 'w185');
  openSheet(`<h2>${isNew ? 'Add a movie' : 'Edit movie'}</h2>${img ? `<div class="pre"><img src="${esc(img)}" alt=""><p class="meta">${esc((m.meta && m.meta.overview || '').slice(0, 220))}${(m.meta && m.meta.overview || '').length > 220 ? '…' : ''}</p></div>` : ''}<form id="f">${isNew && m ? `<div class="acts" style="margin:4px 0 8px"><button class="pri" type="submit">Add to the list</button><span class="sample">Everything below is filled in. Change anything you like.</span></div>` : ''}
  <div class="row"><label for="f-title">Title</label><input id="f-title" required maxlength="120" value="${esc(m?.title || '')}" placeholder="e.g. The Witch"></div>
  <div class="two"><div class="row"><label for="f-year">Year</label><input id="f-year" inputmode="numeric" maxlength="4" value="${esc(m?.year || '')}"></div>
   <div class="row"><label for="f-kind">Type</label><select id="f-kind">${KINDS.map(k => `<option${(m?.kind || 'Feature') === k ? ' selected' : ''}>${k}</option>`).join('')}</select></div></div>
  <div class="row"><span class="k">Where to watch</span><div class="tog">${SVC.map(s => `<button type="button" data-svc="${esc(s)}" aria-pressed="${form.where.includes(s)}">${esc(s)}</button>`).join('')}</div></div>
  <div class="row"><label for="f-price">Rent or buy price, if any</label><input id="f-price" maxlength="40" value="${esc(m?.price || '')}" placeholder="$5.99 rent on Apple"></div>
  <div class="row"><label for="f-trailer">Trailer or video link</label><input id="f-trailer" type="url" maxlength="500" value="${esc(m?.trailer || '')}" placeholder="https://youtube.com/…"></div>
  <div class="row"><label for="f-rating">Ratings</label><input id="f-rating" maxlength="80" value="${esc(m?.rating || '')}" placeholder="RT 91% · IMDb 7.3 · Letterboxd 3.8"></div>
  <div class="two"><div class="row"><label for="f-from">Suggested by</label><input id="f-from" maxlength="60" value="${esc(m?.from || m?.from_who || '')}" placeholder="Dana, a podcast, Reddit"></div>
   <div class="row"><label for="f-status">List</label><select id="f-status">${[['queue','Up next'],['suggested','Suggestions'],['watched','Watched']].map(([k,v]) => `<option value="${k}"${st === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
  <div class="row"><label for="f-notes">Buzz and notes</label><textarea id="f-notes" maxlength="2000" placeholder="Why it's on the list, review snippets, content warnings…">${esc(m?.notes || '')}</textarea></div>
  <div class="acts"><button class="pri" type="submit">${isNew ? 'Add to the list' : 'Save changes'}</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
  if (!m) $('#f-title').focus(); }

async function save(e) { e.preventDefault(); const v = id => $('#' + id).value.trim(); const title = v('f-title'); if (!title) return;
  const trailer = v('f-trailer'); if (trailer && !okUrl(trailer)) { toast('Trailer link should start with https://'); return; }
  const data = { title, year: v('f-year').replace(/\D/g,'').slice(0,4), kind: v('f-kind'), where_to: form.where, price: v('f-price'), trailer, rating: v('f-rating'), from_who: v('f-from'), notes: v('f-notes'), status: v('f-status'), meta: form.meta || {} };
  const id = openId;
  if (id) { const m = movies.find(x => x.id === id); if (data.status === 'watched' && !m.watched_at) data.watched_at = today();
    if (await write('dq_save_movie', { m: { id, ...data } }, 'Saved')) detail(id); }
  else { if (data.status === 'watched') data.watched_at = today();
    if (await write('dq_save_movie', { m: { ...data, added_by: me } }, 'Added ' + title)) { closeSheet(); if (data.status !== view) location.hash = data.status; } } }

function summon() { const pool = movies.filter(m => m.status === 'queue' && !Object.values(m.r || {}).some(r => r.pre === 'out'));
  if (!pool.length) { toast('Nothing in the queue that nobody vetoed.'); return; }
  const m = pool[Math.floor(Math.random() * pool.length)]; detail(m.id); toast('The queue has chosen: ' + m.title); }

/* ---------- you + sharing ---------- */
function crew() { openId = null; form = null;
  const people = [...new Set([...movies.map(m => m.added_by), ...movies.flatMap(m => Object.keys(m.r || {}))].filter(Boolean))];
  openSheet(`<div id="crew-sheet"><h2>The crew</h2>
  <p class="meta">Anyone with the link and the passcode can join. They enter their own name, which is how their votes and takes show up.</p>
  ${people.length ? `<p>${people.map(p => `<span class="chip">${esc(p)}</span>`).join(' ')}</p>` : ''}
  <div class="sec"><span class="k">Queues on this phone</span>
   <div class="tog" style="margin-top:6px">${queues.map(x => `<button type="button" data-q="${esc(x.id)}" aria-pressed="${x.id === cur?.id}">${esc(x.name)}</button>`).join('')}</div>
   <form id="f-join" class="row"><label for="join-pass">Open another queue with its passcode</label><input id="join-pass" type="password" autocomplete="off" placeholder="Passcode"><button type="submit" style="justify-self:start">Open queue</button></form></div>
  <div class="row"><span class="k">Invite someone to ${esc(cur?.name || 'this queue')}</span><button type="button" id="copylink">Copy the app link</button><span class="sample">Then text them this queue's passcode. They'll only see this queue.</span></div>
  <form id="f-me" class="sec"><div class="row"><label for="me-name">Your name</label><input id="me-name" maxlength="40" value="${esc(me)}"></div><button type="submit">Save name</button>
  <p class="sample">Changing your name starts fresh votes under the new name.</p></form>
  <div class="acts"><button class="ghost" id="signout">Leave ${esc(cur?.name || 'queue')} on this phone</button><button class="ghost" data-close>Close</button></div></div>`); }

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  if (e.target === $('#ov')) { closeSheet(); return; }
  const b = e.target.closest('button,[data-open],[data-q]'); if (!b) return; const d = b.dataset;
  if (b.id === 'add') return picker();
  if (b.id === 'manual') { const q = $('#s-q') ? $('#s-q').value.trim() : ''; editor(null); if (q && !TM.ytId(q)) $('#f-title').value = q; return; }
  if (d.pick) { const [t, i] = d.pick.split(':'); return pick(t === 'tv' ? 'tv' : 'movie', Number(i)); }
  if (b.id === 'crew') return crew();
  if (b.id === 'signout') return signOut();
  if (d.q) { e.preventDefault(); if (!cur || d.q !== cur.id) switchTo(d.q); else if ($('#ov').classList.contains('on')) closeSheet(); return; }
  if (b.id === 'copylink') { try { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Link copied'); } catch { toast(location.origin + location.pathname); } return; }
  if (b.id === 'summon' || 'summon' in d) return summon();
  if (d.open) return detail(d.open);
  if ('close' in d) return closeSheet();
  if (d.svc) { const i = form.where.indexOf(d.svc); i < 0 ? form.where.push(d.svc) : form.where.splice(i, 1); b.setAttribute('aria-pressed', i < 0); return; }
  if (d.tonight) { await write('dq_set_tonight', { movie: d.tonight }, 'Pinned for tonight'); if (openId) closeSheet(); return; }
  if ('untonight' in d) { const id = openId; await write('dq_set_tonight', { movie: null }, 'Unpinned'); detail(id); return; }
  if (d.watched) { if (d.watched === tonightId) await rpc('dq_set_tonight', { movie: null }).catch(() => {});
    await write('dq_save_movie', { m: { id: d.watched, status: 'watched', watched_at: today() } }, 'Logged. Now give your verdict.'); detail(d.watched); return; }
  const id = openId; if (!id) return; const m = movies.find(x => x.id === id); if (!m) return;
  if (d.vote) { const cur = ((m.r || {})[me] || {})[d.vote]; await write('dq_react', { movie: id, person: me, ['p_' + d.vote]: cur === d.val ? '' : d.val }); detail(id); return; }
  if (b.id === 'saverev') { await write('dq_react', { movie: id, person: me, p_review: $('#myrev').value.trim().slice(0, 2000) }, 'Take saved'); return; }
  if (d.st) { const u = { status: d.st }; if (d.st === 'watched' && id === tonightId) await rpc('dq_set_tonight', { movie: null }).catch(() => {}); if (d.st === 'watched' && !m.watched_at) u.watched_at = today(); await write('dq_save_movie', { m: { id, ...u } }, d.st === 'watched' ? 'Logged. Now give your verdict.' : 'Moved to Up next'); detail(id); return; }
  if ('edit' in d) return editor(m);
  if ('del' in d) { openSheet(`<h2>Delete “${esc(m.title)}”?</h2><p class="meta">This removes it and everyone's votes and takes. It can't be undone.</p><div class="acts"><button class="pri" data-delyes>Delete it</button><button data-back>Keep it</button></div>`); openId = id; return; }
  if ('back' in d) return detail(id);
  if ('delyes' in d) { if (await write('dq_delete_movie', { movie: id }, 'Deleted')) closeSheet(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'f') return save(e);
  if (e.target.id === 'f-join') { e.preventDefault(); const code = $('#join-pass').value.trim(); if (!code) return;
    try { const q = await join(code); if (!q) { toast("That passcode isn't right."); return; } toast('Opened ' + q.name); switchTo(q.id); } catch (err) { toast("Couldn't reach the queue: " + err.message); } return; }
  if (e.target.id === 'f-me') { e.preventDefault(); const n = $('#me-name').value.trim().slice(0, 40); if (!n) return;
    me = n; store.set('dq-name', me); $('#who').textContent = me; toast('Name saved'); render(); crew(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ov').classList.contains('on')) closeSheet(); if (e.key === 'Enter' && e.target.classList?.contains('card')) detail(e.target.dataset.open); });
document.addEventListener('input', e => { if (e.target.id === 's-q') { clearTimeout(searchT); const v = e.target.value; searchT = setTimeout(() => runSearch(v), TM.ytId(v) ? 0 : 350); } });
$('#q').addEventListener('input', e => { q = e.target.value; render(); });
$('#svc').addEventListener('change', e => { svc = e.target.value; render(); });
$('#svc').innerHTML += SVC.map(s => `<option>${esc(s)}</option>`).join('');
window.addEventListener('hashchange', setView);

/* ---------- start ---------- */
if (!CFG.SUPABASE_URL || /YOUR-/.test(CFG.SUPABASE_URL + CFG.SUPABASE_ANON_KEY)) {
  showGate('Almost there.', 'This copy of the app has no database yet. Fill in config.js with your Supabase URL and key (see README).');
  $('#f-pass').hidden = true;
} else {
  setView();
  if (pass && me) enter(); else showGate();
}
}
