import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamGages, dailyStats, cToF } from '../build/usgs.mjs';

// --- which gages get a page -------------------------------------------------

// Everything reporting water temperature in a state is not the same question as
// "where is there a trout stream". Groundwater wells report it too, and a well
// named "29N.12W.22.1321A BLM-15 CRN WELL" parses into a river of that name —
// which is how the site came to publish a hundred pages titled "... Well River".

const CO = { code: 'co', name: 'Colorado' };
const entry = (site, extra = {}) => ({
  properties: { monitoring_location_id: `USGS-${site}`, monitoring_location_name: 'BIG THOMPSON NR ESTES PARK, CO',
                state_name: 'Colorado', site_type_code: 'ST', altitude: 7500, drainage_area: 137,
                hydrologic_unit_code: '10190006', ...extra },
  geometry: { coordinates: [-105.5, 40.4] },
});
const running = (...sites) => new Set(sites.map((s) => `USGS-${s}`));

test('only what USGS types as a stream is published', () => {
  const got = streamGages([entry('1'), entry('2', { site_type_code: 'GW' }), entry('3', { site_type_code: 'LK' }),
                           entry('4', { site_type_code: 'ST-CA' }), entry('5', { site_type_code: null })],
                          running('1', '2', '3', '4', '5'), CO);
  assert.deepEqual([...got.keys()], ['1', '4']);
});

test('a gage that has sent nothing for a year is left out', () => {
  assert.deepEqual([...streamGages([entry('1'), entry('2')], running('2'), CO).keys()], ['2']);
});

test('gages in another state are left out', () => {
  assert.equal(streamGages([entry('1', { state_name: 'Wyoming' })], running('1'), CO).size, 0);
});

test('several sensors make one gage, with where it is and how high', () => {
  const got = streamGages([entry('1'), entry('1')], running('1'), CO);
  assert.deepEqual([...got.values()], [{
    id: '1', state: 'co', rawName: 'BIG THOMPSON NR ESTES PARK, CO', lat: 40.4, lon: -105.5,
    elevationFt: 7500, drainageSqMi: 137, huc: '10190006',
  }]);
});

// --- a month of daily figures ------------------------------------------------

const day = (stat, date, value, series = stat) => ({ properties: {
  monitoring_location_id: 'USGS-1', time_series_id: series, statistic_id: stat, time: date, value } });

test('daily figures are ordered by date whatever order they arrive in', () => {
  const s = dailyStats([day('00001', '2026-08-03', '20'), day('00001', '2026-08-01', '10'),
                        day('00001', '2026-08-02', '15')]).get('1');
  assert.deepEqual(s.dailyHighs.map((d) => d.date), ['2026-08-01', '2026-08-02', '2026-08-03']);
  assert.equal(s.lastDate, '2026-08-03');
  assert.equal(s.warmestF, cToF(20));
  assert.equal(s.daysOver65, 1);
});

test('a missing daily value is skipped, not read as freezing', () => {
  const s = dailyStats([day('00002', '2026-08-01', '12'), day('00002', '2026-08-02', null),
                        day('00003', '2026-08-01', '14')]).get('1');
  assert.equal(s.coldestF, cToF(12));
});

test('two sensors at a gage do not count the same day twice', () => {
  const s = dailyStats([day('00001', '2026-08-01', '20', 'b'), day('00001', '2026-08-01', '9', 'a'),
                        day('00001', '2026-08-02', '21', 'b')]).get('1');
  assert.equal(s.days, 2);
  assert.deepEqual(s.dailyHighs.map((d) => d.f), [68, 69.8]);
});

test('a gage with no daily maximum is scored on its mean, and says so', () => {
  const s = dailyStats([day('00003', '2026-08-01', '21')]).get('1');
  assert.equal(s.highsFrom, 'mean');
  assert.equal(s.daysOver65, 1);
});
