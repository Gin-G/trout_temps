import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDashboard, flush, usgsPayload } from './harness.mjs';

const parse = (api, gages) => {
  const body = usgsPayload(gages);
  return api.parseSeries(body, USGS.gagesBySite(body));
};

test('classify puts each reading in the right band', () => {
  const { api } = loadDashboard();
  assert.equal(api.classify(45), 'safe');
  assert.equal(api.classify(59.9), 'safe');
  assert.equal(api.classify(60), 'caution');     // caution starts at 60
  assert.equal(api.classify(64.9), 'caution');
  assert.equal(api.classify(65), 'danger');      // the recovery threshold itself is a stop
  assert.equal(api.classify(80), 'danger');
});

test('badge wording matches the band', () => {
  const { api } = loadDashboard();
  assert.equal(api.badgeText('safe'), 'Safe');
  assert.equal(api.badgeText('caution'), 'Caution');
  assert.equal(api.badgeText('danger'), 'Not safe for trout');
});

test('a cluster takes the worst band it contains', () => {
  const { api } = loadDashboard();
  assert.equal(api.worstClass([{ cls: 'safe' }, { cls: 'safe' }]), 'safe');
  assert.equal(api.worstClass([{ cls: 'safe' }, { cls: 'caution' }]), 'caution');
  assert.equal(api.worstClass([{ cls: 'safe' }, { cls: 'danger' }, { cls: 'caution' }]), 'danger');
});

