# AGENTS.md

Trout Temps: a static site that reads live USGS water-temperature gages and flags rivers safe / caution / stop for trout against the 60°F / 65°F cutoffs, plus ~3,000 build-time generated river, gage and town pages for search.

Project status, goals and the open to-do list live in [IDEA.md](IDEA.md). The IdeaBRD tracker app reads and writes that file, so keep its YAML frontmatter (`status`, `progress`) and the `## Todos` checkbox list format intact when you edit it, and tick or add to-dos there when your change completes or creates one. The project is marked `done` (one open to-do: watching Search Console), so treat changes as maintenance.

## Stack

- Plain HTML/CSS/JS, no framework and no npm dependencies (no `package.json`). Leaflet 1.9.4 vendored in `vendor/leaflet/`.
- Page generator and tests: Node 22+ ES modules (`node:test`).
- `build/social-card.py`: Python + Pillow, run by hand only.
- Served by `nginxinc/nginx-unprivileged:1.27-alpine` on port 8080; Helm chart on K3s behind Traefik.
- All data comes from the USGS services, fetched from the browser at runtime and by the generator at build time. No backend, database or API key.

## Layout

- `trout_temps.html`: the dashboard (list + map), served as `/`. Its app logic is the last inline `<script>`.
- `detail.html`: legacy query-string gage view, kept for existing links.
- `assets/`: CSS/JS shared by the dashboard, `detail.html` and every generated page (`gage.js`, `live.js`, ...). `usgs.js` is the only code that builds USGS URLs or reads its answers; the build imports it too. Bump `?v=` on a script tag when changing one of these: Cloudflare keeps the old copy for four hours, and it caches a 404 too, so never request a new asset before its deploy is live.
- `build/`: generator. `generate.mjs` (entry), `usgs.mjs` (fetch/parse), `rivers.mjs` (name parsing/slugs), `places.mjs` (town pages), `templates.mjs` (HTML), `social-card.py`.
- `tests/`: `node:test` suite; `harness.mjs` extracts the inline script and runs shipped code against a stub DOM.
- `nginx.conf`, `security-headers.conf`: server config baked into the image (CSP, headers, `/healthz`, caching).
- `helm_trout/`: chart (deployment, service, Traefik ingress, HTTPS-redirect middleware).
- `dist/`: generator output and the image's document root. Not in git.

## Build

```bash
node build/generate.mjs                    # full site into dist/ (reads USGS live; network required)
node build/generate.mjs --states co,mt     # subset for a quick loop
# other flags: --out <dir>, --cache <dir>
docker build -t trout-temps .              # COPYs dist/, so generate first or the build fails
```

## Test

```bash
node --test tests/*.test.mjs
```

No network needed. CI also lints nginx config by mounting `nginx.conf` and `security-headers.conf` into `nginxinc/nginx-unprivileged:1.27-alpine` and running `nginx -t` (see `.github/workflows/cicd.yaml`).

## Run locally

```bash
node build/generate.mjs --states co
python3 -m http.server -d dist 8000
```

Opening `trout_temps.html` directly works for the dashboard only; gage links point at `/gage/<id>/`, so the rest needs a document root.

## Deploy

`.github/workflows/cicd.yaml` runs on push to `main` (paths: `*.html`, images, nginx configs, `Dockerfile`, `assets/`, `build/`, `vendor/`, `tests/`), on a weekly cron (Mondays 09:17 UTC) and manually:

1. `test`: `node --test`, then the nginx lint.
2. `build-image-update-helm`: generate `dist/`, build and push `ncging/trout-temps:YYYY-MM-DD.HH.MM` (+ `latest`), `sed` the tag into `helm_trout/values.yaml`, bump the chart patch `version` and `appVersion` in `helm_trout/Chart.yaml`, commit and push back to `main` (skipped when nothing changed).

The weekly run exists to refresh the month of readings baked into the generated pages and the sitemap dates. The cluster side (Argo CD Application or similar) is not in this repo. The live site is `trout-temps.nickknows.net` (`app.fqdn` in values).

## Conventions

- Don't hand-edit the image tag, chart `version` or `appVersion`; CI owns them. Rebase over the CI bump commits.
- Keep logic in the files that ship (`assets/*.js`, the inline dashboard script, `build/*.mjs`); the tests run that exact source, so don't add a second copy.
- Any new third-party origin must be added to the CSP in `security-headers.conf`. The current CSP allows only USGS, CARTO and Google Analytics.
- `security-headers.conf` is included in each `location` block because nginx drops inherited `add_header`. Re-include it in any new location.
- `social-card.png` is committed; re-run `python3 build/social-card.py` only when the palette or headline changes.
- No linter or formatter is configured.

## Gotchas

- USGS rejects bounding boxes over 25 square degrees; `boundingBox()` clamps to that and rounds corners to one decimal (also keeps the visitor's position out of URLs).
- Gages with a newest reading over a day old are "not reporting": no verdict, excluded from summary counts.
- The threshold is scored against the daily mean when a gage publishes no daily max.
- Town pages need at least three gages within 40 miles; overlapping towns are clustered.
- nginx uses relative redirects so trailing-slash 301s don't leak the container port.
- The `generate.mjs` header comment mentions `--offline`, but `parseArgs` doesn't implement it.

## Other docs

- [README.md](README.md): layout, generated page URLs, towns, near-me, dev loop.
