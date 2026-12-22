// Build-time reads of the USGS Water Data API the generated pages are made from.
//
// Nothing here runs in the browser: the pages fetch their own live readings at
// view time. What the build bakes in is the part a crawler has to be able to see
// without running JavaScript — the station list, where each gage is, and what
// the water has actually been doing for the last month.

import { riverName, stationName, slugify } from './rivers.mjs';
import '../assets/usgs.js';   // defines the USGS global

export const DAYS = 30;

export const STATES = [
  { code: 'co', name: 'Colorado' },      { code: 'mt', name: 'Montana' },
  { code: 'wy', name: 'Wyoming' },       { code: 'id', name: 'Idaho' },
  { code: 'ut', name: 'Utah' },          { code: 'nm', name: 'New Mexico' },
  { code: 'ca', name: 'California' },    { code: 'or', name: 'Oregon' },
  { code: 'wa', name: 'Washington' },    { code: 'pa', name: 'Pennsylvania' },
  { code: 'ny', name: 'New York' },      { code: 'nc', name: 'North Carolina' },
  { code: 'vt', name: 'Vermont' },       { code: 'mi', name: 'Michigan' },
  { code: 'wi', name: 'Wisconsin' },
];

export const cToF = (c) => c * 9 / 5 + 32;

// Every feature behind a URL, following the API's `next` links.
//
// The build runs unattended once a week, so it can afford to be patient: a busy
// or throttled USGS gets about four minutes to recover before the build gives up.
const WAITS_S = [5, 15, 30, 60, 120];
async function getAll(url) {
  const features = [];
  while (url) {
    const body = await get(url);
    // An error page or a changed format must fail the build, not empty the site.
    if (!Array.isArray(body?.features)) throw new Error(`USGS answered without features: ${url}`);
    features.push(...body.features);
    url = body.links?.find((l) => l.rel === 'next')?.href;
  }
  return features;
}

async function get(url) {
  let lastErr;
  for (let attempt = 0; attempt <= WAITS_S.length; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, WAITS_S[attempt - 1] * 1000));
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'trout-temps-build (+https://trout-temps.nickknows.net)' },
        signal: AbortSignal.timeout(90e3),
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      console.warn(`  USGS try ${attempt + 1} failed: ${e.message}`);
    }
  }
  throw new Error(`USGS request failed after ${WAITS_S.length + 1} tries: ${url}\n  ${lastErr.message}`);
}

// --- which gages to publish -------------------------------------------------

// Both of these are asked once for the whole country and shared by every state:
// unauthenticated callers get a limited number of requests an hour.
let national;
function nationalGages() {
  national ||= Promise.all([
    getAll(USGS.itemsUrl('combined-metadata', {
      parameter_code: '00010', data_type: 'Continuous values',
      properties: 'monitoring_location_id,monitoring_location_name,state_name,site_type_code,'
                + 'altitude,drainage_area,hydrologic_unit_code',
    })),
    getAll(USGS.itemsUrl('latest-continuous', {
      time: 'P1Y', properties: 'monitoring_location_id', skipGeometry: 'true',
    })),
  ]).then(([catalog, recent]) => ({
    catalog, active: new Set(recent.map((f) => f.properties.monitoring_location_id)),
  }));
  return national;
}

// The stream gages in a state with a temperature sensor that are still running.
//
// "Stream" is USGS's own site type (ST and its variants). Groundwater wells and
// reservoirs report temperature too, and a well called "29N.12W.22.1321A BLM-15
// CRN WELL" parses into a river name of exactly that shape, so for a while the
// site published a hundred pages titled "... Well River".
//
// "Still running" means the gage sent *anything* in the last year, not
// necessarily temperature: a creek whose thermometer is out for the winter keeps
// its page, and one dismantled in 2013 does not get one.
export function streamGages(catalog, active, { code, name }) {
  const out = new Map();
  for (const { properties: p, geometry } of catalog) {
    if (p.state_name !== name || !p.site_type_code?.startsWith('ST')) continue;
    if (!active.has(p.monitoring_location_id)) continue;
    const id = USGS.siteOf(p.monitoring_location_id);
    if (out.has(id)) continue;   // a gage can have several sensors
    out.set(id, {
      id,
      state: code,
      rawName: p.monitoring_location_name,
      lat: geometry?.coordinates?.[1] ?? null,
      lon: geometry?.coordinates?.[0] ?? null,
      elevationFt: p.altitude ?? null,
      drainageSqMi: p.drainage_area ?? null,
      huc: p.hydrologic_unit_code ?? null,
    });
  }
  return out;
}

// --- daily values: the month of numbers that gives each page something to say -

function isoDaysAgo(n) {
  return new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
}

