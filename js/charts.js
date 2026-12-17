// charts.js : timeline, scatter + Pareto frontier, cross-tab, threads, and the mini-dial glyph.
import { D, DIAL, NOW, vals, numv, labelOf, colorOf, recColor, fmtNum, fmtDate, dateNum, threadIndex, peopleOf, normName } from './data.js';
import { ang } from './dial.js';

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const opt = (v, l, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`;
const catFields = () => D.fields.filter(f => (f.type === 'enum' || f.type === 'tags') && (f.facet || f.color));
const numFields = () => D.fields.filter(f => f.axis);
const short = f => f.short || f.label;

/** A mission's own signature: its path on a miniature dial. Used wherever there is no photograph. */
export function glyph(r, color = '#ffc857', w = 320, h = 200) {
  const s = Math.min(w, h * 1.5) / (DIAL.rMax * 2.25), cx = w / 2, cy = h * 0.5, sy = 0.62;
  const X = (t, rr) => (cx + s * rr * Math.cos(ang(t))).toFixed(1), Y = (t, rr) => (cy + s * sy * rr * Math.sin(ang(t))).toFixed(1);
  let rings = '';
  for (const b of DIAL.bands) rings += `<ellipse cx="${cx}" cy="${cy}" rx="${(s * b.r0).toFixed(1)}" ry="${(s * sy * b.r0).toFixed(1)}" fill="none" stroke="rgba(233,228,212,.09)"/>`;
  rings += `<ellipse cx="${cx}" cy="${cy}" rx="${(s * DIAL.rMax).toFixed(1)}" ry="${(s * sy * DIAL.rMax).toFixed(1)}" fill="none" stroke="rgba(233,228,212,.2)"/>`;
  let path = '', end = '';
  const d = r._dial;
  if (d && d.pts.length) {
    path = `<path d="M${d.pts.map(p => X(p.t, p.r) + ' ' + Y(p.t, p.r)).join('L')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"${d.ghost || d.future ? ' stroke-dasharray="3 3"' : ''}/>`;
    const p = d.pts[d.pts.length - 1];
    end = `<circle cx="${X(p.t, p.r)}" cy="${Y(p.t, p.r)}" r="3.2" fill="${d.ghost || d.future ? 'none' : color}" stroke="${color}"/>`;
    const p0 = d.pts[0]; end += `<circle cx="${X(p0.t, p0.r)}" cy="${Y(p0.t, p0.r)}" r="1.6" fill="${color}"/>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Dial signature"><rect width="${w}" height="${h}" fill="#0a0b13"/>${rings}<line x1="${X(NOW, DIAL.rEarth)}" y1="${Y(NOW, DIAL.rEarth)}" x2="${X(NOW, DIAL.rMax)}" y2="${Y(NOW, DIAL.rMax)}" stroke="rgba(255,200,87,.35)"/><ellipse cx="${cx}" cy="${cy}" rx="${(s * 0.6).toFixed(1)}" ry="${(s * sy * 0.6).toFixed(1)}" fill="#1b3a66"/>${path}${end}</svg>`;
}

