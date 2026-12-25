/* Sträckprognos för Örskär
 *
 * Hämtar väder för Örskär och för platser längs sträckvägarna från Open-Meteo
 * (gratis, ingen nyckel) och sätter ett betyg 0–100 på varje dag.
 * Reglerna skiljer sig mellan tre säsonger. Alla gränser finns i SEASONS och LIMITS
 * så att de är lätta att justera.
 */
(function () {
'use strict';

/* ---------- Platser ---------- */
const ORSKAR = { id: 'orskar', name: 'Örskär', lat: 60.527, lon: 18.373 };
const POINTS = [
 ORSKAR,
 // Höst: fåglar från Finland och Baltikum som driver västerut med ostlig vind
 { id: 'aland', name: 'Ålands hav', lat: 60.10, lon: 19.40, s: ['host'] },
 { id: 'skarg', name: 'Skärgårdshavet', lat: 60.20, lon: 21.80, s: ['host'] },
 { id: 'sfin', name: 'Södra Finland', lat: 60.30, lon: 24.50, s: ['host'] },
 { id: 'est', name: 'Estland', lat: 59.00, lon: 23.50, s: ['host'] },
 // Vår, mars–april: sydvästlig vind, fåglar via södra Sverige och Danmark
 { id: 'ostg', name: 'Östergötland', lat: 58.50, lon: 16.30, s: ['var1'] },
 { id: 'kalm', name: 'Kalmarsund', lat: 56.70, lon: 16.30, s: ['var1'] },
 { id: 'skane', name: 'Skåne', lat: 55.70, lon: 13.40, s: ['var1'] },
 { id: 'dk', name: 'Danmark', lat: 55.40, lon: 10.40, s: ['var1'] },
 { id: 'gotl', name: 'Gotland', lat: 57.50, lon: 18.50, s: ['var1', 'var2'] },
 // Vår, maj–juni: sydostlig vind, fåglar via Baltikum och Polen
 { id: 'saar', name: 'Saaremaa', lat: 58.40, lon: 22.50, s: ['var2'] },
 { id: 'lett', name: 'Lettland', lat: 57.00, lon: 24.10, s: ['var2'] },
 { id: 'lit', name: 'Litauen', lat: 55.70, lon: 21.20, s: ['var2'] },
 { id: 'pol', name: 'Polen', lat: 54.40, lon: 18.60, s: ['var2'] },
];

/* ---------- Regler ---------- */
// dir: bästa vindriktning (best) och ytterkanter (lo, hi) i grader, där vinden kommer ifrån.
const SEASONS = {
 var1: {
  name: 'Vår, mars–april', short: 'Mars–april',
  dir: { best: 225, lo: 160, hi: 250 }, dirText: 'syd–sydväst', from: 'södra Sverige och Danmark',
  w: { dir: 30, speed: 10, warm: 35, cloud: 25 },
 },
 var2: {
  name: 'Vår, maj–juni', short: 'Maj–juni',
  dir: { best: 135, lo: 110, hi: 200 }, dirText: 'syd–sydost', from: 'Baltikum och Polen',
  w: { dir: 25, speed: 10, warm: 25, cloud: 10, rain: 30 },
 },
 host: {
  name: 'Höst, mitten av augusti–november', short: 'Höst',
  dir: { best: 90, lo: 45, hi: 135 }, dirText: 'nordost–sydost', from: 'Finland och Baltikum',
  w: { upstream: 40, depart: 10, trigger: 20, local: 30 },
 },
};
const LIMITS = {
 maxWind: 10,          // vår: vind över detta ger avdrag (m/s)
 calmWind: 4,          // höst: förmiddagsvind på Örskär under detta räknas som lugn (m/s)
 windyWind: 8,         // höst: över detta är det för blåsigt på Örskär (m/s)
 clearCloud: 25,       // vår: dagtid med mindre moln än så (%) räknas som klar dag
 warmRise: 4,          // vår: så många graders uppvärmning på 1 500 m ger fullt värmeinbrott
 nightRain: [0.2, 2],  // maj–juni: lätt regn 02–06 (mm)
 fogVis: 1000,         // sikt under detta (m) räknas som dimma
};

/* ---------- Hjälpfunktioner ---------- */
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mean = a => { const v = a.filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const sum = a => { const v = a.filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((s, x) => s + x, 0) : null; };
const signedDiff = (a, b) => ((a - b + 540) % 360) - 180;
const COMPASS = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
const compass = d => d == null ? '–' : COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
const fmt = (x, n = 0) => x == null ? '–' : x.toFixed(n).replace('.', ',');

// 1 vid bästa riktning, 0,6 vid ytterkanten, 0 när vinden är 25° utanför
function dirScore(dir, r) {
 if (dir == null) return null;
 const d = signedDiff(dir, r.best);
 const edge = Math.abs(signedDiff(d >= 0 ? r.hi : r.lo, r.best)) || 1;
 const a = Math.abs(d);
 if (a <= edge) return 1 - 0.4 * a / edge;
 if (a <= edge + 25) return 0.6 * (1 - (a - edge) / 25);
 return 0;
}
const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* ---------- Data ---------- */
const HOURLY = ['temperature_2m', 'precipitation', 'cloud_cover', 'cloud_cover_low', 'visibility', 'weather_code',
 'wind_speed_10m', 'wind_direction_10m', 'wind_speed_850hPa', 'wind_direction_850hPa', 'temperature_850hPa'];

function apiUrl() {
 const p = new URLSearchParams({
  latitude: POINTS.map(p => p.lat).join(','), longitude: POINTS.map(p => p.lon).join(','),
  hourly: HOURLY.join(','), past_days: 6, forecast_days: 8, timezone: 'Europe/Stockholm', wind_speed_unit: 'ms',
 });
 return 'https://api.open-meteo.com/v1/forecast?' + p;
}

// Gör om Open-Meteos svar till en uppslagstabell per plats
function prepare(raw) {
 const arr = Array.isArray(raw) ? raw : [raw];
 const W = {};
 POINTS.forEach((p, i) => {
  const h = arr[i] && arr[i].hourly; if (!h) return;
  const start = {};
  h.time.forEach((t, j) => { const d = t.slice(0, 10); if (!(d in start)) start[d] = j; });
  W[p.id] = { h, start };
 });
 return W;
}

// Värden för timmarna h0 till h1 (kan gå utanför dygnet, t.ex. -6 = kl 18 dagen innan)
function series(W, id, v, date, h0, h1) {
 const L = W[id]; if (!L || !(date in L.start) || !L.h[v]) return [];
 const out = [];
 for (let k = h0; k < h1; k++) { const j = L.start[date] + k; if (j >= 0 && j < L.h.time.length) out.push(L.h[v][j]); }
 return out;
}
// Medelvind som vektor (riktning) och medelhastighet
function wind(W, ids, date, h0, h1, level) {
 let u = 0, vv = 0, n = 0; const sp = [];
 ids.forEach(id => {
  const s = series(W, id, `wind_speed_${level}`, date, h0, h1), d = series(W, id, `wind_direction_${level}`, date, h0, h1);
  s.forEach((x, k) => { if (x == null || d[k] == null) return; const r = d[k] * Math.PI / 180; u += -x * Math.sin(r); vv += -x * Math.cos(r); n++; sp.push(x); });
 });
 if (!n) return null;
 return { speed: mean(sp), dir: (Math.atan2(-u, -vv) * 180 / Math.PI + 360) % 360 };
}
const pointsFor = s => POINTS.filter(p => p.s && p.s.includes(s)).map(p => p.id);

/* ---------- Delbetyg som är gemensamma ---------- */
function fog(W, date) {
 const code = series(W, 'orskar', 'weather_code', date, 5, 12), vis = series(W, 'orskar', 'visibility', date, 5, 12);
 let n = 0; code.forEach((c, k) => { if (c === 45 || c === 48 || (vis[k] != null && vis[k] < LIMITS.fogVis)) n++; });
 return n;
}
// Rapport om dagens väder på Örskär
function local(W, date) {
 const m = wind(W, ['orskar'], date, 6, 12, '10m');
 return {
  wind: m, temp: tmax(W, date),
  rainNight: sum(series(W, 'orskar', 'precipitation', date, 0, 6)),
  rainDay: sum(series(W, 'orskar', 'precipitation', date, 6, 18)),
  cloud: mean(series(W, 'orskar', 'cloud_cover', date, 6, 16)),
  fog: fog(W, date),
 };
}

/* ---------- Höst ---------- */
function eastness(W, ids, date, h0, h1, r) {
 const vals = [];
 ['850hPa', '10m'].forEach(level => ids.forEach(id => {
  const w = wind(W, [id], date, h0, h1, level); if (!w) return;
  const sp = w.speed < 2 ? 0.3 : w.speed < 4 ? 0.3 + 0.7 * (w.speed - 2) / 2 : w.speed > 16 ? 0.7 : 1;
  vals.push(dirScore(w.dir, r) * sp);
 }));
 return mean(vals);
}

function scoreHost(W, date) {
 const S = SEASONS.host, up = pointsFor('host'), parts = [], notes = [];
 // 1. Ostlig vind de senaste dygnen
 let streak = 0;
 for (let k = 1; k <= 5; k++) { const e = eastness(W, up, addDays(date, -k), 0, 24, S.dir); if (e != null && e >= 0.5) streak++; else break; }
 const night = eastness(W, up, date, -6, 6, S.dir);
 const sf = [0, 0.35, 0.7, 1][Math.min(streak, 3)];
 const upS = 0.6 * sf + 0.4 * (night ?? 0);
 const wU = wind(W, up, date, -6, 6, '850hPa');
 parts.push({ label: 'Ostlig vind uppströms', s: upS, w: S.w.upstream,
  text: `${streak ? `${streak} dygn i rad med ${S.dirText}lig vind` : `Ingen period med ${S.dirText}lig vind`} över ${S.from}. I natt ${compass(wU?.dir)} ${fmt(wU?.speed)} m/s på 1 500 m.` });

 // 2. Väder för att lyfta natten innan
 const pr = mean(up.map(id => sum(series(W, id, 'precipitation', date, -6, 4))));
 const cl = mean(up.map(id => mean(series(W, id, 'cloud_cover', date, -6, 4))));
 const dep = clamp(1 - 0.7 * clamp((pr ?? 0) / 3) - (cl != null && cl > 80 ? 0.2 : 0));
 parts.push({ label: 'Lyftväder i öster', s: dep, w: S.w.depart,
  text: `Natten innan i ${S.from}: ${fmt(pr, 1)} mm regn, ${fmt(cl)} % moln.` });

 // 3. Utlösare för nedfall
 const L = local(W, date);
 const rainM = sum(series(W, 'orskar', 'precipitation', date, 6, 12));
 let t = 0; const why = [];
 if (L.rainNight >= 0.2 && L.rainNight <= 4 && (rainM ?? 0) < 0.3) { t = 1; why.push(`regn i natt (${fmt(L.rainNight, 1)} mm) och uppehåll på morgonen`); }
 else if (L.rainNight >= 0.2) { t = 0.3; why.push(`regn i natt men det fortsätter på morgonen`); }
 const before = wind(W, ['orskar'], addDays(date, -1), 12, 24, '10m'), after = wind(W, ['orskar'], date, 4, 10, '10m');
 if (before && after && before.speed >= 6 && after.speed <= before.speed * 0.6) { t = Math.max(t, 0.6); why.push(`vinden mojnar från ${fmt(before.speed)} till ${fmt(after.speed)} m/s`); }
 const low = mean(series(W, 'orskar', 'cloud_cover_low', date, 0, 6));
 if (low != null && low > 70) { t = Math.max(t, 0.35); why.push('lågt molntak i natt'); }
 parts.push({ label: 'Nedfall', s: t, w: S.w.trigger, text: why.length ? cap(why.join(', ')) + '.' : 'Inget regn eller mojnande vind som tvingar ner fåglarna.' });

 // 4. Vädret på Örskär under förmiddagen
 const ws = L.wind?.speed;
 let ls = ws == null ? 0.5 : ws <= LIMITS.calmWind ? 1 : clamp(1 - (ws - LIMITS.calmWind) / (LIMITS.windyWind - LIMITS.calmWind));
 const rainLate = sum(series(W, 'orskar', 'precipitation', date, 6, 14));
 if (rainLate > 1) { ls *= 0.6; }
 parts.push({ label: 'Förmiddag på Örskär', s: ls, w: S.w.local,
  text: `${compass(L.wind?.dir)} ${fmt(ws)} m/s kl 6–12${rainLate > 1 ? `, ${fmt(rainLate, 1)} mm regn under förmiddagen` : ''}.` });

 let adj = 0, capAt = 100;
 if (upS < 0.3) { capAt = 45; notes.push({ neg: true, text: `Ingen ostlig vind från ${S.from} att tala om.` }); }
 if (L.fog >= 3) { adj -= 8; notes.push({ neg: true, text: 'Risk för dimma på morgonen. Den kan ge nedfall men försämrar sikten.' }); }
 return finish(parts, adj, capAt, notes, L);
}

/* ---------- Vår ---------- */
const t850 = (W, ids, date) => mean(ids.map(id => mean(series(W, id, 'temperature_850hPa', date, 0, 24))));
const tmax = (W, date) => { const a = series(W, 'orskar', 'temperature_2m', date, 0, 24).filter(x => x != null); return a.length ? Math.max(...a) : null; };
function warmRaw(W, ids, date) {
 const t0 = t850(W, ids, date), p = [t850(W, ids, addDays(date, -1)), t850(W, ids, addDays(date, -2))].filter(x => x != null);
 const rise = t0 != null && p.length ? t0 - Math.min(...p) : null;
 const prev = [1, 2, 3, 4, 5].map(k => tmax(W, addDays(date, -k)));
 const tm = tmax(W, date), avg = mean(prev);
 const rise2 = tm != null && avg != null ? tm - avg : null;
 const a = rise == null ? 0 : clamp((rise - 1) / (LIMITS.warmRise - 1));
 const b = rise2 == null ? 0 : clamp((rise2 - 1) / 3);
 const old = [3, 4, 5].map(k => t850(W, ids, addDays(date, -k))).filter(x => x != null);
 const longRise = t0 != null && old.length ? t0 - Math.min(...old) : null;
 return { raw: 0.7 * a + 0.3 * b, rise, rise2, longRise };
}
const dayCloud = (W, ids, date) => mean(ids.map(id => mean(series(W, id, 'cloud_cover', date, 6, 16))));

function scoreSpring(W, date, key) {
 const S = SEASONS[key], up = pointsFor(key), all = ['orskar', ...up], parts = [], notes = [];
 let adj = 0, capAt = 100;

 // 1. Vindriktning på Örskär och uppströms
 const wO = wind(W, ['orskar'], date, 0, 24, '10m');
 const wU = wind(W, up, date, -6, 18, '850hPa');
 const dO = dirScore(wO?.dir, S.dir) ?? 0, dU = dirScore(wU?.dir, S.dir) ?? 0;
 if (0.4 * dO + 0.6 * dU < 0.3) { capAt = Math.min(capAt, 45); notes.push({ neg: true, text: `Fel vindriktning, önskat är ${S.dirText}.` }); }
 parts.push({ label: 'Vindriktning', s: 0.4 * dO + 0.6 * dU, w: S.w.dir,
  text: `Önskat: ${S.dirText}. Örskär ${compass(wO?.dir)}, över ${S.from} ${compass(wU?.dir)} på 1 500 m.` });

 // 2. Vindstyrka, högst 10 m/s
 const spO = wind(W, ['orskar'], date, 6, 18, '10m')?.speed, spU = wind(W, up, date, 0, 24, '10m')?.speed;
 const spS = x => x == null ? 0.5 : x < 2 ? 0.6 : x <= LIMITS.maxWind ? 1 : clamp(1 - (x - LIMITS.maxWind) / 4);
 parts.push({ label: 'Vindstyrka', s: 0.5 * spS(spO) + 0.5 * spS(spU), w: S.w.speed,
  text: `Örskär ${fmt(spO)} m/s, uppströms ${fmt(spU)} m/s (gräns ${LIMITS.maxWind} m/s).` });

 // 3. Värmeinbrott, bäst första dagen
 const wr = warmRaw(W, all, date);
 let k = 0; while (k < 3 && warmRaw(W, all, addDays(date, -(k + 1))).raw >= 0.5) k++;
 const factor = [1, 0.6, 0.35, 0.2][k];
 const warmS = wr.raw * factor;
 parts.push({ label: 'Värmeinbrott', s: warmS, w: S.w.warm,
  text: wr.raw >= 0.3
   ? `${fmt(wr.rise, 1)} °C varmare på 1 500 m än de senaste dygnen. ${k === 0 ? 'Första dagen, bäst.' : `Dag ${k + 1} av värmen, mindre bra än första dagen.`}`
   : wr.longRise >= 3
    ? `Varm luft sedan några dagar (${fmt(wr.longRise, 1)} °C varmare än för 3–5 dygn sedan), men inget nytt värmeinbrott idag.`
    : `Inget tydligt värmeinbrott (${wr.rise == null ? '–' : (wr.rise >= 0 ? '+' : '') + fmt(wr.rise, 1)} °C på 1 500 m).` });

 // 4. Moln: molnigt är bra, klart i flera dagar är dåligt (fåglarna går för högt)
 const c = dayCloud(W, all, date);
 const cS = c == null ? 0.5 : c >= 40 && c <= 90 ? 1 : c > 90 ? 0.7 : c >= LIMITS.clearCloud ? 0.5 : 0;
 let clear = 0; while (clear < 6) { const x = dayCloud(W, all, addDays(date, -clear)); if (x != null && x < LIMITS.clearCloud) clear++; else break; }
 let prevClear = 0; while (prevClear < 6) { const x = dayCloud(W, all, addDays(date, -(prevClear + 1))); if (x != null && x < LIMITS.clearCloud) prevClear++; else break; }
 parts.push({ label: 'Moln', s: cS, w: S.w.cloud, text: `${fmt(c)} % moln dagtid.` });
 if (clear >= 1) {
  const pen = [0, 5, 15, 30][Math.min(clear, 3)];
  adj -= pen; if (clear >= 3) capAt = Math.min(capAt, 55);
  notes.push({ neg: true, text: clear === 1 ? 'Klar och solig dag, fåglarna kan gå högt.' : `${clear}:e klara dagen i rad, fåglarna går troligen för högt.` });
 } else if (prevClear >= 2 && c != null && c >= 50) {
  adj += 8; notes.push({ neg: false, text: `Mulnar på efter ${prevClear} klara dagar, fåglar som dragit högt kan komma ner.` });
 }

 // 5. Maj–juni: lätt regn 02–06 ger nedfall
 if (S.w.rain) {
  const rn = sum(series(W, 'orskar', 'precipitation', date, 2, 6)) ?? 0;
  const [lo, hi] = LIMITS.nightRain;
  const rS = rn < lo ? 0 : rn <= hi ? 1 : rn <= 5 ? 0.5 : 0;
  parts.push({ label: 'Nattregn 02–06', s: rS, w: S.w.rain,
   text: rn < lo ? 'Inget regn kl 02–06.' : rn <= hi ? `Lätt regn kl 02–06 (${fmt(rn, 1)} mm), bra för nedfall.` : `${fmt(rn, 1)} mm regn kl 02–06, mer än lätt regn.` });
  if (rn > 5) adj -= 10;
  const rd = sum(series(W, 'orskar', 'precipitation', date, 6, 14)) ?? 0;
  if (rd > 1) { adj -= 10; notes.push({ neg: true, text: `Regn under dagen (${fmt(rd, 1)} mm kl 6–14).` }); }
 }

 // Dimma
 const fg = fog(W, date);
 if (fg >= 3) { adj -= 20; capAt = Math.min(capAt, 55); notes.push({ neg: true, text: 'Risk för dimma på morgonen.' }); }
 return finish(parts, adj, capAt, notes, local(W, date));
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function finish(parts, adj, capAt, notes, L) {
 const base = parts.reduce((t, p) => t + p.w * p.s, 0);
 const score = Math.round(clamp(Math.min(base + adj, capAt), 0, 100));
 return { score, parts, notes, local: L };
}

/* ---------- Säsong ---------- */
function seasonFor(date) {
 const m = +date.slice(5, 7), d = +date.slice(8, 10);
 if (m === 3 || m === 4) return 'var1';
 if (m === 5 || m === 6) return 'var2';
 if ((m === 8 && d >= 15) || m === 9 || m === 10 || m === 11) return 'host';
 return null;
}
// Utanför säsong visas närmaste kommande säsong som förhandsvisning
const nextSeason = date => { const m = +date.slice(5, 7); return m >= 7 && m <= 8 ? 'host' : 'var1'; };

function scoreDay(W, date, key) { return key === 'host' ? scoreHost(W, date) : scoreSpring(W, date, key); }

function label(s) { return s >= 70 ? 'Mycket bra' : s >= 50 ? 'Bra' : s >= 30 ? 'Medel' : 'Dåligt'; }
function color(s) { return s >= 70 ? '#2f7d4f' : s >= 50 ? '#6f8a2a' : s >= 30 ? '#9a7b22' : '#7d8a97'; }

/* ---------- Visning ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function dayName(date, today) {
 if (date === today) return 'Idag';
 if (date === addDays(today, 1)) return 'Imorgon';
 const d = new Date(date + 'T12:00:00Z');
 return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
const todayLocal = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());

const KEY = 'orskar-data', SKEY = 'orskar-season', MAX_AGE = 60 * 60 * 1000;
let busy = false;

async function getData(force) {
 let c = null; try { c = JSON.parse(localStorage.getItem(KEY)); } catch {}
 if (!force && c && Date.now() - c.t < MAX_AGE) return { data: c.data, t: c.t };
 try {
  const r = await fetch(apiUrl());
  if (!r.ok) throw new Error('Open-Meteo svarade ' + r.status);
  const data = await r.json();
  try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), data })); } catch {}
  return { data, t: Date.now() };
 } catch (err) {
  if (c) return { data: c.data, t: c.t, stale: true };
  throw err;
 }
}

function dayCard(date, today, res) {
 const L = res.local, s = res.score;
 const good = res.parts.filter(p => p.s >= 0.6).sort((a, b) => b.w * b.s - a.w * a.s).slice(0, 2).map(p => p.label.toLowerCase());
 const summary = [good.length ? 'Bra: ' + good.join(', ') : '', res.notes.find(n => n.neg)?.text || ''].filter(Boolean).join(' · ');
 return `<details class="fday">
  <summary>
   <span class="fscore" style="background:${color(s)}" aria-label="Betyg ${s} av 100">${s}</span>
   <span class="fmain"><b>${esc(dayName(date, today))}</b> <span class="flab" style="color:${color(s)}">${label(s)}</span>
    <span class="fsum">${esc(summary || 'Inget som talar för sträck')}</span></span>
   <span class="fwx">${compass(L.wind?.dir)} ${fmt(L.wind?.speed)} m/s<br>${fmt(L.temp)}° · ${fmt(L.cloud)} % moln</span>
  </summary>
  <ul class="fparts">
   ${res.parts.map(p => `<li><span class="fbar"><i style="width:${Math.round(p.s * 100)}%"></i></span><b>${esc(p.label)}</b> <small>${Math.round(p.s * p.w)} av ${p.w}</small><br>${esc(p.text)}</li>`).join('')}
   ${res.notes.map(n => `<li class="${n.neg ? 'neg' : 'pos'}">${n.neg ? '−' : '+'} ${esc(n.text)}</li>`).join('')}
   <li class="fwx2">Örskär: vind kl 6–12 ${compass(L.wind?.dir)} ${fmt(L.wind?.speed)} m/s · regn kl 0–6 ${fmt(L.rainNight, 1)} mm, kl 6–18 ${fmt(L.rainDay, 1)} mm · max ${fmt(L.temp)} °C</li>
  </ul>
 </details>`;
}

async function render(el, force) {
 if (busy) return; busy = true;
 const today = todayLocal();
 const choice = localStorage.getItem(SKEY) || 'auto';
 const auto = seasonFor(today);
 const key = choice === 'auto' ? (auto || nextSeason(today)) : choice;
 const S = SEASONS[key];
 const head = `<div class="fhead">
   <p class="fsub"><b>${esc(S.name)}</b><br>${esc(S.dirText[0].toUpperCase() + S.dirText.slice(1))}lig vind, fåglar från ${esc(S.from)}.</p>
   <div class="row" style="margin:0">
    <select id="fSeason" aria-label="Säsong">
     <option value="auto"${choice === 'auto' ? ' selected' : ''}>Säsong: automatiskt</option>
     ${Object.entries(SEASONS).map(([k, v]) => `<option value="${k}"${choice === k ? ' selected' : ''}>${esc(v.short)}</option>`).join('')}
    </select>
    <button class="btn sec" id="fRefresh">Uppdatera</button>
   </div>
  </div>`;
 if (!el.innerHTML) el.innerHTML = head + '<p class="empty"><span class="spin"></span>Hämtar väder…</p>';
 try {
  const { data, t, stale } = await getData(force);
  const W = prepare(data);
  const dates = Object.keys(W.orskar?.start || {}).filter(d => d >= today).slice(0, 7);
  const off = choice === 'auto' && !auto;
  const time = new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  el.innerHTML = head +
   (off ? `<div class="notice">Det är utanför flyttsäsongen just nu. Prognosen visar reglerna för <b>${esc(S.name.toLowerCase())}</b> som förhandsvisning. Byt säsong i menyn för att se de andra reglerna.</div>` : '') +
   (stale ? `<div class="notice">Kunde inte hämta nytt väder. Visar det som hämtades kl ${time}.</div>` : '') +
   (dates.length ? dates.map(d => dayCard(d, today, scoreDay(W, d, key))).join('') : '<p class="empty">Ingen prognos hittades.</p>') +
   `<p class="fnote">Uppdaterad kl ${time}. Betyget bygger på tumregler och är ingen garanti. Tryck på en dag för att se varför den fick sitt betyg. Väderdata från <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0).</p>`;
 } catch (err) {
  el.innerHTML = head + `<div class="notice">Kunde inte hämta väder: ${esc(err.message || err)}</div>`;
 }
 busy = false;
 el.querySelector('#fSeason').onchange = e => { localStorage.setItem(SKEY, e.target.value); render(el); };
 el.querySelector('#fRefresh').onclick = () => render(el, true);
}

const api = { render, scoreDay, prepare, seasonFor, dirScore, SEASONS, LIMITS, POINTS, apiUrl };
if (typeof module !== 'undefined') module.exports = api; else window.Strack = api;
})();