async function fetchDailyStats(stateName) {
  return dailyStats(await getAll(USGS.itemsUrl('daily', {
    parameter_code: '00010', state_name: stateName, statistic_id: '00001,00002,00003',
    time: `${isoDaysAgo(DAYS)}/${isoDaysAgo(1)}`,
    properties: 'time_series_id,monitoring_location_id,statistic_id,time,value',
    skipGeometry: 'true',
  })));
}

const STATS = { '00001': 'max', '00002': 'min', '00003': 'mean' };

// Of several sensors at one gage, the one with the most days is used on its own:
// mixing them would count the same day twice.
function fullest(bySeries) {
  const [best] = [...bySeries].sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  return best ? best[1].sort((x, y) => (x.date < y.date ? -1 : 1)) : [];
}

export function dailyStats(features) {
  const raw = new Map();
  for (const { properties: p } of features) {
    const key = STATS[p.statistic_id];
    const c = USGS.tempC(p.value);
    if (!key || Number.isNaN(c)) continue;
    const id = USGS.siteOf(p.monitoring_location_id);
    if (!raw.has(id)) raw.set(id, { max: new Map(), min: new Map(), mean: new Map() });
    const series = raw.get(id)[key];
    if (!series.has(p.time_series_id)) series.set(p.time_series_id, []);
    series.get(p.time_series_id).push({ date: p.time.slice(0, 10), c });
  }
  const bySite = new Map([...raw].map(([id, e]) =>
    [id, { max: fullest(e.max), min: fullest(e.min), mean: fullest(e.mean) }]));
  // Collapse to the handful of figures the pages actually print.
  const out = new Map();
  for (const [id, e] of bySite) {
    const meanF = e.mean.map((d) => cToF(d.c));
    if (!e.max.length && !meanF.length) continue;

    // Not every gage publishes a daily maximum; some publish only the mean.
    // Counting threshold days off an absent maximum series gives zero, which
    // would tell an angler a creek averaging 70°F "stayed under 65°F every
    // day" — so when there is no maximum, the mean is what gets scored, and
    // the page says which it used.
    const usingMax = e.max.length > 0;
    const highs = usingMax ? e.max : e.mean;
    const highsF = highs.map((d) => cToF(d.c));

    const average = meanF.length ? meanF.reduce((a, b) => a + b, 0) / meanF.length : null;
    const lows = e.min.length ? e.min.map((d) => cToF(d.c)) : meanF;

    out.set(id, {
      days: highs.length,
      warmestF: highsF.length ? Math.max(...highsF) : null,
      coldestF: lows.length ? Math.min(...lows) : null,
      averageF: average,
      // What answers "can I fish it": how often the day's peak broke the line,
      // not whether it happened to be over it at one moment.
      daysOver65: highsF.filter((f) => f >= 65).length,
      daysOver60: highsF.filter((f) => f >= 60).length,
      // Oldest first, for the sparkline baked into the markup.
      dailyHighs: highs.map((d) => ({ date: d.date, f: Number(cToF(d.c).toFixed(1)) })),
      // 'max' when USGS published daily maxima, 'mean' when the daily average is
      // all there was. The prose and the chart caption both say so.
      highsFrom: usingMax ? 'max' : 'mean',
      lowsFrom: e.min.length ? 'min' : 'mean',
      lastDate: highs.length ? highs[highs.length - 1].date : null,
    });
  }
  return out;
}

// --- assembly ---------------------------------------------------------------

export async function collectState({ code, name }) {
  const [{ catalog, active }, stats] = await Promise.all([nationalGages(), fetchDailyStats(name)]);
  const gages = streamGages(catalog, active, { code, name });
  // Every state here has dozens. None means USGS changed something, and shipping
  // it would delete the state from the site while looking like success.
  if (!gages.size) throw new Error(`USGS lists no temperature gages in ${name}`);
  const rows = [];
  for (const [id, g] of gages) {
    const river = riverName(g.rawName, code);
    if (!river) continue;
    rows.push({
      ...g,
      stateName: name,
      station: stationName(g.rawName, code),
      river,
      riverSlug: slugify(river),
      stats: stats.get(id) || null,
    });
  }
  rows.sort((a, b) => a.station.localeCompare(b.station));
  return { code, name, gages: rows };
}

// Gages on the same watercourse, ordered so the page reads downstream-ish
// (upper gages are colder, and elevation is the only ordering key we have).
export function groupRivers(gages) {
  const bySlug = new Map();
  for (const g of gages) {
    const group = bySlug.get(g.riverSlug);
    if (group) group.gages.push(g);
    else bySlug.set(g.riverSlug, { slug: g.riverSlug, name: g.river, gages: [g] });
  }
  for (const r of bySlug.values()) {
    r.gages.sort((a, b) => (b.elevationFt ?? -1) - (a.elevationFt ?? -1)
                        || a.station.localeCompare(b.station));
  }
  return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}
