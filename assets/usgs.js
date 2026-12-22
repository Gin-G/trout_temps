// The one place that knows how to talk to the USGS Water Data API. The dashboard,
// the gage pages, the river pages and the build all go through it.
//
// A classic script that hangs one object off the global, so a browser can load it
// with a plain <script> and Node can load the same file with an import.
//
// Three things about the API that are easy to get wrong:
//   - it answers with one feature per *time series*, and a gage can have several
//     (a sensor at each depth, or a retired one next to its replacement);
//   - features arrive in no particular order;
//   - a reading that was suppressed (ice, a fault) has value null, and
//     Number(null) is 0 — which on this site would read as freezing water.
(function (root) {
  const BASE = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections';
  const TEMP = '00010';
  const MAX_ITEMS = 50000;   // the API's own ceiling for one page

  // USGS prefixes a site number with its agency. Ours are bare in every URL on
  // the site, so the USGS prefix comes off; the few run by someone else keep it.
  const siteOf = (locationId) => String(locationId).replace(/^USGS-/, '');
  const locationId = (site) => (/^[A-Z][A-Z0-9]*-/.test(site) ? site : 'USGS-' + site);

  function itemsUrl(collection, params) {
    return `${BASE}/${collection}/items?`
      + new URLSearchParams({ f: 'json', limit: MAX_ITEMS, ...params });
  }

  // Newest temperature per gage. `where` narrows it: state_name, bbox or
  // monitoring_location_id. A gage silent for over a year is not asked for: the
  // API remembers every sensor it ever had, back to the 2000s.
  function latestTempsUrl(where) {
    return itemsUrl('latest-continuous', { parameter_code: TEMP, time: 'P1Y', ...where });
  }

  // The readings do not say what the gage is called, what it measures or which
  // state it is in, so that is a second question.
  function gageInfoUrl(where) {
    return itemsUrl('combined-metadata', {
      parameter_code: TEMP, data_type: 'Continuous values',
      properties: 'monitoring_location_id,monitoring_location_name,site_type_code,state_name',
      skipGeometry: 'true', ...where,
    });
  }

  function reading(value) {
    if (value === null || value === undefined || value === '') return NaN;
    const n = Number(value);
    return n === -999999 ? NaN : n;
  }

  // Water, in °C. Anything outside this is a broken sensor.
  function tempC(value) {
    const c = reading(value);
    return c >= -50 && c <= 60 ? c : NaN;
  }

  // site -> { site, c, time, lat, lon }: one row per gage, freshest series wins.
  // When several report at the same moment the choice is by series id, so it is
  // the same sensor on every refresh.
  function latestBySite(body) {
    const best = new Map();
    for (const f of body?.features || []) {
      const p = f.properties || {};
      const c = tempC(p.value);
      if (!p.monitoring_location_id || !p.time || Number.isNaN(c)) continue;
      const site = siteOf(p.monitoring_location_id);
      const row = {
        site, c, time: p.time, at: Date.parse(p.time), series: p.time_series_id || '',
        lat: f.geometry?.coordinates?.[1] ?? NaN,
        lon: f.geometry?.coordinates?.[0] ?? NaN,
      };
      const prev = best.get(site);
      if (!prev || row.at > prev.at || (row.at === prev.at && row.series < prev.series)) best.set(site, row);
    }
    return best;
  }

  // site -> { name, state, stream }. "Stream" is USGS's own type, ST and its
  // variants; the rest are wells, lakes, springs and treatment plants.
  function gagesBySite(body) {
    return new Map((body?.features || []).map(({ properties: p }) => [siteOf(p.monitoring_location_id), {
      name: p.monitoring_location_name,
      state: p.state_name,
      stream: isStream(p.site_type_code),
    }]));
  }

  const isStream = (siteType) => /^ST(-|$)/.test(siteType || '');

  // Unauthenticated callers share an hourly allowance per network address, so
  // "429" is worth saying in words: waiting fixes it and Refresh does not.
  function check(res) {
    if (res.status === 429) throw new Error('USGS is limiting requests from your network; try again in an hour');
    if (!res.ok) throw new Error('USGS service returned ' + res.status);
    return res.json();
  }

  root.USGS = { itemsUrl, latestTempsUrl, gageInfoUrl, siteOf, locationId, reading, tempC,
                latestBySite, gagesBySite, isStream, check };
})(globalThis);