test('parseSeries reads a gage and converts to Fahrenheit', () => {
  const { api } = loadDashboard();
  const rows = parse(api, [{ name: 'SOUTH PLATTE RIVER', site: '06701900', c: 18.3 }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'SOUTH PLATTE RIVER');
  assert.equal(rows[0].site, '06701900');
  assert.equal(rows[0].c, 18.3);
  assert.ok(Math.abs(rows[0].f - 64.94) < 0.001);
  assert.equal(rows[0].cls, 'caution');
  assert.equal(rows[0].lat, 39.1);
  assert.equal(rows[0].lon, -105.2);
});

test('parseSeries drops gages with no usable reading', () => {
  const { api } = loadDashboard();
  const rows = parse(api, [
    // Number(null) is 0: a suppressed reading must not become 32°F water.
    { name: 'SUPPRESSED', site: '1', c: null },
    { name: 'SENTINEL', site: '2', c: -999999 },
    { name: 'BLANK', site: '3', c: '' },
    { name: 'JUNK', site: '4', c: 'n/a' },
    { name: 'BROKEN', site: '6', c: 180 },
    { name: 'GOOD', site: '5', c: 9.4 },
  ]);
  assert.deepEqual(rows.map(r => r.name), ['GOOD']);
});

test('a gage with several sensors is one row, from the freshest', () => {
  const { api } = loadDashboard();
  const sensors = [
    { name: 'FRYING PAN', site: '09080400', c: 3, ageHours: 5000, series: 'a' },   // retired
    { name: 'FRYING PAN', site: '09080400', c: 8.4, ageHours: 1, series: 'c' },
    { name: 'FRYING PAN', site: '09080400', c: null, ageHours: 0, series: 'd' },   // iced up
    { name: 'ROARING FORK', site: '09085000', c: 11 },
  ];
  // The API promises no order, so the answer cannot depend on it.
  for (const list of [sensors, [...sensors].reverse()]) {
    const rows = parse(api, list);
    assert.equal(rows.length, 2);
    assert.equal(rows.find(r => r.site === '09080400').c, 8.4);
  }
});

test('sensors that report together always resolve to the same one', () => {
  const at = '2026-12-22T17:00:00+00:00';
  const f = (id, value) => ({ properties: { time_series_id: id, monitoring_location_id: 'USGS-1', time: at, value } });
  assert.equal(USGS.latestBySite({ features: [f('b', '4'), f('a', '5')] }).get('1').c, 5);
  assert.equal(USGS.latestBySite({ features: [f('a', '5'), f('b', '4')] }).get('1').c, 5);
});

test('wells, lakes and springs are left out; every kind of stream stays', () => {
  const { api } = loadDashboard();
  const rows = parse(api, ['ST', 'ST-CA', 'ST-DCH', 'GW', 'LK', 'SP', 'ES', 'FA-STS']
    .map(type => ({ name: type, site: type, type })));
  assert.deepEqual(rows.map(r => r.name), ['ST', 'ST-CA', 'ST-DCH']);
});

test('no gage links to a page the build does not write', () => {
  const { api } = loadDashboard();
  const [here, nevada] = parse(api, [
    { name: 'HERE', site: '1', state: 'Colorado' },
    { name: 'TRUCKEE RV NR RENO, NV', site: '2', state: 'Nevada' },
  ]);
  assert.equal(api.detailLink(here), '/gage/1/');
  assert.equal(api.detailLink(nevada), '/detail.html?site=2&name=TRUCKEE+RV+NR+RENO%2C+NV');
  // Nothing known about it: the page that works for any gage is the safe link.
  const [unknown] = api.parseSeries(usgsPayload([{ site: '3' }]));
  assert.match(api.detailLink(unknown), /^\/detail\.html\?site=3&/);
});

test('a gage whose name did not arrive is still listed', () => {
  const { api } = loadDashboard();
  assert.equal(api.parseSeries(usgsPayload([{ site: '06701900', c: 9 }]))[0].name, 'Gage 06701900');
});

test('losing the names answer does not lose the readings', async () => {
  const fetchImpl = async (url) => (url.includes('combined-metadata')
    ? { ok: false, status: 503 }
    : { ok: true, json: async () => usgsPayload([{ name: 'X', site: '77', c: 9 }]) });
  const { api, nodes } = loadDashboard({ fetchImpl });
  await api.load({ force: true });
  assert.match(nodes.get('stations').innerHTML, /Gage 77/);
  assert.doesNotMatch(nodes.get('stations').innerHTML, /Couldn't reach/);
});

test('site numbers round-trip, including gages another agency runs', () => {
  assert.equal(USGS.siteOf('USGS-06701900'), '06701900');
  assert.equal(USGS.locationId('06701900'), 'USGS-06701900');
  assert.equal(USGS.siteOf('MN040-465652094394701'), 'MN040-465652094394701');
  assert.equal(USGS.locationId('MN040-465652094394701'), 'MN040-465652094394701');
});

test('parseSeries survives an empty or malformed payload', () => {
  const { api } = loadDashboard();
  assert.deepEqual(api.parseSeries({}), []);
  assert.deepEqual(api.parseSeries(null), []);
  assert.deepEqual(api.parseSeries({ features: [] }), []);
});

test('a gage with no coordinates parses but is not mappable', () => {
  const { api } = loadDashboard();
  const [row] = parse(api, [{ name: 'NO GEO', site: '7', geo: false }]);
  assert.ok(Number.isNaN(row.lat));
});

test('the remembered state is used when no state is in the URL', () => {
  const { api } = loadDashboard({ stored: { 'troutTemps.state': 'mt' } });
  assert.equal(api.initialState(), 'mt');
});

test('a state in the URL beats the remembered one', () => {
  const { api } = loadDashboard({ search: '?state=wy', stored: { 'troutTemps.state': 'mt' } });
  assert.equal(api.initialState(), 'wy');
});

test('an unknown state falls back rather than querying nonsense', () => {
  const { api } = loadDashboard({ search: '?state=zz', stored: { 'troutTemps.state': 'qq' } });
  assert.equal(api.initialState(), 'co');
});

test('loading a state remembers it', async () => {
  const { api, localStorage } = loadDashboard();
  api.els.state.value = 'id';
  await api.load();
  assert.equal(localStorage.getItem('troutTemps.state'), 'id');
});

test('gage links point at the built page for that gage', () => {
  // The generated /gage/<id>/ page is the indexable one, so the list and the map
  // send visitors and crawlers to the same URL.
  const { api } = loadDashboard({ search: '?state=nm' });
  api.els.state.value = 'nm';
  const href = api.detailLink({ hasPage: true, site: '08279500', name: 'RIO GRANDE DEL RANCHO' });
  assert.equal(href, '/gage/08279500/');
});

test('readings are cached per state until Refresh forces a re-fetch', async () => {
  let calls = 0;      // readings
  let names = 0;
  const fetchImpl = async (url) => {
    if (url.includes('combined-metadata')) names++; else calls++;
    return { ok: true, json: async () => usgsPayload([{ name: 'CACHED', site: '9', c: 10 }]) };
  };
  const { api } = loadDashboard({ fetchImpl });
  await flush();                       // the page's own startup load
  assert.equal(calls, 1);
  await api.load();                    // same state, still fresh
  assert.equal(calls, 1);
  await api.load({ force: true });     // Refresh
  assert.equal(calls, 2);
  api.els.state.value = 'mt';          // a different state is not cached yet
  await api.load();
  assert.equal(calls, 3);
  assert.equal(names, 2, 'names are asked for once per state, not on every refresh');
});

test('a failed fetch explains itself in the live region', async () => {
  const { api, nodes } = loadDashboard({ fetchImpl: async () => ({ ok: false, status: 503 }) });
  await api.load();
  assert.match(nodes.get('stations').innerHTML, /Couldn't reach the USGS service/);
  assert.match(nodes.get('status').textContent, /503/);
});

test('being rate-limited is explained, since Refresh will not fix it', async () => {
  const { api, nodes } = loadDashboard({ fetchImpl: async () => ({ ok: false, status: 429 }) });
  await api.load();
  assert.match(nodes.get('stations').innerHTML, /limiting requests from your network/);
});

test('a successful load announces the counts', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => usgsPayload([
      { name: 'COLD CREEK', site: '1', c: 8 },     // 46.4F safe
      { name: 'WARM CREEK', site: '2', c: 16 },    // 60.8F caution
      { name: 'HOT CREEK', site: '3', c: 20 },     // 68.0F danger
    ]),
  });
  const { api, nodes } = loadDashboard({ fetchImpl });
  await api.load({ force: true });
  assert.match(nodes.get('status').textContent, /3 gages reporting in Colorado: 1 safe, 1 caution, 1 over the threshold/);
  assert.equal(nodes.get('cTotal').textContent, 3);
  assert.match(nodes.get('stations').innerHTML, /COLD CREEK/);
});

