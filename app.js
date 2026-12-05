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

let sb = null, me = null, member = null, isAdmin = false;
let movies = [], members = [], tonightId = null, view = 'queue', q = '', svc = '', loaded = false, openId = null, form = null, started = false;

const toast = m => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 3200); };
const nameOf = id => { if (id === me) return 'You'; const m = members.find(x => x.user_id === id); return ((m && (m.name || m.email.split('@')[0])) || 'Someone').split(' ')[0]; };
const hue = s => { let h = 0; for (const c of String(s)) h = (h*31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const PAL = [["#5c0b12","#14080a"],["#1e3a2e","#0a0f0c"],["#3b2350","#0e0812"],["#4a3410","#120d06"],["#123445","#070d11"],["#5a1f3a","#12070c"]];
const poster = m => { const p = PAL[hue(m.title) % PAL.length]; const L = (String(m.title || '?').replace(/^(the|a|an)\s+/i,'').trim()[0] || '?').toUpperCase();
  return `<div class="poster" style="background:radial-gradient(90% 70% at 30% 20%,${p[0]},${p[1]})" aria-hidden="true">${esc(L)}<small>${esc(m.kind || 'Feature')}</small></div>`; };
const chips = m => (m.where || []).map(s => `<span class="chip${s === 'Rent / buy' ? ' rent' : ''}">${esc(s)}${s === 'Rent / buy' && m.price ? ' · ' + esc(m.price) : ''}</span>`).join('');
const score = m => Object.values(m.r || {}).reduce((a, r) => a + ({in:2, maybe:1, out:-3}[r.pre] || 0), 0);
const votes = (m, post) => { const e = Object.entries(m.r || {}).filter(([,r]) => post ? r.post : r.pre);
  return e.length ? `<div class="votes">${e.map(([id,r]) => { const v = post ? r.post : r.pre; return `<span class="v"><b>${esc(nameOf(id))}</b> <span class="v-${esc(v)}">${esc((post ? POST : PRE)[v] || '')}</span></span>`; }).join('')}</div>` : ''; };
const research = m => { const t = encodeURIComponent(m.title + (m.year ? ' ' + m.year : '')); return `<div class="links">
  <a href="https://www.justwatch.com/us/search?q=${t}" target="_blank" rel="noopener">Where to stream</a>
  <a href="https://www.rottentomatoes.com/search?search=${t}" target="_blank" rel="noopener">Rotten Tomatoes</a>
  <a href="https://letterboxd.com/search/${t}/" target="_blank" rel="noopener">Letterboxd</a>
  <a href="https://www.imdb.com/find/?q=${t}" target="_blank" rel="noopener">IMDb</a>
  <a href="https://www.youtube.com/results?search_query=${t}%20trailer" target="_blank" rel="noopener">Find trailer</a></div>`; };
const canChange = m => isAdmin || m.added_by === me;

/* ---------- sign-in ---------- */
function showGate(msg, note) {
  $('#app').hidden = true; $('#add').hidden = true; $('#gate').hidden = false;
  if (msg) $('#gate-msg').textContent = msg;
  $('#gate-note').textContent = note || '';
}
let pendingEmail = '';
$('#f-email').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim().toLowerCase(); if (!email) return;
  const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Sending…';
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } });
  b.disabled = false; b.textContent = 'Send my sign-in link';
  if (error) { $('#gate-note').textContent = 'Could not send the email: ' + error.message; return; }
  pendingEmail = email;
  $('#f-email').hidden = true; $('#f-code').hidden = false;
  $('#gate-msg').textContent = `Check ${email} and tap the link. Open it on this phone, in the same browser.`;
  $('#gate-note').textContent = "Nothing after a minute? Look in spam. Links expire after an hour.";
});
$('#f-code').addEventListener('submit', async e => {
  e.preventDefault();
  const token = $('#code').value.replace(/\s/g, ''); if (!token) return;
  const { error } = await sb.auth.verifyOtp({ email: pendingEmail, token, type: 'email' });
  if (error) $('#gate-note').textContent = 'That code did not work: ' + error.message;
});
$('#restart').addEventListener('click', () => { $('#f-code').hidden = true; $('#f-email').hidden = false; $('#gate-note').textContent = ''; });

async function enter(session) {
  me = session.user.id;
  const { data, error } = await sb.rpc('claim_membership', { display_name: null });
  if (error || !data || !data.email) {
    showGate("You're signed in, but this email isn't on the guest list yet.", `Signed in as ${session.user.email}. Ask John or Carrie to add this email under Crew, then reload.`);
    $('#f-email').hidden = true; $('#f-code').hidden = true;
    if (!$('#gate-out')) { const b = document.createElement('button'); b.id = 'gate-out'; b.textContent = 'Sign out'; b.onclick = signOut; $('#gate').append(b); }
    return;
  }
  member = data; isAdmin = data.role === 'admin';
  $('#gate').hidden = true; $('#app').hidden = false; $('#add').hidden = false;
  $('#who').textContent = data.name ? data.name.split(' ')[0] : session.user.email;
  if (!started) { started = true; await loadAll(); subscribe(); }
}
async function signOut() { await sb.auth.signOut(); location.hash = ''; location.reload(); }