// ---------- timeline ----------
export function renderTimeline(el, ctx) {
  const S = ctx.S, recs = ctx.filtered().filter(r => r._t0 != null), gk = S.tl.group;
  const groups = new Map();
  for (const r of recs) { const g = vals(r, gk)[0] ?? 'Not recorded'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const order = D.domain(gk).filter(g => groups.has(g)); if (groups.has('Not recorded')) order.push('Not recorded');
  const SM = el.clientWidth < 700, LW = SM ? 6 : 236, RH = SM ? 22 : 15, GH = 30, T0 = 1936, T1 = 2035, W = SM ? Math.max(300, el.clientWidth - 28) : Math.max(980, el.clientWidth - 44), PW = W - LW - 16;
  const x = t => LW + ((t - T0) / (T1 - T0)) * PW;
  let y = 46, rows = '', H = 0;
  for (const g of order) {
    const list = groups.get(g).sort((a, b) => a._t0 - b._t0);
    rows += `<text x="0" y="${y + 18}" class="axl" style="font-size:11px;fill:${colorOf(gk, g)}">${esc(labelOf(gk, g))} <tspan fill="#6d7086">${list.length}</tspan></text><line x1="0" x2="${W}" y1="${y + 24}" y2="${y + 24}" class="ax"/>`;
    y += GH;
    for (const r of list) {
      const c = recColor(r, S.colorBy), d = r._dial, a = Math.max(T0, r._t0);
      const alive = d && !d.ghost && !d.future && d.end >= NOW - 0.01;
      let e = d ? (d.ghost ? (dateNum(r.end) ?? r._t0 + 0.5) : d.end) : r._t0 + 0.3; e = Math.min(T1, Math.max(e, a + 0.12));
      const x0 = x(a), x1 = x(e), yy = y + RH / 2;
      let bar;
      if (d && (d.ghost || d.future)) bar = `<rect x="${x0.toFixed(1)}" y="${yy - 3}" width="${Math.max(3, x1 - x0).toFixed(1)}" height="6" fill="none" stroke="${c}" stroke-dasharray="3 2"/>`;
      else bar = `<rect x="${x0.toFixed(1)}" y="${yy - 3}" width="${Math.max(2.5, x1 - x0).toFixed(1)}" height="6" rx="1" fill="${c}" opacity=".9"/>` + (alive ? `<path d="M${x1} ${yy - 5}l6 5l-6 5z" fill="${c}"/>` : '') + (r.outcome === 'Failure' ? `<path d="M${x1 + 3} ${yy - 4}l8 8m0 -8l-8 8" stroke="#ff5a4d" stroke-width="1.6"/>` : '');
      const pi = peopleOf(r, 'pi').slice(0, 2).map(p => p.name).join(', ');
      const tip = `${r.name}|${fmtDate(r.launch)} to ${d && (d.ghost || d.future) ? (d.future ? 'not yet flown' : 'never flown') : alive ? 'today, still working' : (r.end ? fmtDate(r.end) : 'end not recorded')}\n${[labelOf('cat', r.cat), r.type, r.status].filter(Boolean).join(' · ')}${pi ? '\nPI ' + pi : ''}\nClick to open the mission`;
      rows += `<g class="trow" data-id="${r.id}" data-tip="${esc(tip)}" style="cursor:pointer"><rect class="bg" x="0" y="${y}" width="${W}" height="${RH}" fill="transparent"/>${SM ? (() => { const left = x1 > W * 0.56, room = left ? x0 - 8 : W - x1 - 16, n = Math.max(6, Math.floor(room / 6.1)); return `<text x="${left ? x0 - 6 : x1 + 13}" y="${yy + 4}" text-anchor="${left ? 'end' : 'start'}" style="fill:#cfcabb;font-family:var(--body);font-size:11.5px">${esc(r.name.length > n ? r.name.slice(0, n - 1) + '…' : r.name)}</text>`; })() : `<text x="${LW - 10}" y="${yy + 3.5}" text-anchor="end" style="fill:#cfcabb;font-family:var(--body);font-size:11px">${esc(r.name.length > 36 ? r.name.slice(0, 35) + '…' : r.name)}</text>`}${bar}</g>`;
      y += RH;
    }
    y += 8;
  }
  H = y + 10;
  let axis = '';
  for (let t = 1940; t <= 2030; t += SM ? 20 : 10) axis += `<line x1="${x(t)}" x2="${x(t)}" y1="40" y2="${H}" class="ax"/><text x="${x(t)}" y="36" text-anchor="middle" class="axl">${t}</text>`;
  axis += `<line x1="${x(NOW)}" x2="${x(NOW)}" y1="24" y2="${H}" stroke="#ffc857" stroke-opacity=".7"/><text x="${x(NOW) + (SM ? -3 : 4)}" y="20" text-anchor="${SM ? 'end' : 'start'}" style="fill:#ffc857">${SM ? 'today' : 'Dec 2026'}</text>`;
  let eras = '', lastEra = -99, lastLow = false;
  for (const d of (D.history?.directors || [])) {
    if (/acting/i.test(d.title || '') && !/interim/i.test(d.title || '')) continue;
    const a = dateNum(d.start), b = d.end ? dateNum(d.end) : NOW; if (a == null) continue;
    const ex = x(Math.max(T0, a)), low = ex - lastEra < 46 && !lastLow; lastEra = ex; lastLow = low;
    const n = recs.filter(r => r._t0 >= a && r._t0 < b).length;
    eras += `<g class="era" data-tip="${esc(`${d.name}|${d.title || 'Director'} of JPL, ${fmtDate(d.start)} to ${d.end ? fmtDate(d.end) : 'today'}\n${n} record${n === 1 ? '' : 's'} on this chart began on their watch`)}"><rect class="band" x="${ex}" y="24" width="${Math.max(1, x(Math.min(T1, b)) - ex)}" height="${H - 24}" fill="transparent"/><rect x="${ex}" y="0" width="${Math.max(8, x(Math.min(T1, b)) - ex)}" height="24" fill="transparent"/><line x1="${ex}" x2="${ex}" y1="${low ? 12 : 2}" y2="${low ? 22 : 12}" stroke="rgba(233,228,212,.4)"/>${SM ? '' : `<text x="${ex + 3}" y="${low ? 21 : 10}" style="font-size:8px">${esc(d.name.replace(/,? Jr\.?$/, '').split(' ').pop())}</text>`}</g>`;
  }
  let marks = '';
  for (const m of (D.history?.milestones || [])) { const t = dateNum(m.date); if (t == null || t < T0) continue; marks += `<path class="ms" data-tip="${esc(`${m.title}|${fmtDate(m.date)}\n${m.text || ''}`)}" d="M${x(t)} 37l4 5l-4 5l-4 -5z" fill="#ffc857" stroke="#07080e"/>`; }
  el.innerHTML = `<div class="pad"><h2 class="vh">Timeline</h2><p class="vsub">One bar per record, from launch or start to its end. An arrowhead means still alive in December 2026, a red cross a failure, a dashed outline planned or cancelled work. ${SM ? 'Gold diamonds' : 'The names along the top are JPL directors and the gold diamonds'} are milestones in the lab's history. ${SM ? 'The ticks along the top mark each change of JPL director. Tap a bar to open that mission.' : 'Point at any bar, name or diamond to see what it is, and click a bar to open that mission.'}</p>
  <div class="controls"><label class="ctl">Group rows by <select data-set="tl.group">${catFields().filter(f => f.type === 'enum').map(f => opt(f.key, f.label, gk)).join('')}</select></label></div>
  <div class="chartwrap"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${axis}${eras}${rows}${marks}</svg></div></div>`;
}

// ---------- analyze: scatter with Pareto frontier, and a cross-tab ----------
function scale(vals_, log, a, b) {
  let lo = Math.min(...vals_), hi = Math.max(...vals_);
  if (log) { lo = Math.log10(lo); hi = Math.log10(hi); }
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const f = v => a + ((log ? Math.log10(v) : v) - lo) / (hi - lo) * (b - a);
  let ticks = [];
  if (log) { for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const m of [1, 3]) { const v = m * 10 ** e, l = Math.log10(v); if (l >= lo && l <= hi) ticks.push(v); } }
  else { const step = niceStep((hi - lo) / 7); for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(+v.toFixed(6)); }
  return { f, ticks };
}
function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x)), n = x / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; }

