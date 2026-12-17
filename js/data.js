// data.js : loads data/*.json, derives computed vectors, and builds the dial model.
// Nothing in here is specific to a view. To add a vector, see data/schema.json.

export const NOW = 2026 + 349 / 365;            // 16 Dec 2026, the catalog's as-of date
export const AU_LIGHT_S = 499.005;              // light-seconds per astronomical unit

export const D = { missions: [], byId: new Map(), fields: [], fieldBy: new Map(), history: null, audit: null, credits: {}, story: [] };

export function dateNum(s) {
  if (!s) return null;
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?/.exec(String(s));
  if (!m) return null;
  const y = +m[1];
  if (!m[2]) return y + 0.5;
  return y + (+m[2] - 1) / 12 + (m[3] ? (+m[3] - 1) / 365 : 0.04);
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(s) {
  if (!s) return '';
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?/.exec(String(s));
  if (!m) return String(s);
  if (!m[2]) return m[1];
  return (m[3] ? +m[3] + ' ' : '') + MON[+m[2] - 1] + ' ' + m[1];
}
export function fmtNum(v, f) {
  if (v == null || Number.isNaN(v)) return '';
  if (f && f.fmt === 'year') return String(Math.round(v));
  const a = Math.abs(v);
  const s = a >= 1000 ? Math.round(v).toLocaleString('en-US') : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1).replace(/\.0$/, '') : a >= 1 ? v.toFixed(2).replace(/\.?0+$/, '') : v.toPrecision(2).replace(/\.?0+$/, '');
  return s;
}
export function fmtLight(au) {
  if (au == null) return '';
  const s = au * AU_LIGHT_S;
  if (s < 1) return (s * 1000).toPrecision(2) + ' ms';
  if (s < 90) return s.toPrecision(2) + ' s';
  if (s < 5400) return (s / 60).toPrecision(2) + ' min';
  return (s / 3600).toPrecision(2) + ' h';
}

// ---------- the dial's rings: ordered by closest approach to Earth ----------
export const BANDS = [
  { k: 'ground', label: 'Ground', au: null },
  { k: 'sub', label: 'Suborbital', au: 1e-6 },
  { k: 'earth', label: 'Earth orbit', au: 5e-6 },
  { k: 'moon', label: 'Moon', au: 0.00257 },
  { k: 'lagrange', label: 'Lagrange & near-Earth', au: 0.01 },
  { k: 'venus', label: 'Venus', au: 0.27 },
  { k: 'mars', label: 'Mars', au: 0.37 },
  { k: 'mercury', label: 'Mercury', au: 0.53 },
  { k: 'sun', label: 'Sun', au: 0.98 },
  { k: 'small', label: 'Asteroids & comets', au: 1.2 },
  { k: 'jupiter', label: 'Jupiter', au: 3.95 },
  { k: 'saturn', label: 'Saturn', au: 8.0 },
  { k: 'uranus', label: 'Uranus', au: 17.3 },
  { k: 'neptune', label: 'Neptune', au: 28.8 },
  { k: 'interstellar', label: 'Interstellar', au: 120 },
];
const BIDX = Object.fromEntries(BANDS.map((b, i) => [b.k, i]));
const T2B = { Moon: 'moon', Venus: 'venus', Mars: 'mars', Mercury: 'mercury', Sun: 'sun', Asteroid: 'small', Comet: 'small', Jupiter: 'jupiter', Europa: 'jupiter', Saturn: 'saturn', Titan: 'saturn', Uranus: 'uranus', Neptune: 'neptune', 'Interstellar space': 'interstellar' };
const R2B = { Suborbital: 'sub', 'Failed to reach orbit': 'sub', LEO: 'earth', 'Sun-synchronous LEO': 'earth', ISS: 'earth', MEO: 'earth', GEO: 'earth', HEO: 'earth', 'Lunar orbit': 'moon', 'Lunar surface': 'moon', 'Sun-Earth L1': 'lagrange', 'Sun-Earth L2': 'lagrange', Ground: 'ground', Airborne: 'ground', Heliocentric: 'lagrange', Interstellar: 'interstellar' };
const CRUISE = { sub: 0.02, earth: 0.03, moon: 0.05, lagrange: 0.3, venus: 0.35, mars: 0.6, mercury: 0.4, sun: 0.8, small: 2, jupiter: 4, saturn: 6.5, uranus: 8.5, neptune: 12, interstellar: 35 };

