// app.js : state, routing, filters, the story, the explorer views and the dossier.
// Everything here is driven by data/schema.json. A new field there appears in the filters,
// colour-by, table, compare and charts without touching this file.
import { D, NOW, BANDS, load, vals, numv, raw, labelOf, colorOf, recColor, fmtDate, fmtNum, fmtLight, dateNum, shared, similar, peopleOf, KIND_ORDER, KIND_LABEL } from './data.js';
import { Dial } from './dial.js';
import { esc, glyph, renderTimeline, renderAnalyze, renderThreads } from './charts.js';

const $ = (s, el = document) => el.querySelector(s);
const VIEWS = [['dial', 'Dial'], ['solar', 'Solar System'], ['index', 'Index'], ['table', 'Table'], ['timeline', 'Timeline'], ['analyze', 'Analyze'], ['threads', 'Threads'], ['compare', 'Compare'], ['sources', 'Sources']];
const S = {
  view: 'story', q: '', f: {}, y0: null, y1: null, colorBy: 'cat', spot: null,
  isort: 'year', sort: { key: 'year', dir: 1 }, compare: [], sel: null,
  an: { x: 'mass', y: 'years', xb: 'low', yb: 'high', pareto: true, rows: 'decade', cols: 'outcome', measure: 'count' },
  th: { key: 'people', min: 1 }, thOpen: null, body: null, tl: { group: 'cat' }, open: { cat: true, outcome: true, alive: true }, more: {}, pick: '',
};
const HOME_K = 3.0;
let dial = null, cache = null, lastView = 'dial', chapterNow = -2;

// ---------- filtering ----------
function pass(r, skip) {
  if (S.q) { const terms = S.q.toLowerCase().split(/\s+/).filter(Boolean); if (!terms.every(t => r._search.includes(t))) return false; }
  if (S.y0 != null && (r._t0 == null || r._t0 < S.y0)) return false;
  if (S.y1 != null && (r._t0 == null || r._t0 >= S.y1 + 1)) return false;
  for (const k in S.f) { if (k === skip) continue; const set = S.f[k]; if (!set.size) continue; if (!vals(r, k).some(v => set.has(v))) return false; }
  return true;
}
function filtered() { return cache || (cache = D.missions.filter(r => pass(r)).sort((a, b) => (a._t0 ?? 9999) - (b._t0 ?? 9999))); }
function nFilters() { return Object.values(S.f).reduce((n, s) => n + s.size, 0) + (S.q ? 1 : 0) + (S.y0 != null || S.y1 != null ? 1 : 0); }
function toggle(key, v, only) {
  cache = null;
  const set = S.f[key] || (S.f[key] = new Set());
  if (only) { set.clear(); set.add(v); } else if (set.has(v)) set.delete(v); else set.add(v);
  if (!set.size) delete S.f[key];
}
function clearAll() { cache = null; S.f = {}; S.q = ''; S.y0 = S.y1 = null; S.spot = null; const i = $('#q'); if (i) i.value = ''; }

const chip = r => `<button class="chip" data-id="${r.id}" style="--c:${recColor(r, S.colorBy)}"><i></i>${esc(short(r.name, 44))}${r._t0 != null ? ` <small>${Math.floor(r._t0)}</small>` : ''}</button>`;
const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const ctx = { S, filtered, chip };
const thumb = (r, w, h) => (r.img ? `<img src="${esc(r.img)}" alt="" loading="lazy">` : glyph(r, recColor(r, 'cat'), w, h));
const is3d = v => v === 'dial' || v === 'solar';
const piLine = r => { const p = peopleOf(r, 'pi'); return p.length ? 'PI ' + p.slice(0, 2).map(x => x.name).join(', ') : ''; };
const tipOf = r => `<b>${esc(r.name)}</b><small>${esc([fmtDate(r.launch), r.type, r.status].filter(Boolean).join(' · '))}</small>${piLine(r) ? `<small>${esc(piLine(r))}</small>` : ''}<small class="hint">Click to open</small>`;