export function pareto(pts, xBetter, yBetter) {
  const sx = xBetter === 'high' ? 1 : -1, sy = yBetter === 'high' ? 1 : -1;
  return pts.filter(p => !pts.some(q => q !== p && sx * q.x >= sx * p.x && sy * q.y >= sy * p.y && (q.x !== p.x || q.y !== p.y)));
}

export function renderAnalyze(el, ctx) {
  const S = ctx.S, A = S.an, recs = ctx.filtered(), nf = numFields();
  const fx = D.fieldBy.get(A.x), fy = D.fieldBy.get(A.y);
  const pts = recs.map(r => ({ r, x: numv(r, A.x), y: numv(r, A.y) })).filter(p => p.x != null && p.y != null);
  const lx = !!fx.log && pts.every(p => p.x > 0), ly = !!fy.log && pts.every(p => p.y > 0);
  const W = Math.max(560, Math.min(980, el.clientWidth - 380)), H = 500, M = { l: 66, r: 18, t: 16, b: 48 };
  let svg = '', front = [];
  if (pts.length) {
    const sx = scale(pts.map(p => p.x), lx, M.l, W - M.r), sy = scale(pts.map(p => p.y), ly, H - M.b, M.t);
    for (const t of sx.ticks) svg += `<line class="ax" x1="${sx.f(t)}" x2="${sx.f(t)}" y1="${M.t}" y2="${H - M.b}"/><text x="${sx.f(t)}" y="${H - M.b + 15}" text-anchor="middle">${fmtNum(t, fx)}</text>`;
    for (const t of sy.ticks) svg += `<line class="ax" x1="${M.l}" x2="${W - M.r}" y1="${sy.f(t)}" y2="${sy.f(t)}"/><text x="${M.l - 8}" y="${sy.f(t) + 3}" text-anchor="end">${fmtNum(t, fy)}</text>`;
    svg += `<text class="axl" x="${(M.l + W - M.r) / 2}" y="${H - 10}" text-anchor="middle">${esc(short(fx))}${fx.unit ? ' (' + esc(fx.unit) + ')' : ''}${lx ? ' · log' : ''}</text><text class="axl" transform="translate(14 ${(M.t + H - M.b) / 2}) rotate(-90)" text-anchor="middle">${esc(short(fy))}${fy.unit ? ' (' + esc(fy.unit) + ')' : ''}${ly ? ' · log' : ''}</text>`;
    if (A.pareto) {
      front = pareto(pts, A.xb, A.yb).sort((a, b) => a.x - b.x);
      if (front.length > 1) {
        let dpath = ''; front.forEach((p, i) => { const X = sx.f(p.x), Y = sy.f(p.y); if (!i) dpath += `M${X} ${Y}`; else { const prev = front[i - 1]; dpath += (A.xb === 'high') === (A.yb === 'high') ? `L${X} ${sy.f(prev.y)}L${X} ${Y}` : `L${sx.f(prev.x)} ${Y}L${X} ${Y}`; } });
        svg += `<path d="${dpath}" fill="none" stroke="#ffc857" stroke-width="1.5" stroke-dasharray="5 4"/>`;
      }
    }
    const fs = new Set(front.map(p => p.r.id));
    for (const p of pts) { const c = recColor(p.r, S.colorBy), on = fs.has(p.r.id); svg += `<circle data-id="${p.r.id}" data-tip="${esc(p.r.name)}|${esc(short(fx))}: ${fmtNum(p.x, fx)} ${esc(fx.unit || '')} · ${esc(short(fy))}: ${fmtNum(p.y, fy)} ${esc(fy.unit || '')}" cx="${sx.f(p.x).toFixed(1)}" cy="${sy.f(p.y).toFixed(1)}" r="${on ? 6 : 4.5}" fill="${c}" fill-opacity="${on ? 1 : .72}" stroke="${on ? '#ffc857' : '#07080e'}" stroke-width="${on ? 2 : 1}" style="cursor:pointer"/>`; }
    front.slice(0, 14).forEach((p, i) => { svg += `<text x="${sx.f(p.x) + 9}" y="${sy.f(p.y) + (i % 2 ? 16 : -7)}" style="fill:#e9e4d4;font-family:var(--body);font-size:11px;paint-order:stroke;stroke:#07080e;stroke-width:3px">${esc(p.r.name.length > 26 ? p.r.name.slice(0, 25) + '…' : p.r.name)}</text>`; });
  }
  const bsel = (k, v) => `<select data-set="an.${k}">${opt('high', 'higher is better', v)}${opt('low', 'lower is better', v)}</select>`;
  // cross-tab
  const cf = catFields(), rk = A.rows, ck = A.cols, mk = A.measure;
  const rdom = D.domain(rk), cdom = D.domain(ck), cell = new Map();
  for (const r of recs) for (const a of vals(r, rk)) for (const b of vals(r, ck)) { const k = a + '\u0001' + b; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(r); }
  const usedR = rdom.filter(a => cdom.some(b => cell.has(a + '\u0001' + b))).slice(0, 28), usedC = cdom.filter(b => usedR.some(a => cell.has(a + '\u0001' + b))).slice(0, 16);
  const meas = list => {
    if (!list || !list.length) return null;
    if (mk === 'count') return list.length;
    if (mk === 'success') { const f = list.filter(r => ['Success', 'Partial success', 'Failure'].includes(r.outcome)); return f.length ? f.filter(r => r.outcome === 'Success').length / f.length : null; }
    const v = list.map(r => numv(r, mk)).filter(v => v != null).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
  };
  let mx = 0; const mv = new Map();
  for (const a of usedR) for (const b of usedC) { const v = meas(cell.get(a + '\u0001' + b)); mv.set(a + '\u0001' + b, v); if (v != null && v > mx) mx = v; }
  const mfield = D.fieldBy.get(mk);
  const fmtCell = v => (v == null ? '' : mk === 'success' ? Math.round(v * 100) + '%' : mk === 'count' ? v : fmtNum(v, mfield));
  let heat = `<table class="heat"><thead><tr><th></th>${usedC.map(b => `<th>${esc(labelOf(ck, b))}</th>`).join('')}<th>n</th></tr></thead><tbody>`;
  for (const a of usedR) {
    let n = new Set();
    heat += `<tr><th>${esc(labelOf(rk, a))}</th>` + usedC.map(b => {
      const k = a + '\u0001' + b, v = mv.get(k), list = cell.get(k) || []; list.forEach(r => n.add(r.id));
      if (v == null) return `<td class="z">${list.length ? '·' : ''}</td>`;
      const t = mx ? Math.max(0.12, (mk === 'success' ? v : v / mx)) : 0.5;
      const bg = mk === 'success' ? `hsl(${Math.round(v * 120)} 62% ${38 + v * 20}%)` : `rgba(255,200,87,${t.toFixed(2)})`;
      return `<td style="background:${bg};${t < 0.35 && mk !== 'success' ? 'color:#e9e4d4' : ''}" data-cross="${esc(a)}|${esc(b)}" data-tip="${esc(labelOf(rk, a))} × ${esc(labelOf(ck, b))}|${list.length} record${list.length === 1 ? '' : 's'}: ${esc(list.slice(0, 6).map(r => r.name).join(', '))}${list.length > 6 ? '…' : ''}">${fmtCell(v)}</td>`;
    }).join('') + `<td class="tot">${n.size}</td></tr>`;
  }
  heat += '</tbody></table>';
  el.innerHTML = `<div class="pad">
  <section class="block"><h2 class="vh">Trade space</h2><p class="vsub">Put any two measured quantities against each other. The gold dashed line is the Pareto frontier: the records that nothing else beats on both axes at once. Only records that have both values are drawn (${pts.length} of ${recs.length} in the current filter). Costs are as reported by each source and are not inflation-adjusted.</p>
  <div class="controls"><label class="ctl">X <select data-set="an.x">${nf.map(f => opt(f.key, short(f), A.x)).join('')}</select>${bsel('xb', A.xb)}</label>
  <label class="ctl">Y <select data-set="an.y">${nf.map(f => opt(f.key, short(f), A.y)).join('')}</select>${bsel('yb', A.yb)}</label>
  <label class="ctl"><input type="checkbox" data-set="an.pareto" id="an-pareto"${A.pareto ? ' checked' : ''}> Pareto frontier</label></div>
  <div class="row2"><div class="chartwrap">${pts.length ? `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>` : '<div class="empty">No record in the current filter has both of these values yet.</div>'}</div>
  <div class="side"><h4>${A.pareto ? 'On the frontier' : 'Extremes'}</h4><ol>${(A.pareto ? front : [...pts].sort((a, b) => b.y - a.y).slice(0, 10)).map(p => `<li data-id="${p.r.id}">${esc(p.r.name)}<small>${fmtNum(p.x, fx)} ${esc(fx.unit || '')} · ${fmtNum(p.y, fy)} ${esc(fy.unit || '')}</small></li>`).join('') || '<li>Nothing to show.</li>'}</ol></div></div></section>
  <section class="block"><h2 class="vh">Cross-tab</h2><p class="vsub">Count, success rate or a median, for every pairing of two vectors. Success rate is successes divided by successes, partial successes and failures; work still in flight or never flown is left out. Click a cell to filter the whole atlas to it.</p>
  <div class="controls"><label class="ctl">Rows <select data-set="an.rows">${cf.map(f => opt(f.key, f.label, rk)).join('')}</select></label><label class="ctl">Columns <select data-set="an.cols">${cf.map(f => opt(f.key, f.label, ck)).join('')}</select></label>
  <label class="ctl">Show <select data-set="an.measure">${opt('count', 'Number of records', mk)}${opt('success', 'Success rate', mk)}${nf.map(f => opt(f.key, 'Median ' + short(f).toLowerCase(), mk)).join('')}</select></label></div>
  <div class="chartwrap">${heat}</div></section></div>`;
}