function bandOf(r) {
  if (r.band) return r.band;
  const rg = R2B[r.regime];
  if (rg === 'ground' || rg === 'sub' || rg === 'earth') return rg;
  if (['GND', 'NONSPACE'].includes(r.cat) && !['moon', 'lagrange'].includes(rg)) return 'ground';
  let far = null;
  for (const t of r.targets || []) { const b = T2B[t]; if (b && (far == null || BIDX[b] > BIDX[far])) far = b; }
  if (far) return far;
  if (rg) return rg;
  if ((r.targets || []).includes('Earth')) return 'earth';
  if (r.cat === 'ARMY') return 'sub';
  if (r.cat === 'EARTH') return 'earth';
  if (r.cat === 'ASTRO') return 'lagrange';
  return 'ground';
}

const ALIVE = new Set(['Operating', 'Operating (extended mission)', 'In cruise', 'Ongoing (facility/service)']);
const FUTURE = new Set(['In development', 'Awaiting launch']);

// ---------- derived fields (named in schema.json as "derive") ----------
const DERIVE = {
  year: r => (r._t0 == null ? null : Math.floor(r._t0)),
  decade: r => (r._t0 == null ? null : Math.floor(r._t0 / 10) * 10 + 's'),
  alive: r => (ALIVE.has(r.status) ? 'Alive' : FUTURE.has(r.status) ? 'Not yet flown' : r.status ? 'Gone' : null),
  director: r => {
    if (r._t0 == null || !D.history) return null;
    let best = null;
    for (const d of D.history.directors || []) {
      if (/acting/i.test(d.title || '') && !/interim/i.test(d.title || '')) continue;
      const a = dateNum(d.start), b = d.end ? dateNum(d.end) : 9999;
      if (a != null && r._t0 >= a - 0.01 && r._t0 < b) best = d.name;
    }
    return best;
  },
  years: r => {
    if (r._t0 == null || r._t0 > NOW || ['CXL'].includes(r.cat) || r.outcome === 'Cancelled' || r.outcome === 'Never flown') return null;
    const e = ALIVE.has(r.status) ? NOW : dateNum(r.end);
    return e == null ? null : Math.max(0, +(e - r._t0).toFixed(2));
  },
  designLifeY: r => (r.designLifeDays ? +(r.designLifeDays / 365.25).toFixed(2) : null),
  longevity: r => { const y = DERIVE.years(r), d = DERIVE.designLifeY(r); return y != null && d ? +(y / d).toFixed(2) : null; },
  reach: r => BANDS[BIDX[r._band]].label,
  lightMin: r => { const au = r.reachAU ?? BANDS[BIDX[r._band]].au; return au == null ? null : +(au * AU_LIGHT_S / 60).toPrecision(3); },
  nInstr: r => (r.instruments ? r.instruments.length : null),
  nComp: r => (r.components ? r.components.length : null),
  nFirsts: r => (r.firsts ? r.firsts.length : null),
  pi: r => { const v = peopleOf(r, 'pi').map(p => p.name); return v.length ? v : null; },
  pm: r => { const v = peopleOf(r, 'pm').map(p => p.name); return v.length ? v : null; },
  costPerKg: r => (r.cost && r.mass ? +(r.cost / r.mass).toPrecision(3) : null),
};