// ---------- routing ----------
function route() {
  let h = location.hash.replace(/^#/, '') || 'story';
  const m = /^m-([A-Za-z0-9]+)$/.exec(h);
  if (m && D.byId.has(m[1])) { if (S.view === 'story' && $('#story').innerHTML === '') setView('story'); openDossier(m[1]); return; }
  if (h !== 'story' && !VIEWS.some(v => v[0] === h)) h = 'story';
  closeDossier(true);
  setView(h);
}
function setView(v) {
  const was = S.view; S.view = v;
  const story = v === 'story';
  document.body.dataset.mode = story ? 'story' : 'explore';
  document.body.dataset.view = v;
  document.body.classList.remove('rail-open');
  $('#story').hidden = !story; $('#explore').hidden = story;
  if (!story) lastView = v;
  $('#nav').innerHTML = `<a href="#story"${story ? ' aria-current="true"' : ''}>Story</a><span class="sep"></span>` + VIEWS.map(([k, l]) => `${k === 'sources' ? '<span class="sep"></span>' : ''}<a href="#${k}"${k === v ? ' aria-current="true"' : ''}>${l}</a>`).join('');
  if (dial) {
    dial.stop();
    dial.setScene(v === 'solar' ? 'solar' : 'dial');
    dial.setInteractive(is3d(v));
    dial.setActive(story || is3d(v));
    if (story) { chapterNow = -2; storyFocus(currentChapter()); }
    else if (v === 'solar') { document.body.classList.remove('legend-on'); if (was !== 'solar') { S.body = null; dial.home(0); } dial.setOffset(innerWidth > 860 ? 0.1 : 0, -0.02); styleDial(); }
    else { document.body.classList.remove('legend-on'); dial.setSweep(NOW + 9, was !== 'story'); if (v === 'dial' || was === 'story') { dial.home(HOME_K); dial.setOffset(innerWidth > 860 ? 0.09 : 0, -0.05); } styleDial(); }
  }
  if (story) { if (!$('#story').innerHTML) renderStory(); }
  else { renderFacets(); renderBar(); renderView(); $('#view').scrollTop = 0; }
}
function update(what) {
  cache = null;
  if (S.view === 'story') return;
  if (what !== 'view') renderFacets();
  renderBar(); renderView(); styleDial();
}
function styleDial() {
  if (!dial) return;
  const all = nFilters() === 0, list = filtered();
  dial.style(r => recColor(r, S.colorBy), all ? null : new Set(list.map(r => r.id)), S.spot ? new Set([S.spot]) : null);
}

// ---------- story ----------
function chapterRecs(c) {
  return D.missions.filter(r => r._t0 != null && r._t0 >= c.from && r._t0 < c.to && (!c.filter || Object.entries(c.filter).every(([k, vs]) => vals(r, k).some(v => vs.includes(v)))));
}
function renderStory() {
  const M = D.missions, alive = M.filter(r => vals(r, 'alive')[0] === 'Alive').length;
  const nsrc = new Set(M.flatMap(r => (r.sources || []).map(s => s.url))).size, ncorr = D.audit?.corrections?.length || 0;
  const reach = new Set(M.map(r => r._band)).size;
  let h = `<section class="hero" data-ch="-1">
    <h1>Ninety years <em>of leaving home.</em></h1>
    <p class="lede">Everything the Jet Propulsion Laboratory has built, flown or helped fly, from a rocket motor sputtering in a dry riverbed in 1936 to rovers on Mars and machines sailing between the stars, drawn on <b>one dial</b>. Around the dial is time. Outward is distance, measured by how long a beam of light takes to cross it.</p>
    <div class="statrow"><div class="stat"><b>${M.length}</b><span>records, 1936 to 2026</span></div><div class="stat"><b>${alive}</b><span>alive in December 2026</span></div><div class="stat"><b>${reach}</b><span>rings reached</span></div><div class="stat"><b>${nsrc}</b><span>sources cited</span></div></div>
    <div class="cta"><button class="btn primary" data-act="scroll">Read the story</button><a class="btn" href="#dial">Open the explorer</a><a class="btn" href="#solar">See the Solar System</a></div>
  </section>
  <section class="howto" data-ch="-0.5"><h2>How to read the dial</h2><dl>
    <dt>Angle</dt><dd>Time. One turn of the dial runs from 1934 to 2035. The gold spoke is today, 16 December 2026.</dd>
    <dt>Ring</dt><dd>Destination, ordered by its closest approach to Earth and labelled with the one-way light-time: ${esc(fmtLight(BANDS.find(b => b.k === 'moon').au))} to the Moon, ${esc(fmtLight(BANDS.find(b => b.k === 'mars').au))} to Mars at its nearest, ${esc(fmtLight(BANDS.find(b => b.k === 'saturn').au))} to Saturn.</dd>
    <dt>Line</dt><dd>One record. It leaves the ground at launch, climbs to its ring and runs until the mission ends. Point at any line to see what it is, and click it to open the mission. <span class="keyline dash"></span>Dashed lines were cancelled or have not flown yet.</dd>
    <dt>End mark</dt><dd>A bright point is still alive. A red cross is a failure. A hollow ring is planned.</dd>
    <dt>Colour</dt><dd>${D.fieldBy.get('cat') ? Object.entries(D.fieldBy.get('cat').labels).map(([k, l]) => `<span style="color:${colorOf('cat', k)}">${esc(l)}</span>`).join(', ') : ''}.</dd>
  </dl></section>`;
  D.story.forEach((c, i) => {
    const recs = chapterRecs(c), fail = recs.filter(r => r.outcome === 'Failure').length, live = recs.filter(r => vals(r, 'alive')[0] === 'Alive').length;
    const ids = (c.ids || []).map(id => D.byId.get(id)).filter(Boolean), shots = ids.filter(r => r.img).slice(0, 2);
    h += `<section class="chapter" data-ch="${i}"><div class="card">
      <div class="no">${String(i + 1).padStart(2, '0')}</div><p class="eyebrow">${esc(c.kicker)}</p><h2>${esc(c.title)}</h2>
      ${c.body.map(p => `<p>${esc(p)}</p>`).join('')}
      <div class="tally"><span><b>${recs.length}</b>records begin here</span>${fail ? `<span class="bad"><b>${fail}</b>failed</span>` : ''}${live ? `<span class="live"><b>${live}</b>still alive</span>` : ''}</div>
      <div class="chips">${ids.map(chip).join('')}</div>
      ${shots.length ? `<div class="shots">${shots.map(r => `<figure data-id="${r.id}"><img src="${esc(r.img)}" alt="${esc(D.credits[r.id]?.title || r.name)}" loading="lazy"><figcaption>${esc(short(r.name, 34))} · ${esc(D.credits[r.id]?.credit || 'NASA')}</figcaption></figure>`).join('')}</div>` : ''}
    </div></section>`;
  });
  h += `<section class="outro" data-ch="99"><p class="eyebrow">The whole record</p><h2>Now take it apart.</h2>
    <p>The story is one path through ${M.length} records. The explorer lets you chart your own: fly through the Solar System to see where each mission went, filter by any vector, recolour the dial, set two quantities against each other and find the frontier, follow a person or a component from mission to mission, or put two spacecraft side by side.</p>
    <div class="cta">${VIEWS.map(([k, l], i) => `<a class="btn${i ? '' : ' primary'}" href="#${k}">${l}</a>`).join('')}</div>
    <div class="colophon"><p>This is an independent project. It is not affiliated with, endorsed by or produced by NASA, the Jet Propulsion Laboratory or Caltech. Data as of 16 December 2026: a catalog compiled by the site's author and checked against public sources, which are listed under <a href="#sources">Sources</a> and in each dossier. Pictures come from the NASA Image and Video Library and Wikimedia Commons and are credited individually. The Solar System view is a schematic: distances are compressed and planets are drawn larger than life.</p>
    <p>Typefaces: Archivo, Newsreader and Martian Mono. 3D drawn with three.js. Earth and Moon textures from NASA imagery.</p></div></section>`;
  h += '<button id="cue" data-act="next" aria-label="Scroll down to continue the story"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg><span>Scroll</span></button>';
  const el = $('#story'); el.innerHTML = h;
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) storyFocus(+e.target.dataset.ch); }, { rootMargin: '-45% 0px -45% 0px' });
  el.querySelectorAll('[data-ch]').forEach(s => io.observe(s));
}
function currentChapter() {
  const mid = innerHeight / 2; let best = -1;
  document.querySelectorAll('#story [data-ch]').forEach(s => { const b = s.getBoundingClientRect(); if (b.top <= mid && b.bottom >= mid) best = +s.dataset.ch; });
  return best;
}
function storyFocus(i) {
  if (!dial || S.view !== 'story' || i === chapterNow) return;
  chapterNow = i;
  const wide = innerWidth > 860;
  dial.setOffset(wide ? 0.2 : 0, wide ? 0 : -0.12);
  const col = r => recColor(r, 'cat');
  document.body.classList.toggle('legend-on', i === -0.5 || i === 99);
  document.body.classList.toggle('cue-off', i === 99);
  if (i < 0 || i === 99) { dial.focusYears(null, null, { dist: i === -0.5 ? 2.2 : 2.55, pol: i === -0.5 ? 0.6 : 0.86, az: 0 }); dial.setSweep(NOW + 9); dial.style(col, null, null); return; }
  const c = D.story[i]; if (!c) return;
  dial.focusYears(c.from, c.to, { r: c.r, dist: c.dist, pol: c.pol });
  dial.setSweep(c.sweep || c.to);
  dial.style(col, null, new Set([...chapterRecs(c).map(r => r.id), ...(c.ids || [])]));
}

