// Movie lookups: TMDB (search, details, trailers, where to watch via JustWatch)
// and noembed (title of a pasted YouTube link). Exposes window.DQ_TMDB.
{
const KEY = (window.DREAD_CONFIG || {}).TMDB_KEY || '';
const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const REGION = 'US';
const okPath = p => typeof p === 'string' && /^\/[\w.-]+$/.test(p) ? p : '';

async function get(path, params = {}) {
  const u = new URL(API + path);
  u.searchParams.set('api_key', KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(r.status === 401 ? 'The movie search key is not valid.' : 'Movie search failed (' + r.status + ').');
  return r.json();
}

// Our service names, matched from TMDB/JustWatch provider names.
const SERVICE_MATCH = [
  [/netflix/i, 'Netflix'], [/hulu/i, 'Hulu'], [/^(hbo )?max\b|hbo max/i, 'HBO Max'],
  [/amazon prime video|prime video/i, 'Prime Video'], [/shudder/i, 'Shudder'], [/peacock/i, 'Peacock'],
  [/paramount/i, 'Paramount+'], [/disney/i, 'Disney+'], [/apple tv\+|apple tv plus/i, 'Apple TV+'],
  [/tubi/i, 'Tubi'], [/^youtube$|youtube premium/i, 'YouTube'],
];
const serviceOf = name => (SERVICE_MATCH.find(([re]) => re.test(name)) || [])[1] || '';

// Where each service's own search page is, so a button lands on the title there.
const SERVICE_SEARCH = {
  'Netflix': q => 'https://www.netflix.com/search?q=' + q,
  'Hulu': q => 'https://www.hulu.com/search?q=' + q,
  'HBO Max': q => 'https://play.hbomax.com/search?q=' + q,
  'Prime Video': q => 'https://www.amazon.com/s?i=instant-video&k=' + q,
  'Shudder': q => 'https://www.shudder.com/search?q=' + q,
  'Peacock': q => 'https://www.peacocktv.com/search?q=' + q,
  'Paramount+': q => 'https://www.paramountplus.com/search/?q=' + q,
  'Disney+': q => 'https://www.disneyplus.com/search?q=' + q,
  'Apple TV+': q => 'https://tv.apple.com/search?term=' + q,
  'Tubi': q => 'https://tubitv.com/search/' + q,
  'YouTube': q => 'https://www.youtube.com/results?search_query=' + q,
};
const serviceLink = (svc, title) => SERVICE_SEARCH[svc] ? SERVICE_SEARCH[svc](encodeURIComponent(title)) : '';

async function search(q) {
  const d = await get('/search/multi', { query: q, include_adult: 'false', language: 'en-US', page: '1' });
  return (d.results || []).filter(x => x.media_type === 'movie' || x.media_type === 'tv').slice(0, 12).map(x => ({
    id: x.id, type: x.media_type,
    title: x.title || x.name || '',
    year: String(x.release_date || x.first_air_date || '').slice(0, 4),
    poster: okPath(x.poster_path),
    overview: x.overview || '',
    horror: (x.genre_ids || []).includes(27) || (x.genre_ids || []).includes(9648) || (x.genre_ids || []).includes(10765),
  }));
}

function providersFrom(wp) {
  const us = (wp && wp.results && wp.results[REGION]) || {};
  const list = k => (us[k] || []).map(p => ({ name: p.provider_name, logo: okPath(p.logo_path) }));
  return { link: typeof us.link === 'string' && us.link.startsWith('https://') ? us.link : '',
           stream: [...list('flatrate'), ...list('free'), ...list('ads')], rent: list('rent'), buy: list('buy') };
}

// Everything we auto-fill for one title.
async function details(type, id) {
  const d = await get(`/${type}/${id}`, { append_to_response: 'videos,watch/providers,external_ids', language: 'en-US' });
  const vids = ((d.videos && d.videos.results) || []).filter(v => v.site === 'YouTube' && /^[\w-]{6,20}$/.test(v.key));
  const pick = vids.find(v => v.type === 'Trailer' && v.official) || vids.find(v => v.type === 'Trailer') || vids.find(v => v.type === 'Teaser') || vids[0];
  const prov = providersFrom(d['watch/providers']);
  const where = [...new Set(prov.stream.map(p => serviceOf(p.name)).filter(Boolean))];
  if (prov.rent.length || prov.buy.length) where.push('Rent / buy');
  const imdb = (d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || '');
  const runtime = d.runtime || (d.episode_run_time && d.episode_run_time[0]) || 0;
  return {
    title: d.title || d.name || '',
    year: String(d.release_date || d.first_air_date || '').slice(0, 4),
    kind: type === 'tv' ? 'Series' : (runtime && runtime < 45 ? 'Short' : 'Feature'),
    trailer: pick ? 'https://www.youtube.com/watch?v=' + pick.key : '',
    rating: d.vote_count > 20 ? 'TMDB ' + Number(d.vote_average).toFixed(1) : '',
    where_to: where,
    providers: prov,
    meta: {
      tmdb: { id: Number(id), type },
      poster: okPath(d.poster_path),
      overview: String(d.overview || '').slice(0, 1200),
      runtime: Number(runtime) || 0,
      seasons: d.number_of_seasons || 0,
      genres: (d.genres || []).map(g => g.name).slice(0, 4),
      imdb: /^tt\d+$/.test(imdb) ? imdb : '',
      homepage: typeof d.homepage === 'string' && d.homepage.startsWith('https://') ? d.homepage : '',
    },
  };
}

async function providers(type, id) { return providersFrom(await get(`/${type}/${id}/watch/providers`)); }

// A pasted YouTube link: fill the title from noembed (no key needed).
const ytId = u => { const m = String(u).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,20})/); return m ? m[1] : ''; };
async function youtube(url) {
  const id = ytId(url); if (!id) return null;
  const clean = 'https://www.youtube.com/watch?v=' + id;
  let title = '', author = '';
  try { const r = await fetch('https://noembed.com/embed?url=' + encodeURIComponent(clean)); const j = await r.json(); title = j.title || ''; author = j.author_name || ''; } catch {}
  return { title: title || 'YouTube video', year: '', kind: 'Short', trailer: clean, rating: '',
           where_to: ['YouTube'], from_who: '', meta: { youtube: id, channel: String(author).slice(0, 80) } };
}

window.DQ_TMDB = {
  enabled: !!KEY, search, details, providers, youtube, ytId, serviceLink, serviceOf,
  img: (path, size) => okPath(path) ? IMG + size + path : '',
  ytThumb: id => /^[\w-]{6,20}$/.test(id || '') ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '',
  tmdbUrl: t => t && t.id ? `https://www.themoviedb.org/${t.type === 'tv' ? 'tv' : 'movie'}/${Number(t.id)}` : '',
};
}
