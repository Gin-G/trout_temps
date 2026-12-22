---
status: done
progress: 100
---

# Trout Temps

<!--
IdeaBRD parses this file. It is the source of truth for this idea's tile:
the app re-reads it on every open and commits its own edits back here, so
the shape below matters more than it looks. Anything the parser
(backend/app/ideafile.py) can't read is dropped silently.

  frontmatter  status: one of idea, active, paused, done. progress: 0-100.
               Any other key is ignored.
  # heading    The idea title (first H1).
  prose        Everything outside the Todos section becomes the tile's
               notes, shown on the board — so keep it short. Documentation
               written here is published, not filed away.
  ## Todos     That heading exactly (or "## To-Dos"); "## ToDo", "## TODO"
               and "## Tasks" do not match and the whole list is lost.
               Inside it, only "- [ ] open" / "- [x] done" lines survive:
               sub-headings and blank-line grouping are discarded, and a
               wrapped item is cut at the line break, so keep each to-do on
               one line. The next "## " heading ends the list.
  (#12)        A to-do ending in an issue reference is backed by that issue
               in this repo. The issue wins: its title becomes the to-do's
               text and its open/closed state the checkbox, both here and on
               the board. Ticking the box in the app closes the issue.

Working in this repo? This file is the to-do list — use it rather than
starting a parallel one. Tick items off as you finish them, add new ones as
you find them, and keep status/progress honest: a TODO.md, a plan in a chat
window or a checklist in a commit message is invisible to everyone reading
the board. For work worth assigning, discussing, or writing up at length,
open a real issue and append its "(#12)" to the line — the item is then
tracked by number instead of text, and the issue holds the detail this file
has no room for (prose here is published to the board, not filed away).

To-dos without an issue are matched to the board by exact text, so rewording
one replaces it rather than editing it in place — expect a checked item to
come back unchecked if you reword it. Issue-backed to-dos are matched by
number instead, so keep the "(#12)" and reword freely; drop the reference and
the item becomes an ordinary to-do again (the issue itself is left alone).

HTML comments are stripped on read, so this block never reaches the board.
-->

Water-temperature dashboard for fly fishers: pulls live USGS gage readings (parameter 00010) and flags each river safe, caution or stop against the 65°F coldwater-trout recovery threshold, so you know whether to fish a stretch or leave it alone. A state-wide list/map view, a page for every river and every gage with a month of daily readings baked into the markup, and 7-day charts for temperature, discharge, gage height, turbidity and dissolved oxygen — served by nginx-unprivileged on K3s.

Live at https://trout-temps.nickknows.net. Everything talks to USGS directly from the browser, so there is no API key, no database and nothing to keep in sync; Leaflet is vendored into the image, and the CSP is pinned to the USGS, CARTO and Google Analytics origins the pages actually use. A build step reads USGS ahead of time and writes ~3,150 river, gage and town pages so a search for a specific river has something to match — the dashboard alone was one URL whose river names only ever arrived over fetch. Each town page opens with a small map drawn straight into the HTML, no tiles and no script, because those are the pages people land on cold. The deployment runs unprivileged and read-only on K3s with probes and resource limits, and the page logic — classification, USGS parsing, chart scaling, caching, clustering, river-name parsing and the page templates — is covered by a node --test suite that runs the shipped scripts.

## Todos

- [x] Single-page dashboard reading the USGS Instantaneous Values service for parameter 00010
- [x] Safe / caution / stop classification with the 60°F and 65°F cutoffs, in both °F and °C
- [x] State selector across the 15 main trout states, name filter, and coldest/warmest/A–Z sort
- [x] Summary strip counting reporting gages in each band for the whole state
- [x] De-duplicate gages that report multiple sub-series for the same site
- [x] List/map toggle with a Leaflet map, temperature-labelled pins colour-coded by band, and popups
- [x] Light CARTO basemap and auto-fit bounds to the gages in view
- [x] Per-gage detail page with a current-reading hero card and verdict badge
- [x] Hand-rolled SVG line/area charts for temp, discharge, gage height, turbidity and dissolved oxygen
- [x] 65°F threshold line drawn into the temperature chart and forced into its y-range
- [x] Graceful empty and error states for gages that report nothing in the last 7 days
- [x] nginx-unprivileged container on 8080 with CSP, security headers, gzip, /healthz and server_tokens off
- [x] Dockerfile serving trout_temps.html as index.html so the dashboard is the site root
- [x] GitHub Actions: parse the inline page scripts, lint nginx.conf in the shipping base image
- [x] GitHub Actions: build and push ncging/trout-temps on a dated tag plus latest, bump values.yaml, push back
- [x] Helm chart with deployment, ClusterIP service, Traefik ingress, cert-manager TLS and an HTTPS-redirect middleware
- [x] Fix the 502 by matching the service port to nginx-unprivileged's 8080
- [x] Move the ingress from the nginx class to traefik to match the cluster
- [x] Fix the detail page back link, which points at trout-temps.html and 404s — it should be /
- [x] Add liveness and readiness probes on /healthz, which the container serves but nothing checks
- [x] Add resource requests and limits and a securityContext to the deployment
- [x] Make the CI Helm bump tolerate an unchanged tag, since git commit -a fails the job on an empty diff
- [x] Add a favicon from idea_logo.png so every page load stops 404ing on /favicon.ico
- [x] Drop the unused CELSIUS_THRESHOLD constant, which holds a Fahrenheit value and is never read
- [x] Self-host Leaflet and the basemap CSS so the CSP can drop unpkg entirely
- [x] Remember the last selected state in localStorage instead of always opening on Colorado
- [x] Carry the selected state back from the detail page so "All gages" returns to where you were
- [x] Cluster or thin the map pins in states where gages sit on top of each other
- [x] Add real tests for classify, the USGS response parsing and the chart scaling, not just a syntax parse
- [x] Cache USGS responses briefly in the page so a filter or sort change stops refetching the state
- [x] Announce loading and error states to screen readers with aria-live
- [x] Bump the Helm chart version in CI alongside the image tag
- [x] Google Analytics (gtag.js) on both pages, with the CSP openings it needs
- [x] Site logo beside the dashboard headline, shared with the favicon and apple-touch icon
- [x] Re-apply the security headers inside every location block, since nginx drops inherited add_header
- [x] Re-fit the map when the map view is opened, so pins are not framed by a zero-size container
- [x] Call out the per-species angling thresholds from the Keep Fish Wet review on the dashboard
- [x] Generate a page per river and per gage from USGS, so a search for one river has something to match
- [x] Split the shared gage CSS and JS out of detail.html so 1,450 generated pages don't each carry a copy
- [x] Sitemap index over pages, rivers and gages, and a weekly CI rebuild so the baked readings stay current
- [x] Score the threshold against the daily mean when a gage publishes no daily maximum, instead of counting zero days over 65°F
- [x] Relative redirects in nginx, so the trailing-slash 301 stops pointing at the container's own port
- [x] Verify the site in Google Search Console and submit /sitemap.xml
- [x] Mark gages whose newest reading is over a day old as not reporting, drop their safety verdict, sink them below the live ones and keep them out of the summary counts
- [x] "Near me": read a box around the visitor instead of a state, sorted by distance, so the closest cold water is not hidden by a state line
- [x] Add a 1200x630 social card image so the pages get a large summary card instead of the square one
- [x] A page per fishing town listing every gage within 40 miles, so "near me" has a crawlable equivalent
- [x] Grey the stale gages down on the map and put them in their own section at the end of the list
- [x] Cluster the town pages that overlap heavily, so two towns 8 miles apart do not publish the same list twice
- [x] Draw the place pages a small static map, since they are the pages people land on cold
- [x] Link /near/ from the dashboard, which named /rivers/ twice and the town index not at all
- [x] Link every gage page to the nearest gages on other rivers, so the deepest pages are not dead ends
- [x] Move the build and every live page to the USGS Water Data API before waterservices.usgs.gov is switched off on 2027-02-22
- [x] Leave wells, lakes and springs off the dashboard, which linked them to pages that were never built
- [ ] Watch Search Console Performance for the first impressions on a river query, and see which of the three page types earns them