// ---------- explorer: rail ----------
function renderRail() {
  $('#rail').innerHTML = `<div class="search"><input id="q" type="search" placeholder="Search names, instruments, people…" aria-label="Search all records" autocomplete="off"></div><div id="facets"></div>`;
}
function renderFacets() {
  const groups = [];
  for (const f of D.fields.filter(f => f.facet)) { let g = groups.find(g => g[0] === (f.group || 'Other')); if (!g) groups.push(g = [f.group || 'Other', []]); g[1].push(f); }
  let h = `<div class="railhead"><span class="mono" style="color:var(--dim);font-size:9px;letter-spacing:.1em;text-transform:uppercase">Filters</span>${nFilters() ? '<button data-act="clear">Clear all</button>' : ''}</div>
  <div class="group">When</div><div class="yr"><input type="number" class="num" id="y0" min="1936" max="2035" placeholder="1936" value="${S.y0 ?? ''}" aria-label="From year"><span>to</span><input type="number" class="num" id="y1" min="1936" max="2035" placeholder="2035" value="${S.y1 ?? ''}" aria-label="To year"></div>`;
  for (const [g, fs] of groups) {
    if (g !== 'When') h += `<div class="group">${esc(g)}</div>`;
    for (const f of fs) {
      const cnt = new Map(); for (const r of D.missions) if (pass(r, f.key)) for (const v of vals(r, f.key)) cnt.set(v, (cnt.get(v) || 0) + 1);
      const sel = S.f[f.key] || new Set(), dom = D.domain(f.key);
      const ordered = f.order || f.key === 'decade' ? dom : [...dom].sort((a, b) => (sel.has(b) - sel.has(a)) || (cnt.get(b) || 0) - (cnt.get(a) || 0));
      const lim = S.more[f.key] ? 999 : 7, shown = ordered.slice(0, Math.max(lim, 0));
      h += `<details class="facet" data-facet="${f.key}"${S.open[f.key] || sel.size ? ' open' : ''}><summary>${esc(f.label)}${sel.size ? `<em>${sel.size}</em>` : ''}</summary>` +
        shown.map(v => { const n = cnt.get(v) || 0, on = sel.has(v); return `<button class="fv${n || on ? '' : ' zero'}" aria-pressed="${on}" data-fv="${esc(f.key)}|${esc(v)}"><i></i><span title="${esc(labelOf(f.key, v))}">${esc(labelOf(f.key, v))}</span><b>${n}</b></button>`; }).join('') +
        (ordered.length > 7 ? `<button class="more" data-more="${f.key}">${S.more[f.key] ? 'Show fewer' : `Show all ${ordered.length}`}</button>` : '') + '</details>';
    }
  }
  $('#facets').innerHTML = h;
}