test('timeAgo reads like a person wrote it', () => {
  const { api } = loadDashboard();
  const ago = ms => api.timeAgo(new Date(Date.now() - ms).toISOString());
  assert.equal(ago(10 * 1000), 'just now');
  assert.equal(ago(15 * 60 * 1000), '15 min ago');
  assert.equal(ago(3 * 3600 * 1000), '3 hr ago');
  assert.equal(ago(2 * 86400 * 1000), '2 d ago');
});

test('gages that overlap on screen collapse into one cluster pin', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => usgsPayload([{ name: 'ANY', site: '1', c: 10 }]),
  });
  const { api } = loadDashboard({ fetchImpl });
  // At the stub projection (100px per degree) a 54px cell is 0.54 degrees.
  const rows = [
    { site: '1', name: 'A', lat: 39.00, lon: -105.00, f: 50, cls: 'safe' },
    { site: '2', name: 'B', lat: 39.01, lon: -105.01, f: 52, cls: 'caution' },
    { site: '3', name: 'C', lat: 41.00, lon: -103.00, f: 55, cls: 'safe' },
  ];
  await api.load({ force: true });         // a rendered map is what holds project()
  const groups = api.clusterRows(rows, 7);
  assert.equal(groups.length, 2);
  const sizes = groups.map(g => g.length).sort();
  assert.deepEqual(sizes, [1, 2]);
});