export function raw(r, key) { const f = D.fieldBy.get(key); return f && f.derive ? DERIVE[f.derive](r) : r[key]; }
/** Categorical values of a record for a field, always an array of strings. */
export function vals(r, key) {
  const f = D.fieldBy.get(key); let v = raw(r, key);
  if (v == null || v === '') return [];
  if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' ? x[f?.sub || 'name'] : x)).filter(Boolean).map(String);
  return [String(v)];
}
export function numv(r, key) { const v = raw(r, key); return typeof v === 'number' && !Number.isNaN(v) ? v : null; }
export function labelOf(key, v) { const f = D.fieldBy.get(key); return (f && f.labels && f.labels[v]) || v; }

const PAL = ['#ffc857', '#6ec8ff', '#ff8a5b', '#7ee0a1', '#b79cff', '#4fd1c5', '#e58fb7', '#f2d16b', '#7fb7ff', '#c9a36a', '#ff7a59', '#9be564', '#d4a5ff', '#59c3c3', '#f29e4c', '#a9b49a'];
const colorCache = new Map();
export function colorOf(key, v) {
  if (v == null) return '#59607a';
  const f = D.fieldBy.get(key);
  if (f && f.colors && f.colors[v]) return f.colors[v];
  const ck = key + '|' + v; if (colorCache.has(ck)) return colorCache.get(ck);
  let c;
  const order = f && f.order ? f.order : D.domain(key);
  const i = order.indexOf(v);
  c = PAL[(i < 0 ? hash(v) : i) % PAL.length];
  colorCache.set(ck, c); return c;
}
function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
export function recColor(r, key) { return colorOf(key, vals(r, key)[0]); }

const domainCache = new Map();
D.domain = key => {
  if (domainCache.has(key)) return domainCache.get(key);
  const f = D.fieldBy.get(key); const c = new Map();
  for (const r of D.missions) for (const v of vals(r, key)) c.set(v, (c.get(v) || 0) + 1);
  let d = [...c.keys()];
  if (f && f.order) d.sort((a, b) => ((f.order.indexOf(a) + 1) || 99) - ((f.order.indexOf(b) + 1) || 99));
  else if (key === 'decade') d.sort();
  else d.sort((a, b) => c.get(b) - c.get(a) || a.localeCompare(b));
  domainCache.set(key, d); return d;
};

// ---------- dial model ----------
export const DIAL = { T0: 1934, T1: 2035, bands: [], rMax: 0, rEarth: 1 };