// ---------- threads: what missions share ----------
export function renderThreads(el, ctx) {
  const S = ctx.S, T = S.th, tf = D.fields.filter(f => f.thread), key = T.key, ids = new Set(ctx.filtered().map(r => r.id));
  const live = recs => recs.filter(r => ids.has(r.id));
  let rows = threadIndex(key).map(t => ({ name: t.name, fkey: key, recs: live(t.recs) })).filter(t => t.recs.length >= T.min && !['n/a', 'Not applicable'].includes(t.name));
  rows.sort((a, b) => b.recs.length - a.recs.length || a.name.localeCompare(b.name));
  let head = [];
  if (key === 'people') {
    // every director of the lab leads the list, with the records that began on their watch
    const dirs = new Map();
    for (const d of (D.history?.directors || [])) {
      const k = normName(d.name), e = dirs.get(k) || { name: d.name, terms: [], fkey: 'director', dir: true }; dirs.set(k, e);
      e.terms.push([dateNum(d.start), d.end ? dateNum(d.end) : NOW, d]);
    }
    const role = new Map();
    for (const r of D.missions) for (const p of r.people || []) { const k = normName(p.name); if (!role.has(k)) role.set(k, new Map()); const m = role.get(k); m.set(p.role, (m.get(p.role) || 0) + 1); }
    for (const t of rows) { const m = role.get(normName(t.name)); t.sub = m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : ''; }
    head = [...dirs.values()].map(e => {
      const a = Math.min(...e.terms.map(t => t[0])), b = Math.max(...e.terms.map(t => t[1])), last = e.terms[e.terms.length - 1][2];
      const titles = [...new Set(e.terms.map(t => t[2].title || 'Director'))].join(', then ');
      return { ...e, span: [a, b], sub: `${titles}, ${Math.floor(a)} to ${last.end ? Math.floor(b) : 'today'}`, recs: live(D.missions.filter(r => vals(r, 'director')[0] === e.name)).sort((x, y) => (x._t0 ?? 0) - (y._t0 ?? 0)) };
    });
  }
  const total = rows.length; rows = rows.slice(0, 400);
  const T0 = 1936, T1 = 2035, x = t => ((t - T0) / (T1 - T0)) * 1000;
  let axis = ''; for (let t = 1940; t <= 2030; t += el.clientWidth < 700 ? 30 : 10) axis += `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="22" class="ax"/>`;
  const draw = t => {
    const dated = t.recs.filter(r => r._t0 != null);
    const span = t.span ? `<rect x="${x(Math.max(T0, t.span[0]))}" y="7" width="${Math.max(2, x(t.span[1]) - x(Math.max(T0, t.span[0])))}" height="8" fill="rgba(255,200,87,.22)" stroke="rgba(255,200,87,.55)"/>` : '';
    const line = !t.span && dated.length > 1 ? `<line x1="${x(dated[0]._t0)}" x2="${x(dated[dated.length - 1]._t0)}" y1="11" y2="11" stroke="rgba(233,228,212,.35)"/>` : '';
    const dots = dated.map(r => `<circle cx="${x(r._t0).toFixed(1)}" cy="11" r="${t.span ? 3 : 4.2}" fill="${recColor(r, S.colorBy)}" stroke="#07080e"/>`).join('');
    const open = S.thOpen === key + '|' + t.name;
    return `<button class="thread${t.dir ? ' dir' : ''}" data-thread="${esc(t.name)}" aria-expanded="${open}" data-tip="${esc(`${t.name}|${t.sub ? t.sub + '\n' : ''}${t.recs.length} record${t.recs.length === 1 ? '' : 's'}: ${t.recs.slice(0, 5).map(r => r.name.length > 28 ? r.name.slice(0, 27) + '…' : r.name).join(', ')}${t.recs.length > 5 ? '…' : ''}\nClick to list them`)}"><span class="nm">${esc(labelOf(key, t.name))}${t.sub ? `<small>${esc(t.sub.length > 44 ? t.sub.slice(0, 43) + '…' : t.sub)}</small>` : ''}</span><svg viewBox="0 0 1000 22" preserveAspectRatio="none">${axis}${span}${line}${dots}</svg><span class="ct">${t.recs.length}</span></button>` +
      (open ? `<div class="threadlist">${t.recs.map(r => ctx.chip(r)).join('') || '<span class="vsub">No record in the current filter.</span>'}${t.recs.length ? `<button class="btn small" data-filter="${esc(t.fkey)}|${esc(t.name)}">Filter the atlas to these</button>` : ''}</div>` : '');
  };
  const html = rows.map(draw).join('');
  el.innerHTML = `<div class="pad"><h2 class="vh">Threads</h2><p class="vsub">Everything that more than one record shares: a person, a component, an instrument, a launch vehicle, a builder, a partner. Each row is one thread through time, with a dot at every launch that carried it. Point at a row to see what it holds and click it to list the missions. People, components and instruments are listed only where a source names them, so absence here is not evidence of absence.</p>
  <div class="controls"><label class="ctl">Thread <select data-set="th.key">${tf.map(f => opt(f.key, f.label, key)).join('')}</select></label><label class="ctl">Shared by at least <input type="number" min="1" max="20" value="${T.min}" data-set="th.min" id="th-min"></label><span class="ctl">${total} thread${total === 1 ? '' : 's'}${total > rows.length ? ', showing the first ' + rows.length : ''}</span></div>
  <div class="thread" style="cursor:default;border-bottom-color:var(--line-2)"><span class="mono" style="color:var(--dim)">${esc(D.fieldBy.get(key).label)}</span><svg viewBox="0 0 1000 22" preserveAspectRatio="none">${[1940, 1960, 1980, 2000, 2020].map(t => `<text x="${x(t)}" y="15" text-anchor="middle" style="font-size:20px" transform="scale(1 1)">${t}</text>`).join('')}</svg><span class="mono" style="color:var(--dim);text-align:right">n</span></div>
  ${head.length ? `<h3 class="thsec">Directors of the laboratory <small>the gold bar is each tenure, the dots are records that began on their watch</small></h3>${head.map(draw).join('')}<h3 class="thsec">Principal investigators, managers, scientists and other people <small>${total} named</small></h3>` : ''}
  ${html || '<div class="empty">No thread is shared by that many records in the current filter. Lower the threshold or clear some filters.</div>'}</div>`;
}