// ---------- explorer: bar ----------
function renderBar() {
  const n = filtered().length, chips = [];
  if (S.q) chips.push(`<span class="fchip"><small>Search</small>${esc(S.q)}<button data-rm="q|" aria-label="Remove search">×</button></span>`);
  if (S.y0 != null || S.y1 != null) chips.push(`<span class="fchip"><small>Years</small>${S.y0 ?? 1936} to ${S.y1 ?? 2035}<button data-rm="yr|" aria-label="Remove year range">×</button></span>`);
  for (const k in S.f) for (const v of S.f[k]) chips.push(`<span class="fchip"><small>${esc(D.fieldBy.get(k)?.label || k)}</small>${esc(short(labelOf(k, v), 40))}<button data-rm="${esc(k)}|${esc(v)}" aria-label="Remove filter">×</button></span>`);
  if (S.spot && D.byId.has(S.spot)) chips.push(`<span class="fchip"><small>Spotlight</small>${esc(short(D.byId.get(S.spot).name, 30))}<button data-rm="spot|" aria-label="Remove spotlight">×</button></span>`);
  const cf = D.fields.filter(f => f.color);
  let extra = '';
  if (S.view === 'index') extra = `<label class="ctl">Sort <select data-set="isort">${[['year', 'Oldest first'], ['-year', 'Newest first'], ['name', 'Name'], ['-years', 'Longest lived'], ['-mass', 'Heaviest'], ['-lightMin', 'Farthest']].map(([k, l]) => `<option value="${k}"${S.isort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  $('#bar').innerHTML = `<button class="btn small railbtn" data-act="rail">Filters${nFilters() ? ' (' + nFilters() + ')' : ''}</button><span class="count">${n}<small>of ${D.missions.length} records</small></span><div class="fchips">${chips.join('')}</div><span class="grow"></span>${extra}
    ${['sources', 'compare'].includes(S.view) ? '' : `<label class="ctl">Colour by <select data-set="colorBy">${cf.map(f => `<option value="${f.key}"${f.key === S.colorBy ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select></label>`}`;
}

// ---------- explorer: views ----------
function renderView() {
  const el = $('#view');
  const fn = { dial: viewDial, index: viewIndex, table: viewTable, solar: viewSolar, timeline: e => renderTimeline(e, ctx), analyze: e => renderAnalyze(e, ctx), threads: e => renderThreads(e, ctx), compare: viewCompare, sources: viewSources }[S.view];
  if (fn) fn(el);
}
const emptyMsg = '<div class="empty">Nothing matches these filters. <button class="btn small" data-act="clear">Clear all filters</button></div>';

function viewDial(el) {
  const list = filtered(), cnt = new Map();
  for (const r of list) { const v = vals(r, S.colorBy)[0]; if (v != null && r._dial) cnt.set(v, (cnt.get(v) || 0) + 1); }
  const dom = D.domain(S.colorBy).filter(v => cnt.has(v)).slice(0, 18), off = list.filter(r => !r._dial).length;
  el.innerHTML = `<div class="dialhud"><div class="legend"><h4>${esc(D.fieldBy.get(S.colorBy).label)}</h4>${dom.map(v => `<button class="li" data-fv="${esc(S.colorBy)}|${esc(v)}" style="--c:${colorOf(S.colorBy, v)}" title="Filter to this"><i></i>${esc(short(labelOf(S.colorBy, v), 34))}<b>${cnt.get(v)}</b></button>`).join('') || '<span class="li">No dated record matches.</span>'}</div>
    <div><button class="btn small primary" data-act="play">Play 90 years</button> <button class="btn small" data-act="home">Reset view</button></div></div>
  <div class="dialkey"><p><span class="sym">●</span>still alive &nbsp; <span class="sym">·</span>ended</p><p><span class="sym" style="color:var(--loss)">×</span>failure &nbsp; <span class="sym">○</span>planned</p><p><span class="keyline dash"></span>cancelled or not yet flown</p><p>Drag to turn and tilt. Right-drag, Shift-drag or two fingers to pan. Scroll or pinch to zoom. Point at a line to name it, click it for its dossier, click Earth to fly in, double-click to reset.${off ? ` ${off} undated record${off === 1 ? ' is' : 's are'} not on the dial.` : ''}</p></div>`;
}

function viewSolar(el) {
  const sol = dial.solar; if (!sol) { el.innerHTML = '<div class="empty">The 3D view is not available in this browser.</div>'; return; }
  const ids = new Set(filtered().map(r => r.id)), n = k => sol.by.get(k).filter(r => ids.has(r.id));
  const b = S.body && sol.byKey[S.body], list = b ? n(S.body) : [];
  el.innerHTML = `<div class="dialhud"><div class="legend"><h4>Where they went</h4>${sol.bodies.map(o => { const c = n(o.k).length; return `<button class="li${S.body === o.k ? ' on' : ''}" data-body="${o.k}" title="Travel to ${esc(o.label)}"><i style="background:${o.look ? o.look.A : o.k === 'sun' ? '#ffb347' : o.k === 'earth' ? '#4f9dff' : '#b9c2e8'};height:8px;width:8px;border-radius:50%"></i>${esc(o.label)}<b>${c}</b></button>`; }).join('')}</div>
    <div class="solarctl"><button class="btn small primary" data-act="splay">Play 1958 to today</button> <button class="btn small" data-act="home">Reset view</button>
    <label class="yearslide"><input type="range" id="syear" min="1958" max="2035" step="0.05" value="${sol.T.toFixed(2)}" aria-label="Year shown"><output id="syear-out">${Math.floor(sol.T)}</output></label></div></div>
  ${b ? `<div class="bodypanel"><button class="x2" data-body="" aria-label="Close">×</button><p class="eyebrow">Destination</p><h3>${esc(b.label)}</h3><p class="vsub">${list.length} record${list.length === 1 ? '' : 's'}${nFilters() ? ' in the current filter' : ''} ${S.body === 'earth' ? 'stayed on the ground, in the air or in Earth orbit' : 'went here or passed by'}.</p><div class="chips">${list.map(chip).join('') || '<span class="vsub">None.</span>'}</div></div>` : ''}
  <div class="dialkey"><p>Each line runs from Earth to where a mission went. Bright lines were still working in the year shown, dashed ones were cancelled or have not flown.</p><p>Drag to turn and tilt. Right-drag, Shift-drag or two fingers to pan. Scroll or pinch to zoom. Click a planet to travel there, click a line to open its mission, double-click empty space to reset.</p><p>A schematic, not a star chart: distances are compressed and the planets are drawn far larger than life.</p></div>`;
}

function sortBy(list, key) {
  const dir = key[0] === '-' ? -1 : 1, k = key.replace(/^-/, '');
  if (k === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
  const v = r => (k === 'year' ? r._t0 : numv(r, k));
  return [...list].sort((a, b) => { const x = v(a), y = v(b); return x == null ? 1 : y == null ? -1 : dir * (x - y); });
}
function viewIndex(el) {
  const list = sortBy(filtered(), S.isort);
  if (!list.length) { el.innerHTML = emptyMsg; return; }
  el.innerHTML = `<div class="pad"><div class="grid">${list.map(r => {
    const c = recColor(r, S.colorBy), oc = r.outcome, st = r.status;
    return `<button class="mcard" data-id="${r.id}" style="--c:${c}"><div class="th">${thumb(r, 320, 200)}${r._t0 != null ? `<span class="yr2">${Math.floor(r._t0)}</span>` : ''}</div><div class="bd"><h3>${esc(short(r.name, 70))}</h3><div class="meta">${esc([r.type, (r.targets || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '))}</div>${piLine(r) ? `<div class="meta who">${esc(short(piLine(r), 60))}</div>` : ''}<div class="pills">${oc ? `<span class="pill" style="--c:${colorOf('outcome', oc)}">${esc(oc)}</span>` : ''}${st ? `<span class="pill" style="--c:${colorOf('status', st)}">${esc(st)}</span>` : ''}</div></div></button>`;
  }).join('')}</div></div>`;
}

function cellText(r, f) {
  if (f.type === 'number') { const v = numv(r, f.key); return v == null ? '' : fmtNum(v, f); }
  return vals(r, f.key).map(v => labelOf(f.key, v)).join(', ');
}
function viewTable(el) {
  const cols = D.fields.filter(f => f.table), sk = S.sort.key, sf = D.fieldBy.get(sk);
  let list = [...filtered()];
  const key = r => (sk === 'name' ? r.name : sf && sf.type === 'number' ? numv(r, sk) : vals(r, sk)[0] ?? null);
  list.sort((a, b) => { const x = key(a), y = key(b); if (x == null) return 1; if (y == null) return -1; return S.sort.dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))); });
  if (!list.length) { el.innerHTML = emptyMsg; return; }
  const th = (k, l, num) => `<th data-sort="${k}"${num ? ' style="text-align:right"' : ''}${sk === k ? ` aria-sort="${S.sort.dir > 0 ? 'ascending' : 'descending'}"` : ''} tabindex="0">${esc(l)}${sk === k ? (S.sort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  el.innerHTML = `<div class="pad" style="padding-top:0"><table class="t"><thead><tr><th>ID</th>${th('name', 'Name')}${cols.map(f => th(f.key, (f.short || f.label) + (f.unit ? ', ' + f.unit : ''), f.type === 'number')).join('')}</tr></thead><tbody>${list.map(r => `<tr data-id="${r.id}"><td class="id">${r.id}</td><td class="nm"><span class="sw" style="--c:${recColor(r, S.colorBy)}"></span>${esc(short(r.name, 60))}</td>${cols.map(f => `<td${f.type === 'number' ? ' class="n"' : ''}>${esc(short(cellText(r, f), 46))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------- compare ----------
function cmpRows() {
  const rows = [{ label: 'Launched / started', get: r => fmtDate(r.launch) }, { label: 'Ended', get: r => (r.end ? fmtDate(r.end) : '') }];
  for (const f of D.fields) { if (['year', 'decade', 'origin', 'nInstr', 'nComp', 'nFirsts'].includes(f.key)) continue; rows.push({ label: (f.short || f.label) + (f.unit ? ', ' + f.unit : ''), f }); }
  return rows;
}
function viewCompare(el) {
  const recs = S.compare.map(id => D.byId.get(id)).filter(Boolean);
  const q = S.pick.trim().toLowerCase();
  const res = q ? D.missions.filter(r => !S.compare.includes(r.id) && r._search.includes(q)).slice(0, 12) : [];
  const picker = recs.length < 4 ? `<div class="picker"><input id="pick" type="search" placeholder="Add a record to compare…" value="${esc(S.pick)}" aria-label="Add a record to compare" autocomplete="off">${res.length ? `<div class="res">${res.map(r => `<button data-cmp-add="${r.id}">${esc(r.name)} <small style="opacity:.6">${r._t0 != null ? Math.floor(r._t0) : ''}</small></button>`).join('')}</div>` : ''}</div>` : '<p class="vsub">Four records is the limit. Remove one to add another.</p>';
  let h = `<div class="pad"><h2 class="vh">Compare</h2><p class="vsub">Put up to four records side by side. Rows where every record agrees are marked in gold, and everything they share is gathered at the top.</p>${picker}`;
  if (!recs.length) {
    const pairs = [['B26', 'B25'], ['B48', 'B51'], ['B27', 'B33'], ['B01', 'B54']].filter(p => p.every(id => D.byId.has(id)));
    h += `<p class="vsub" style="margin-top:22px">Or start from a pair:</p><div class="chips">${pairs.map(p => `<button class="chip" data-cmp-set="${p.join(',')}"><i></i>${p.map(id => esc(short(D.byId.get(id).name, 26))).join(' <small>and</small> ')}</button>`).join('')}</div>`;
  } else {
    if (recs.length > 1) {
      const common = [];
      for (const f of D.fields) {
        if (f.type !== 'enum' && f.type !== 'tags') continue; if (['origin', 'conf'].includes(f.key)) continue;
        let inter = new Set(vals(recs[0], f.key)); for (const r of recs.slice(1)) { const s = new Set(vals(r, f.key)); inter = new Set([...inter].filter(v => s.has(v))); }
        const v = [...inter].filter(v => v !== 'Not applicable' && v !== 'n/a'); if (v.length) common.push([f, v]);
      }
      h += `<div class="common" style="margin-top:18px"><h4>What ${recs.length === 2 ? 'the two' : 'all ' + recs.length} have in common</h4>${common.length ? `<dl>${common.map(([f, v]) => `<dt>${esc(f.label)}</dt><dd>${v.map(x => esc(labelOf(f.key, x))).join(', ')}</dd>`).join('')}</dl>` : '<p class="vsub" style="margin:0">Nothing recorded in common yet.</p>'}</div>`;
    } else {
      h += `<p class="vsub" style="margin-top:18px">Closest relatives of ${esc(recs[0].name)}:</p><div class="chips" style="margin-bottom:18px">${similar(recs[0], 8).map(r => `<button class="chip" data-cmp-add="${r.id}" style="--c:${recColor(r, 'cat')}"><i></i>${esc(short(r.name, 40))}</button>`).join('')}</div>`;
    }
    h += `<div class="chartwrap"><div class="cmp" style="grid-template-columns:170px repeat(${recs.length}, minmax(190px, 1fr));min-width:${170 + recs.length * 190}px"><div class="head"></div>${recs.map(r => `<div class="head"><div class="th" data-id="${r.id}" style="cursor:pointer">${thumb(r, 320, 200)}</div><h3>${esc(short(r.name, 48))}</h3><button class="btn small" data-cmp-rm="${r.id}">Remove</button></div>`).join('')}`;
    for (const row of cmpRows()) {
      const cells = recs.map(r => (row.f ? cellText(r, row.f) : row.get(r)));
      if (cells.every(c => !c)) continue;
      const same = recs.length > 1 && cells.every(c => c && c === cells[0]);
      let shared_ = null;
      if (row.f && row.f.type === 'tags' && recs.length > 1) { shared_ = new Set(vals(recs[0], row.f.key)); for (const r of recs.slice(1)) { const s = new Set(vals(r, row.f.key)); shared_ = new Set([...shared_].filter(v => s.has(v))); } }
      h += `<div class="h">${esc(row.label)}</div>` + recs.map((r, i) => {
        let c = esc(cells[i]);
        if (shared_ && shared_.size) c = vals(r, row.f.key).map(v => (shared_.has(v) ? `<b style="color:var(--gold)">${esc(v)}</b>` : esc(v))).join(', ');
        return `<div class="${same || (shared_ && shared_.size) ? 'same' : ''}">${c || '<span style="color:var(--faint)">not recorded</span>'}</div>`;
      }).join('');
    }
    h += '</div></div>';
  }
  el.innerHTML = h + '</div>';
}

// ---------- sources & audit ----------
const link = u => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(short(u.replace(/^https?:\/\/(www\.)?/, ''), 64))}</a>`;
function viewSources(el) {
  const M = D.missions, A = D.audit || { corrections: [], excluded: [] }, conf = k => M.filter(r => r.conf === k).length;
  const hosts = new Map(); for (const r of M) for (const s of r.sources || []) { try { const h = new URL(s.url).hostname.replace(/^www\./, ''); hosts.set(h, (hosts.get(h) || 0) + 1); } catch (e) { /* not a URL */ } }
  const top = [...hosts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const creds = Object.entries(D.credits || {}).filter(([id]) => D.byId.get(id)?.img);
  const H = D.history || {};
  el.innerHTML = `<div class="pad"><h2 class="vh">Sources and audit</h2>
  <p class="vsub">Every record is backed by public pages that were opened and read during a research pass on 16 December 2026. Nothing was filled in from memory. Each dossier lists its own sources and what each one supports.</p>
  <div class="kv"><div><b>${M.length}</b><span>records</span></div><div><b>${M.filter(r => r.checked).length}</b><span>research-checked</span></div><div><b>${M.filter(r => r.people && r.people.length).length}</b><span>records with named people</span></div><div><b>${conf('V')}</b><span>V: checked on a primary source</span></div><div><b>${conf('R')}</b><span>R: reference / secondary</span></div><div><b>${conf('U') + conf('G')}</b><span>U or G: unverified / audit figure</span></div><div><b>${M.filter(r => r.origin === 'research-pass').length}</b><span>records added by research</span></div><div><b>${creds.length}</b><span>pictures</span></div></div>
  <div class="prose">
  <h3>How to read the confidence letter</h3>
  <p><b>V</b> means the key facts were read on a primary page (NASA, the mission's own site, NSSDCA). <b>R</b> means they rest on a reference or secondary page, most often Wikipedia. <b>U</b> means the record could not be confirmed and should be treated as a lead. Each dossier lists its own sources and what each one supports.</p>
  <h3>Known limits</h3>
  <p>Several primary hosts refused automated reading during the pass, including jpl.nasa.gov, gao.gov and oig.nasa.gov. That is why most records rest on reference pages and why most cost figures are blank. Costs that are shown are as reported by the source and are not inflation-adjusted. Launch dates are UTC where the source says so. People and their roles are listed only where a page that was opened names them, so a missing name means it was not found, not that the role was empty.</p>
  <h3>Where the sources live</h3><p>${top.map(([h, n]) => `${esc(h)} (${n})`).join(', ')}.</p>
  </div>
  ${A.excluded.length ? `<section class="block"><h2 class="vh" style="font-size:1.6rem">Considered and left out</h2><div class="prose">${A.excluded.map(x => `<p><b>${esc(x.name)}</b>. ${esc(x.reason || '')}</p>`).join('')}</div></section>` : ''}
  ${H.directors ? `<section class="block"><h2 class="vh" style="font-size:1.6rem">Laboratory history</h2><p class="vsub">Directors and milestones used for the timeline and the "director at launch" vector.</p><div class="chartwrap"><table class="t"><thead><tr><th>Director</th><th>From</th><th>To</th><th>Title</th><th>Source</th></tr></thead><tbody>${H.directors.map(d => `<tr><td class="nm">${esc(d.name)}</td><td>${esc(fmtDate(d.start))}</td><td>${esc(d.end ? fmtDate(d.end) : 'present')}</td><td>${esc(d.title || '')}</td><td>${d.source ? link(d.source) : ''}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
  <section class="block"><h2 class="vh" style="font-size:1.6rem">Pictures</h2><p class="vsub">Pictures come from the NASA Image and Video Library (images.nasa.gov) and from Wikimedia Commons. NASA imagery is generally not copyrighted; Commons files are used under the licence shown. Use here does not imply endorsement. Where a record has no picture of its own, the closest related image is used and its title says what it shows.</p>
  <div class="chartwrap"><table class="t"><thead><tr><th>Record</th><th>Image title</th><th>Credit</th><th>Licence</th><th>Source</th></tr></thead><tbody>${creds.map(([id, c]) => `<tr data-id="${id}"><td class="nm">${esc(short(D.byId.get(id).name, 40))}</td><td>${esc(short(c.title || '', 70))}</td><td>${esc(short(c.credit || 'NASA', 60))}</td><td>${esc(c.license || 'Public domain (NASA)')}</td><td class="id">${c.source ? link(c.source) : esc(c.nasa_id || '')}</td></tr>`).join('')}</tbody></table></div></section>
  <div class="prose"><p style="color:var(--dim)">Independent project. Not affiliated with or endorsed by NASA, JPL or Caltech.</p></div></div>`;
}

// ---------- dossier ----------
const INK = { Success: '#1f6b3a', 'Partial success': '#8a6a00', Failure: '#a3271c', 'Ended (failed)': '#a3271c', Lost: '#a3271c', Operating: '#1c4f8a', 'Operating (extended mission)': '#1c4f8a', 'In cruise': '#1c4f8a', 'In flight': '#1c4f8a' };
function openDossier(id) {
  const r = D.byId.get(id); if (!r) return;
  S.sel = id; dial && dial.select(id);
  const el = $('#dossier'), cr = D.credits[id];
  const fact = (k, v, note) => (v == null || v === '' ? '' : `<div><dt>${esc(k)}</dt><dd>${v}${note ? `<small>${esc(note)}</small>` : ''}</dd></div>`);
  const fv = key => vals(r, key).map(v => esc(labelOf(key, v))).join(', ');
  const n = (key, unit) => { const v = numv(r, key); return v == null ? '' : fmtNum(v, D.fieldBy.get(key)) + (unit ? ' ' + unit : ''); };
  const lm = numv(r, 'lightMin'), band = BANDS.find(b => b.k === r._band);
  const light = lm == null ? '' : fmtLight(r.reachAU ?? band.au);
  const ci = r.costInfo || {};
  const facts = [
    fact('Launched / started', esc(fmtDate(r.launch)), [r.vehicle, r.site].filter(Boolean).join(' · ')),
    fact('Ended', esc(r.end ? fmtDate(r.end) : (vals(r, 'alive')[0] === 'Alive' ? 'Still operating' : '')), r.endEvent),
    fact('Years of operation', n('years', 'yr'), r.primeNote),
    fact('Target', fv('targets'), [r.regime, band ? 'ring: ' + band.label : ''].filter(Boolean).join(' · ')),
    fact('One-way light-time', esc(light), light ? (r.reachAU ? 'at its distance from Earth in late 2026' : 'approximate, at closest approach to Earth') : ''),
    fact('Type', fv('type'), r.program),
    fact('JPL role', fv('role'), r.roleNote),
    fact('Lead institution', fv('lead')),
    ...['pi', 'copi', 'pm', 'ps'].map(k => fact(KIND_LABEL[k], peopleOf(r, k).slice(0, 6).map(p => esc(p.name) + (p.org ? ` <small style="display:inline">${esc(short(p.org, 40))}</small>` : '')).join('<br>'), peopleOf(r, k).length > 6 ? 'and ' + (peopleOf(r, k).length - 6) + ' more below' : '')),
    fact('Spacecraft builder', fv('contractor'), r.bus ? 'Bus / heritage: ' + r.bus : ''),
    fact('Launch mass', n('mass', 'kg'), r.dryMass ? 'Dry mass ' + fmtNum(r.dryMass) + ' kg' : ''),
    fact('Power', [fv('powerSource'), r.powerW ? fmtNum(r.powerW) + ' W' : ''].filter(Boolean).join(', '), r.powerNote),
    fact('Cost', r.cost ? 'US$' + fmtNum(r.cost) + ' M' : '', [ci.basis, ci.year, ci.note].filter(Boolean).join(' · ') || (ci.note || '')),
    fact('Science return', fv('science')),
    fact('Lifecycle phase', fv('phase')),
    fact('Design life', n('designLifeY', 'yr'), numv(r, 'longevity') != null ? 'Lived ' + fmtNum(numv(r, 'longevity')) + ' times that' : ''),
    fact('JPL director at launch', fv('director')),
    fact('COSPAR ID', esc(r.cospar || ''), r.norad ? 'NORAD ' + r.norad : ''),
  ].join('');
  const tags = (key, list, lab) => (list && list.length ? `<h3>${lab} <span style="opacity:.6">${list.length}</span></h3><div class="tags">${list.map(x => `<button class="tag" data-filter="${key}|${esc(x.name ?? x)}" title="Show every record that shares this">${esc(x.name ?? x)}${x.abbr && x.abbr !== x.name ? `<small>${esc(x.abbr)}</small>` : ''}${x.role ? `<small>${esc(x.role)}</small>` : ''}${x.u ? '<small>unverified</small>' : ''}</button>`).join('')}</div>` : '');
  const sim = similar(r, 6);
  const claims = (r.claims2 || []).map(c => `<div class="fix" style="border-left-color:#777;background:rgba(0,0,0,.05)"><b>${esc(c.name || '')}</b>${Object.entries(c).filter(([k, v]) => !['name', 'cites', 'components'].includes(k) && v && typeof v === 'string').map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: ${esc(v)}`).join('<br>')}${c.components?.length ? '<br>components: ' + esc(c.components.join('; ')) : ''}${c.cites?.length ? '<br>cites: ' + c.cites.slice(0, 4).map(x => (/^https?:/.test(x.url || '') ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(short(x.title || x.url, 50))}</a>` : esc(x.title || ''))).join(', ') : ''}</div>`).join('');
  el.innerHTML = `<button class="x" data-act="close" aria-label="Close dossier">×</button>
  <figure class="ph" style="margin:0">${r.img ? `<img src="${esc(r.img)}" alt="${esc(cr?.title || r.name)}">` : glyph(r, recColor(r, 'cat'), 600, 230)}<figcaption>${r.img ? esc(short(cr?.title || '', 70)) + ' · ' + esc(short(cr?.credit || 'NASA', 60)) + (cr?.license && !/public domain/i.test(cr.license) ? ' · ' + esc(cr.license) : '') : 'This record\'s own path on the dial.'}</figcaption></figure>
  <div class="in">
    <div class="idline"><span>${esc(r.id)}</span><span>${esc(labelOf('cat', r.cat))}</span><span class="conf" title="${esc(labelOf('conf', r.conf))}">${esc(r.conf || '?')}</span><span>${esc(labelOf('conf', r.conf).replace(/^.: /, ''))}</span></div>
    <h2>${esc(r.name)}</h2>
    ${r.status ? `<span class="stamp" style="--sc:${INK[r.status] || '#333'}">${esc(r.status)}</span>` : ''} ${r.outcome && r.outcome !== 'Not applicable' ? `<span class="stamp" style="--sc:${INK[r.outcome] || '#333'}">${esc(r.outcome)}</span>` : ''}
    ${r.summary ? `<p class="sum">${esc(r.summary)}</p>` : ''}
    ${r.outcomeNote ? `<p class="note"><b>Outcome.</b> ${esc(r.outcomeNote)}</p>` : ''}${r.statusNote ? `<p class="note"><b>Status, December 2026.</b> ${esc(r.statusNote)}</p>` : ''}
    <div class="acts"><button class="btn small" data-act="cmp" data-rid="${r.id}">${S.compare.includes(r.id) ? 'In compare' : 'Add to compare'}</button>${r._dial ? `<button class="btn small" data-act="spot" data-rid="${r.id}">Show on the dial</button>` : ''}${r.url ? `<a class="btn small" href="${esc(r.url)}" target="_blank" rel="noopener">Official page</a>` : ''}</div>
    <h3>Data sheet</h3><dl class="facts">${facts}</dl>
    ${r.keyDates?.length ? `<h3>Key dates</h3><ul class="plain">${r.keyDates.map(k => `<li><time>${esc(fmtDate(k.date))}</time><span>${esc(k.event)}</span></li>`).join('')}</ul>` : ''}
    ${r.firsts?.length ? `<h3>Firsts</h3><ul class="plain">${r.firsts.map(f => `<li><span>${esc(f)}</span></li>`).join('')}</ul>` : ''}
    ${r.members?.length ? `<h3>In this group</h3><ul class="plain">${r.members.map(m => `<li><time>${esc(fmtDate(m.launch_date))}</time><span><b>${esc(m.name)}</b>${m.outcome ? ' · ' + esc(m.outcome) : ''}${m.launch_mass_kg ? ' · ' + fmtNum(m.launch_mass_kg) + ' kg' : ''}${m.outcome_note ? '<br>' + esc(m.outcome_note) : ''}</span></li>`).join('')}</ul>` : ''}
    ${tags('instruments', r.instruments, 'Instruments')}${tags('components', r.components, 'Components and heritage')}${peopleBlock(r)}${tags('partners', r.partners, 'Partners')}
    ${sim.length ? `<h3>Shares the most with</h3><div class="sim">${sim.map(o => `<button data-id="${o.id}"><span>${esc(short(o.name, 44))}</span><small>${esc(short(shared(r, o).filter(s => !['cat', 'outcome', 'science', 'status', 'alive', 'phase', 'decade', 'reach', 'director'].includes(s.field.key)).flatMap(s => s.values.map(v => labelOf(s.field.key, v))).slice(0, 4).join(', '), 70))}</small></button>`).join('')}</div>` : ''}
    <h3>Sources</h3>${(r.sources || []).map(s => `<div class="src">${/^https?:/.test(s.url || '') ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>` : esc(s.url || '')}<span>${esc(s.supports || '')}</span></div>`).join('') || '<p class="note">No source recorded yet.</p>'}
    ${claims || r.catalog ? `<details class="prov"><summary>Earlier drafts of this record</summary>${claims ? `<p class="note">Claims from a second, AI-generated catalog. They are shown for reference and have not been checked.</p>${claims}` : ''}${r.catalog ? `<p class="note">The first draft of the catalog had this record as follows.</p><dl class="facts">${Object.entries(r.catalog).map(([k, v]) => fact(k, esc(v))).join('')}</dl>` : ''}</details>` : ''}
    <p class="note" style="margin-top:26px;opacity:.7">Record ${esc(r.id)} · checked ${esc(r.checked || 'not yet')} · data as of ${esc(r.asOf || '')}</p>
  </div>`;
  el.hidden = false; el.scrollTop = 0; $('.x', el).focus({ preventScroll: true });
}
function peopleBlock(r) {
  const P = r.people || []; if (!P.length) return '';
  let h = `<h3>People <span style="opacity:.6">${P.length}</span></h3>`;
  for (const k of KIND_ORDER) {
    const list = peopleOf(r, k); if (!list.length) continue;
    h += `<h4 class="pk">${esc(KIND_LABEL[k])}</h4><div class="tags">${list.map(x => `<button class="tag" data-filter="people|${esc(x.name)}" title="${esc([x.role, x.org].filter(Boolean).join(' · '))}. Show every record that shares this person">${esc(x.name)}${k !== 'pi' && k !== 'pm' && x.role ? `<small>${esc(short(x.role, 46))}</small>` : x.org ? `<small>${esc(short(x.org, 46))}</small>` : ''}</button>`).join('')}</div>`;
  }
  return h;
}
function closeDossier(silent) {
  const el = $('#dossier'); if (el.hidden) return;
  el.hidden = true; S.sel = null; dial && dial.select(null);
  if (!silent) history.replaceState(null, '', '#' + (S.view || 'story'));
}
function go(id) { if (location.hash === '#m-' + id) openDossier(id); else location.hash = 'm-' + id; }

// ---------- events ----------
function setPath(path, v) { const p = path.split('.'); let o = S; while (p.length > 1) o = o[p.shift()]; o[p[0]] = v; }
function wire() {
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-body],[data-fv],[data-rm],[data-more],[data-sort],[data-cmp-add],[data-cmp-rm],[data-cmp-set],[data-cross],[data-thread],[data-filter],[data-id]');
    if (!t) {
      if (!$('#dossier').hidden && !e.target.closest('#dossier') && !e.target.closest('#top')) { closeDossier(); return; }
      if (storyOpen(e)) { const id = dial.pick(e.clientX, e.clientY); if (id) go(id); }
      return;
    }
    const d = t.dataset;
    if (d.act) {
      if (d.act === 'close') closeDossier();
      else if (d.act === 'clear') { clearAll(); update(); }
      else if (d.act === 'scroll') { document.body.classList.add('cue-go'); $('.howto').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else if (d.act === 'rail') document.body.classList.toggle('rail-open');
      else if (d.act === 'home') { S.body = null; dial.home(HOME_K); if (S.view === 'solar') renderView(); }
      else if (d.act === 'next') { const next = [...document.querySelectorAll('#story [data-ch]')].find(x => x.getBoundingClientRect().top > innerHeight * 0.35); (next || $('.outro')).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else if (d.act === 'splay') { S.body = null; dial.home(0); dial.solar.play(() => syncYear()); }
      else if (d.act === 'play') { $('#yearhud').classList.add('on'); dial.play(() => $('#yearhud').classList.remove('on')); }
      else if (d.act === 'cmp') { if (!S.compare.includes(d.rid) && S.compare.length < 4) S.compare.push(d.rid); closeDossier(true); location.hash = 'compare'; if (S.view === 'compare') renderView(); }
      else if (d.act === 'spot') { S.spot = d.rid; closeDossier(true); if (S.view === 'dial') update('view'); else location.hash = 'dial'; }
    } else if (d.body != null) { S.body = d.body || null; if (S.body) dial.solar.travel(S.body); else dial.home(0); renderView(); }
    else if (d.fv) { const [k, v] = split(d.fv); toggle(k, v); update(); }
    else if (d.rm) { const [k, v] = split(d.rm); if (k === 'q') { S.q = ''; $('#q').value = ''; } else if (k === 'yr') S.y0 = S.y1 = null; else if (k === 'spot') S.spot = null; else toggle(k, v); update(); }
    else if (d.more) { S.more[d.more] = !S.more[d.more]; renderFacets(); }
    else if (d.sort) { S.sort = { key: d.sort, dir: S.sort.key === d.sort ? -S.sort.dir : 1 }; renderView(); }
    else if (d.cmpAdd) { if (S.compare.length < 4 && !S.compare.includes(d.cmpAdd)) S.compare.push(d.cmpAdd); S.pick = ''; renderView(); }
    else if (d.cmpRm) { S.compare = S.compare.filter(x => x !== d.cmpRm); renderView(); }
    else if (d.cmpSet) { S.compare = d.cmpSet.split(','); renderView(); }
    else if (d.cross) { const [a, b] = split(d.cross); toggle(S.an.rows, a, true); toggle(S.an.cols, b, true); update(); }
    else if (d.thread) { const k = S.th.key + '|' + d.thread; S.thOpen = S.thOpen === k ? null : k; renderView(); }
    else if (d.filter) { const [k, v] = split(d.filter); toggle(k, v, true); closeDossier(true); if (S.view === 'story' || S.view === 'compare' || S.view === 'sources') { location.hash = 'index'; if (S.view === 'index') update(); } else { history.replaceState(null, '', '#' + S.view); update(); } }
    else if (d.id) go(d.id);
  });
  const onSet = e => {
    const t = e.target;
    if (t.id === 'syear') { dial.solar.stop(); dial.solar.setYear(+t.value); $('#syear-out').textContent = Math.floor(+t.value); return; }
    if (t.id === 'q') { S.q = t.value.trim(); update(); return; }
    if (t.id === 'pick') { S.pick = t.value; renderView(); const p = $('#pick'); p.focus(); p.setSelectionRange(p.value.length, p.value.length); return; }
    if (t.id === 'y0' || t.id === 'y1') { if (e.type !== 'change') return; const v = t.value === '' ? null : Math.max(1936, Math.min(2035, +t.value)); S[t.id] = v; update(); return; }
    const p = t.dataset && t.dataset.set; if (!p) return;
    if (t.type === 'number' && e.type !== 'change') return;
    const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.max(1, +t.value || 1) : t.value;
    setPath(p, v);
    if (p === 'an.x') S.an.xb = D.fieldBy.get(v)?.better || 'high';
    if (p === 'an.y') S.an.yb = D.fieldBy.get(v)?.better || 'high';
    if (p === 'th.key') { S.thOpen = null; S.th.min = v === 'people' || v === 'pi' || v === 'pm' ? 1 : 2; }
    if (p === 'colorBy') update('view'); else renderView();
  };
  document.addEventListener('input', onSet); document.addEventListener('change', e => { if (e.target.tagName !== 'SELECT' && e.target.type !== 'checkbox' && e.target.type !== 'search' && e.target.type !== 'range') onSet(e); });
  document.addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.facet; if (k) S.open[k] = e.target.open; }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (!$('#dossier').hidden) closeDossier(); else document.body.classList.remove('rail-open'); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('th[data-sort], tr[data-id]')) { e.preventDefault(); e.target.click(); }
    if (e.key === '/' && S.view !== 'story' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); }
  });
  // tooltip
  const tip = $('#tip');
  addEventListener('touchstart', () => { tip.hidden = true; }, { passive: true }); addEventListener('scroll', () => { tip.hidden = true; }, { passive: true, capture: true });
  const showTip = (html, x, y) => { tip.innerHTML = html; tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px'; tip.style.top = Math.max(8, Math.min(innerHeight - h - 8, y + 16)) + 'px'; };
  document.addEventListener('mousemove', e => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (t) { const [a, b] = split(t.dataset.tip); showTip(`<b>${esc(a)}</b>${b.split('\n').map(x => `<small>${esc(x)}</small>`).join('')}`, e.clientX, e.clientY); return; }
    if (storyOpen(e)) {   // the story: the dial sits behind the text, so point at any bare patch of it
      const x = e.clientX, y = e.clientY; if (storyRaf) return;
      storyRaf = requestAnimationFrame(() => { storyRaf = 0; const id = dial.pick(x, y), r = id && D.byId.get(id); dial.hover(id); document.body.style.cursor = r ? 'pointer' : ''; if (r) showTip(tipOf(r), x, y); else tip.hidden = true; });
      return;
    }
    if (S.view === 'story') { dial.hover(null); document.body.style.cursor = ''; }
    if (e.target.id !== 'sky') tip.hidden = true;
  });
  dial.on('hoverBody', (k, x, y) => {
    if (!k) return; const o = S.view === 'solar' ? dial.solar.byKey[k] : null;
    showTip(o ? `<b>${esc(o.label)}</b><small>${dial.solar.by.get(k).length} records</small><small class="hint">Click to travel here</small>` : '<b>Earth</b><small>Where every line begins</small><small class="hint">Click to fly in</small>', x, y);
  });
  dial.on('body', k => { if (S.view === 'solar') { S.body = k; renderView(); } });
  dial.on('solarYear', () => syncYear());
  dial.on('hover', (id, x, y) => {
    const r = id && D.byId.get(id); if (!r) { tip.hidden = true; return; }
    showTip(tipOf(r), x, y);
  });
  dial.on('pick', id => go(id));
  dial.on('year', y => { const h = $('#yearhud'); if (y == null) h.classList.remove('on'); else h.textContent = y; });
  addEventListener('hashchange', route);
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (['timeline', 'analyze'].includes(S.view)) renderView(); }, 200); });
  addEventListener('scroll', () => document.body.classList.toggle('cue-off', innerHeight + scrollY > document.documentElement.scrollHeight - innerHeight * 0.6), { passive: true });
}
let storyRaf = 0;
const storyOpen = e => S.view === 'story' && dial && dial.pick && $('#dossier').hidden && !(e.target.closest && e.target.closest('.card, .hero > *, .howto > *, .outro > *, #top, #cue, button, a'));
function syncYear() { const i = $('#syear'), o = $('#syear-out'); if (i && dial.solar) { i.value = dial.solar.T; o.textContent = Math.floor(dial.solar.T); } }
const split = s => { const i = s.indexOf('|'); return [s.slice(0, i), s.slice(i + 1)]; };

// ---------- boot ----------
(async function boot() {
  const b = $('#boot');
  try {
    await load();
    try { dial = new Dial($('#sky'), $('#dial-labels')); }
    catch (e) { console.warn('3D dial unavailable', e); dial = { on() { return this; }, style() {}, select() {}, focusYears() {}, setSweep() {}, play(d) { d && d(); }, stop() {}, setInteractive() {}, setOffset() {}, home() {}, setScene() {}, setActive() {}, hover() {}, solar: null }; }
    renderRail(); wire(); route();
    if (S.view === 'story' && !$('#story').innerHTML) setView('story');
    b.remove();
  } catch (e) {
    console.error(e); b.classList.add('err'); b.textContent = 'The almanac could not load its data. ' + (e && e.message ? e.message : '');
  }
})();