function buildDial() {
  const laneW = 0.075, pad = 0.16;
  const byBand = Object.fromEntries(BANDS.map(b => [b.k, []]));
  for (const r of D.missions) {
    if (r._t0 == null) continue;
    const home = r._band;
    const future = r._t0 > NOW;
    const ghost = r.cat === 'CXL' || r.outcome === 'Cancelled' || r.outcome === 'Never flown';
    let wps;
    if (home === 'ground') wps = [{ t: r._t0, b: 'ground' }];
    else if (r.path) wps = r.path.map(([d, b]) => ({ t: dateNum(d), b }));
    else {
      // arrival: an explicit "arrive"/"orbit"/"landed" key date if one exists, else a typical cruise time
      let ta = null;
      for (const k of r.keyDates || []) if (/orbit insertion|arriv|landed|landing|entered orbit|touchdown/i.test(k.event)) { const t = dateNum(k.date); if (t && t > r._t0 && t - r._t0 < 12) { ta = t; break; } }
      wps = [{ t: ta ?? r._t0 + CRUISE[home], b: home }];
    }
    let end = ALIVE.has(r.status) ? NOW : dateNum(r.end);
    const last = wps[wps.length - 1];
    if (ghost) end = null;
    else if (future) end = Math.max(last.t, r._t0) + 2;
    else if (end == null || end < r._t0) end = Math.min(NOW, Math.max(last.t, r._t0) + 0.15);
    r._dial = { home, wps, end, ghost, future, failed: r.outcome === 'Failure', lane: 0 };
    byBand[home].push(r);
  }
  // lanes: first-fit interval packing so concurrent missions at one body sit side by side
  let r0 = DIAL.rEarth;
  DIAL.bands = BANDS.map(b => {
    const list = byBand[b.k].filter(r => !r._dial.ghost).sort((x, y) => x._t0 - y._t0);
    const ends = [];
    for (const r of list) {
      const d = r._dial, a = d.home === 'ground' ? r._t0 : d.wps[d.wps.length - 1].t, e = Math.max(d.end ?? a, a) + 0.6;
      let li = ends.findIndex(x => x <= a);
      if (li < 0) { li = ends.length; ends.push(0); }
      ends[li] = e; d.lane = li;
    }
    const n = Math.max(1, ends.length), w = n * laneW + pad;
    const base = r0;
    const band = { ...b, r0, r1: r0 + w, n, laneR: i => base + pad / 2 + (i + 0.5) * laneW, mid: r0 + w / 2 };
    r0 += w; return band;
  });
  DIAL.rMax = r0;
  const B = Object.fromEntries(DIAL.bands.map(b => [b.k, b]));
  DIAL.band = B;
  const smooth = x => x * x * (3 - 2 * x);
  for (const r of D.missions) {
    const d = r._dial; if (!d) continue;
    const pts = [];
    const homeR = d.ghost ? B[d.home].mid : B[d.home].laneR(d.lane);
    if (d.home === 'ground') {
      const e = d.ghost ? (dateNum(r.end) ?? r._t0 + 0.4) : d.end;
      for (let t = r._t0; ; t += 0.2) { const tt = Math.min(t, Math.max(e, r._t0 + 0.25)); pts.push({ t: tt, r: homeR }); if (tt >= Math.max(e, r._t0 + 0.25)) break; }
    } else {
      let pt = r._t0, pr = B.ground.r1;
      const stop = d.ghost ? Infinity : d.end;
      d.wps.forEach((w, i) => {
        const isLast = i === d.wps.length - 1;
        const tr = isLast ? homeR : B[w.b].mid;
        const t1 = Math.max(w.t, pt + 1e-4), n = Math.max(6, Math.min(40, Math.ceil((t1 - pt) / 0.12)));
        for (let k = (i ? 1 : 0); k <= n; k++) {
          const u = k / n, t = pt + (t1 - pt) * u;
          if (t > stop + 1e-6 && pts.length > 1) { d.cut = true; break; }
          pts.push({ t, r: pr + (tr - pr) * smooth(u) });
        }
        pt = t1; pr = tr;
      });
      if (!d.ghost && !d.cut && d.end > pt) for (let t = pt + 0.15; ; t += 0.15) { const tt = Math.min(t, d.end); pts.push({ t: tt, r: pr }); if (tt >= d.end) break; }
    }
    d.pts = pts;
  }
}