/* ---------- data ---------- */
async function loadAll() {
  const [mv, rx, st, mb] = await Promise.all([
    sb.from('movies').select('*'),
    sb.from('reactions').select('movie_id,user_id,pre,post,review'),
    sb.from('app_state').select('tonight').eq('id', 1).maybeSingle(),
    sb.from('members').select('email,user_id,name,role,added_at').order('added_at'),
  ]);
  if (mv.error) { $('#status').textContent = "Couldn't load the queue. Pull to refresh or reopen the app."; return; }
  const r = {};
  for (const x of rx.data || []) (r[x.movie_id] ||= {})[x.user_id] = { pre: x.pre, post: x.post, review: x.review };
  movies = mv.data.map(m => ({ ...m, where: m.where_to || [], from: m.from_who, r: r[m.id] || {} }));
  tonightId = st.data ? st.data.tonight : null;
  members = mb.data || [];
  loaded = true; $('#status').textContent = '';
  render();
  if (openId && !form && $('#ov').classList.contains('on') && !document.activeElement?.matches('textarea') && !$('[data-delyes]') && !$('#crew-sheet')) detail(openId);
  if ($('#crew-sheet') && !document.activeElement?.matches('input')) crew();
}
let reloadT;
const reload = () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 250); };
function subscribe() {
  sb.channel('dread').on('postgres_changes', { event: '*', schema: 'public' }, reload).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
}
async function write(p, ok) {
  const { error } = await p;
  if (error) { toast("Couldn't save that. " + (/row-level|permission/i.test(error.message) ? "You don't have permission for that." : error.message)); return false; }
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
    ${m.notes ? `<div class="sec"><span class="k">Buzz and notes</span><p class="notes">${esc(m.notes)}</p></div>` : ''}
    <div class="sec"><span class="k">${w ? 'Your verdict' : 'Are you in?'}</span>
     <div class="tog" style="margin-top:6px">${Object.entries(w ? POST : PRE).map(([k,v]) => `<button data-vote="${w ? 'post' : 'pre'}" data-val="${k}" aria-pressed="${(w ? mine.post : mine.pre) === k}">${v}</button>`).join('')}</div>
     ${votes(m, w)}
     ${w ? `<div class="row"><label for="myrev">Your take</label><textarea id="myrev" maxlength="2000" placeholder="What got under your skin? What fell flat?">${esc(mine.review || '')}</textarea><button id="saverev" style="justify-self:start">Save take</button></div>` : ''}
     ${revs.map(([i,r]) => `<div class="rev"><span class="k">${esc(nameOf(i))}${r.post ? ' · ' + esc(POST[r.post] || '') : ''}</span>${esc(r.review)}</div>`).join('')}
    </div>
    <div class="sec"><span class="k">Research</span>${tr ? `<p><a class="btn pri" href="${esc(tr)}" target="_blank" rel="noopener">Watch trailer</a></p>` : ''}${research(m)}</div>
    <div class="acts">
     ${can ? `${m.status !== 'queue' ? `<button data-st="queue">${w ? 'Back to queue' : 'Add to queue'}</button>` : ''}${!w ? `<button class="pri" data-st="watched">We watched it</button>` : ''}` : ''}
     ${!w && m.id !== tonightId ? `<button data-tonight="${esc(m.id)}">Make it tonight's</button>` : ''}${m.id === tonightId ? `<button data-untonight>Unpin tonight</button>` : ''}
     ${can ? `<button data-edit>Edit</button><button class="ghost" data-del>Delete</button>` : ''}
     <button class="ghost" data-close>Close</button></div>`); }

function editor(m) { form = { where: [...(m?.where || [])] }; openId = m?.id || null; const st = m?.status || (isAdmin ? 'queue' : 'suggested');
  openSheet(`<h2>${m ? 'Edit movie' : 'Add a movie'}</h2><form id="f">
  <div class="row"><label for="f-title">Title</label><input id="f-title" required maxlength="120" value="${esc(m?.title || '')}" placeholder="e.g. The Witch"></div>
  <div class="two"><div class="row"><label for="f-year">Year</label><input id="f-year" inputmode="numeric" maxlength="4" value="${esc(m?.year || '')}"></div>
   <div class="row"><label for="f-kind">Type</label><select id="f-kind">${KINDS.map(k => `<option${(m?.kind || 'Feature') === k ? ' selected' : ''}>${k}</option>`).join('')}</select></div></div>
  <div class="row"><span class="k">Where to watch</span><div class="tog">${SVC.map(s => `<button type="button" data-svc="${esc(s)}" aria-pressed="${form.where.includes(s)}">${esc(s)}</button>`).join('')}</div></div>
  <div class="row"><label for="f-price">Rent or buy price, if any</label><input id="f-price" maxlength="40" value="${esc(m?.price || '')}" placeholder="$5.99 rent on Apple"></div>
  <div class="row"><label for="f-trailer">Trailer or video link</label><input id="f-trailer" type="url" maxlength="500" value="${esc(m?.trailer || '')}" placeholder="https://youtube.com/…"></div>
  <div class="row"><label for="f-rating">Ratings</label><input id="f-rating" maxlength="80" value="${esc(m?.rating || '')}" placeholder="RT 91% · IMDb 7.3 · Letterboxd 3.8"></div>
  <div class="two"><div class="row"><label for="f-from">Suggested by</label><input id="f-from" maxlength="60" value="${esc(m?.from || '')}" placeholder="Dana, a podcast, Reddit"></div>
   <div class="row"><label for="f-status">List</label><select id="f-status">${[['queue','Up next'],['suggested','Suggestions'],['watched','Watched']].map(([k,v]) => `<option value="${k}"${st === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
  <div class="row"><label for="f-notes">Buzz and notes</label><textarea id="f-notes" maxlength="2000" placeholder="Why it's on the list, review snippets, content warnings…">${esc(m?.notes || '')}</textarea></div>
  <div class="acts"><button class="pri" type="submit">${m ? 'Save changes' : 'Add to the list'}</button><button type="button" class="ghost" data-close>Cancel</button></div></form>`);
  $('#f-title').focus(); }

async function save(e) { e.preventDefault(); const v = id => $('#' + id).value.trim(); const title = v('f-title'); if (!title) return;
  const trailer = v('f-trailer'); if (trailer && !okUrl(trailer)) { toast('Trailer link should start with https://'); return; }
  const data = { title, year: v('f-year').replace(/\D/g,'').slice(0,4), kind: v('f-kind'), where_to: form.where, price: v('f-price'), trailer, rating: v('f-rating'), from_who: v('f-from'), notes: v('f-notes'), status: v('f-status') };
  const id = openId;
  if (id) { const m = movies.find(x => x.id === id); if (data.status === 'watched' && !m.watched_at) data.watched_at = today();
    if (await write(sb.from('movies').update(data).eq('id', id), 'Saved')) detail(id); }
  else { if (data.status === 'watched') data.watched_at = today();
    if (await write(sb.from('movies').insert({ ...data, added_by: me }), 'Added ' + title)) { closeSheet(); if (data.status !== view) location.hash = data.status; } } }

function summon() { const pool = movies.filter(m => m.status === 'queue' && !Object.values(m.r || {}).some(r => r.pre === 'out'));
  if (!pool.length) { toast('Nothing in the queue that nobody vetoed.'); return; }
  const m = pool[Math.floor(Math.random() * pool.length)]; detail(m.id); toast('The queue has chosen: ' + m.title); }

/* ---------- crew (members) ---------- */
function crew() { openId = null; form = null;
  openSheet(`<div id="crew-sheet"><h2>The crew</h2><p class="meta">Everyone here can sign in with their email, add movies and vote. Admins can also edit anything and manage the crew.</p>
  ${members.map(m => `<div class="mrow"><div><b>${esc(m.name || m.email.split('@')[0])}</b>${m.user_id === me ? ' (you)' : ''}<span class="k">${esc(m.email)} · ${m.role === 'admin' ? 'Admin' : 'Friend'}${m.user_id ? '' : ' · not signed in yet'}</span></div>
    ${isAdmin && m.user_id !== me ? `<button class="ghost" data-rm="${esc(m.email)}">Remove</button>` : ''}</div>`).join('')}
  ${isAdmin ? `<form id="f-inv" class="sec"><span class="k">Add someone</span>
    <div class="two"><div class="row"><label for="i-name">Name</label><input id="i-name" maxlength="40" placeholder="Dana"></div>
    <div class="row"><label for="i-role">Role</label><select id="i-role"><option value="friend">Friend</option><option value="admin">Admin</option></select></div></div>
    <div class="row"><label for="i-email">Email</label><input id="i-email" type="email" required placeholder="dana@example.com"></div>
    <button class="pri" type="submit">Add to the crew</button>
    <p class="sample">Then send them this app's link. They sign in with that email, no password needed.</p></form>` : ''}
  <form id="f-me" class="sec"><div class="row"><label for="me-name">Your name</label><input id="me-name" maxlength="40" value="${esc(member?.name || '')}"></div><button type="submit">Save name</button></form>
  <div class="acts"><button class="ghost" id="signout">Sign out</button><button class="ghost" data-close>Close</button></div></div>`); }

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  if (e.target === $('#ov')) { closeSheet(); return; }
  const b = e.target.closest('button,[data-open]'); if (!b) return; const d = b.dataset;
  if (b.id === 'add') return editor(null);
  if (b.id === 'crew') return crew();
  if (b.id === 'signout') return signOut();
  if (b.id === 'summon' || 'summon' in d) return summon();
  if (d.open) return detail(d.open);
  if ('close' in d) return closeSheet();
  if (d.svc) { const i = form.where.indexOf(d.svc); i < 0 ? form.where.push(d.svc) : form.where.splice(i, 1); b.setAttribute('aria-pressed', i < 0); return; }
  if (d.rm) { if (await write(sb.from('members').delete().eq('email', d.rm), 'Removed')) crew(); return; }
  if (d.tonight) { await write(sb.from('app_state').update({ tonight: d.tonight }).eq('id', 1), 'Pinned for tonight'); if (openId) closeSheet(); return; }
  if ('untonight' in d) { const id = openId; await write(sb.from('app_state').update({ tonight: null }).eq('id', 1), 'Unpinned'); detail(id); return; }
  if (d.watched) { if (d.watched === tonightId) await sb.from('app_state').update({ tonight: null }).eq('id', 1);
    await write(sb.from('movies').update({ status: 'watched', watched_at: today() }).eq('id', d.watched), 'Logged. Now give your verdict.'); detail(d.watched); return; }
  const id = openId; if (!id) return; const m = movies.find(x => x.id === id); if (!m) return;
  if (d.vote) { const cur = ((m.r || {})[me] || {})[d.vote]; await write(sb.from('reactions').upsert({ movie_id: id, user_id: me, [d.vote]: cur === d.val ? '' : d.val, updated_at: new Date().toISOString() }, { onConflict: 'movie_id,user_id' })); detail(id); return; }
  if (b.id === 'saverev') { await write(sb.from('reactions').upsert({ movie_id: id, user_id: me, review: $('#myrev').value.trim().slice(0, 2000), updated_at: new Date().toISOString() }, { onConflict: 'movie_id,user_id' }), 'Take saved'); return; }
  if (d.st) { const u = { status: d.st }; if (d.st === 'watched' && id === tonightId) await sb.from('app_state').update({ tonight: null }).eq('id', 1); if (d.st === 'watched' && !m.watched_at) u.watched_at = today(); await write(sb.from('movies').update(u).eq('id', id), d.st === 'watched' ? 'Logged. Now give your verdict.' : 'Moved to Up next'); detail(id); return; }
  if ('edit' in d) return editor(m);
  if ('del' in d) { openSheet(`<h2>Delete “${esc(m.title)}”?</h2><p class="meta">This removes it and everyone's votes and takes. It can't be undone.</p><div class="acts"><button class="pri" data-delyes>Delete it</button><button data-back>Keep it</button></div>`); openId = id; return; }
  if ('back' in d) return detail(id);
  if ('delyes' in d) { if (await write(sb.from('movies').delete().eq('id', id), 'Deleted')) closeSheet(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'f') return save(e);
  if (e.target.id === 'f-inv') { e.preventDefault(); const email = $('#i-email').value.trim().toLowerCase(); if (!email) return;
    if (await write(sb.from('members').upsert({ email, name: $('#i-name').value.trim(), role: $('#i-role').value }), 'Added ' + email)) crew(); }
  if (e.target.id === 'f-me') { e.preventDefault(); const { data, error } = await sb.rpc('claim_membership', { display_name: $('#me-name').value.trim() });
    if (error) toast("Couldn't save your name."); else { member = data; $('#who').textContent = (data.name || '').split(' ')[0]; toast('Name saved'); await loadAll(); crew(); } }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ov').classList.contains('on')) closeSheet(); if (e.key === 'Enter' && e.target.classList?.contains('card')) detail(e.target.dataset.open); });
$('#q').addEventListener('input', e => { q = e.target.value; render(); });
$('#svc').addEventListener('change', e => { svc = e.target.value; render(); });
$('#svc').innerHTML += SVC.map(s => `<option>${esc(s)}</option>`).join('');
window.addEventListener('hashchange', setView);

/* ---------- start ---------- */
if (!window.supabase || !CFG.SUPABASE_URL || /YOUR-/.test(CFG.SUPABASE_URL + CFG.SUPABASE_ANON_KEY)) {
  showGate('Almost there.', 'This copy of the app has no database yet. Fill in config.js with your Supabase URL and key (see README).');
  $('#f-email').hidden = true;
} else {
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((evt, session) => {
    if (session) setTimeout(() => enter(session), 0);
    else if (evt === 'SIGNED_OUT' || evt === 'INITIAL_SESSION') showGate();
  });
  setView();
}
}