// ---------- people ----------
export const KIND_ORDER = ['pi', 'copi', 'pm', 'ps', 'ipi', 'other'];
export const KIND_LABEL = { pi: 'Principal investigator', copi: 'Deputy PI / co-PI', pm: 'Project manager', ps: 'Project scientist', ipi: 'Instrument PIs', other: 'Other notable people' };
export function roleKind(role) {
  const s = String(role || '').toLowerCase();
  if (/^(deputy|co-?|associate) ?-?(principal|pi\b)|^co-principal|^deputy pi|co-investigator/.test(s)) return 'copi';
  if (/^principal investigators?( \(|$|,| as of)/.test(s) || s === 'pi') return 'pi';
  if (/^pi[ ,(]|principal investigator/.test(s)) return 'ipi';
  if (/^(deputy |acting |assistant )?project manager|^mission manager|^program manager/.test(s)) return 'pm';
  if (/^(deputy |assistant )?project scientist|^mission scientist|^chief scientist/.test(s)) return 'ps';
  return 'other';
}
export const normName = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b[A-Z]\. ?/g, '').replace(/[^a-zA-Z ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
/** Names in one role group, for the data sheet and the table. */
export function peopleOf(r, kind) { return (r.people || []).filter(p => p.kind === kind); }

// ---------- load ----------
async function j(path, opt) { try { const r = await fetch(path); if (!r.ok) throw 0; return await r.json(); } catch (e) { if (opt) return null; throw new Error('Could not load ' + path); } }

export async function load() {
  const [missions, schema, history, audit, credits, story, extra, people, media] = await Promise.all([
    j('data/missions.json'), j('data/schema.json'), j('data/history.json', 1), j('data/audit.json', 1), j('data/image-credits.json', 1), j('data/story.json', 1), j('data/extra.json', 1), j('data/people.json', 1), j('data/media.json', 1)]);
  D.fields = schema.fields; D.fieldBy = new Map(schema.fields.map(f => [f.key, f]));
  D.history = history; D.audit = audit; D.credits = credits || {}; D.story = story || [];
  D.missions = missions.concat(Array.isArray(extra) ? extra : []);
  // people.json: researched people per record (PI, project manager, ...). media.json: extra pictures and their credits.
  for (const r of D.missions) {
    const add = (people && people[r.id]) || []; if (!add.length && !r.people) continue;
    const list = (r.people || []).map(p => ({ ...p })), key = p => normName(p.name) + '|' + roleKind(p.role);
    const seen = new Set(list.map(key));
    for (const p of add) { if (seen.has(key(p))) continue; seen.add(key(p)); list.push(p); }
    for (const p of list) p.kind = roleKind(p.role);
    r.people = list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }
  for (const id in media || {}) { const r = D.missions.find(x => x.id === id); if (!r || r.img) continue; r.img = media[id].img; D.credits[id] = media[id]; }
  for (const r of D.missions) {
    r._t0 = dateNum(r.launch); r._band = bandOf(r); D.byId.set(r.id, r);
    r._search = [r.id, r.name, r.summary, r.type, r.program, r.vehicle, r.contractor, r.lead, r.bus, r.roleNote, r.statusNote, r.outcomeNote,
      ...(r.targets || []), ...(r.partners || []), ...(r.people || []).map(p => p.name), ...(r.instruments || []).map(i => i.name + ' ' + (i.abbr || '')),
      ...(r.components || []).map(c => c.name), ...(r.firsts || []), ...Object.values(r.catalog || {})].filter(Boolean).join(' ').toLowerCase();
  }
  buildDial();
  return D;
}

// ---------- threads: anything two or more missions share ----------
export function threadIndex(key) {
  const m = new Map();
  for (const r of D.missions) for (const v of new Set(vals(r, key))) { if (!m.has(v)) m.set(v, []); m.get(v).push(r); }
  return [...m.entries()].map(([name, recs]) => ({ name, recs: recs.sort((a, b) => (a._t0 ?? 0) - (b._t0 ?? 0)) }));
}

/** What two records have in common, across every categorical and tag field. */
export function shared(a, b) {
  const out = [];
  for (const f of D.fields) {
    if (f.type !== 'enum' && f.type !== 'tags') continue;
    if (['origin', 'conf'].includes(f.key)) continue;
    const A = new Set(vals(a, f.key)), common = vals(b, f.key).filter(v => A.has(v) && v !== 'Not applicable' && v !== 'n/a');
    if (common.length) out.push({ field: f, values: [...new Set(common)] });
  }
  return out;
}
const SIM_W = { components: 3, instruments: 2.5, bus: 3, contractor: 1.5, program: 2, targets: 1.5, people: 2, type: 1.2, partners: 1.2, vehicleFamily: 0.6, powerSource: 0.4, regime: 0.8, cat: 0.5 };
export function similar(r, n = 6) {
  const sc = [];
  for (const o of D.missions) {
    if (o === r) continue; let s = 0;
    for (const sh of shared(r, o)) s += (SIM_W[sh.field.key] || 0) * sh.values.length;
    if (s > 0) sc.push([s, o]);
  }
  return sc.sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
}
