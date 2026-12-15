# [missionmischief-libraries](https://github.com/mission-mischief/libraries) — Repo Roadmap & Handoff Notes

## What This Repo Is

This is a standalone data repo for Mission Mischief.
It collects every public library in the USA, stores them as a flat JSON file,
and serves them via GitHub Pages so the Mission Mischief game can fetch them
with a single HTTP request at zero cost.

No database. No API keys. No AWS. Just a JSON file on GitHub Pages.

---

## How Mission Mischief Uses This

The game fetches this URL:
```
https://mission-mischief.github.io/libraries/data/libraries.json
```

It caches the result in localStorage with a timestamp.
If the cache is older than 24 hours it re-fetches.
The card engine filters by player lat/lng + selected radius to find nearby libraries.
A random nearby library gets injected into the mission card as the real location.

---

## Repo Structure

```
libraries/
├── data/
│   └── libraries.json        # The output — served via GitHub Pages
├── scripts/
│   └── fetch-libraries.js    # Node script — runs the Overpass query + processes output
├── .github/
│   └── workflows/
│       └── refresh.yml       # GitHub Action — runs weekly, commits updated libraries.json
└── ROADMAP.md                # This file
```

---

## Data Source

**Overpass API (OpenStreetMap)**
- Free, no account needed, no API key
- Endpoint: `https://overpass-api.de/api/interpreter`
- Coverage: near-complete for US public libraries
- Returns: name, lat, lng, address fields, website, opening hours

---

## The Overpass Query

```
[out:json][timeout:120];
area["ISO3166-1"="US"]->.usa;
(
  node["amenity"="library"](area.usa);
  way["amenity"="library"](area.usa);
  relation["amenity"="library"](area.usa);
);
out center tags;
```

- `out center` — for ways/relations, returns the center point lat/lng instead of full geometry
- `tags` — returns all OSM tags (name, website, address fields, etc.)
- Timeout 120 — this is a large query, needs extra time
- Expect ~17,000-20,000 results for the full USA

---

## Output Schema

Each entry in `libraries.json`:

```json
{
  "id": "lib_ca_riverside_001",
  "name": "Riverside Public Library",
  "type": "library",
  "address": "3581 Mission Inn Ave",
  "city": "Riverside",
  "state": "CA",
  "zip": "92501",
  "lat": 33.9806,
  "lng": -117.3755,
  "website": "https://www.riversideca.gov/library",
  "hasEvents": false,
  "osmId": "node/123456789",
  "lastUpdated": "2025-01-01"
}
```

- `id` — generated: `lib_[state]_[city-slug]_[index]`
- `hasEvents` — defaults false, gets set to true by missionmischief-events repo when events are found
- `osmId` — keep for deduplication on future runs
- `website` — may be null if OSM doesn't have it, that's fine

The full file is a JSON array:
```json
[
  { ...library1 },
  { ...library2 }
]
```

---

## The Fetch Script — scripts/fetch-libraries.js

This is a Node.js script. It:
1. Sends the Overpass query
2. Parses the response
3. Maps OSM tags to our schema
4. Deduplicates by osmId
5. Writes `data/libraries.json`

### OSM tag mapping
OSM uses these address tags:
- `addr:street` → address
- `addr:city` → city
- `addr:state` → state
- `addr:postcode` → zip
- `name` → name
- `website` or `contact:website` → website
- `lat`/`lon` from geometry (or `center.lat`/`center.lon` for ways)

### Dependencies needed
```json
{
  "dependencies": {
    "node-fetch": "^3.0.0"
  }
}
```

### Script outline
```js
import fetch from 'node-fetch';
import fs from 'fs';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

const QUERY = `
[out:json][timeout:120];
area["ISO3166-1"="US"]->.usa;
(
  node["amenity"="library"](area.usa);
  way["amenity"="library"](area.usa);
  relation["amenity"="library"](area.usa);
);
out center tags;
`;

async function fetchLibraries() {
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    body: 'data=' + encodeURIComponent(QUERY)
  });

  const data = await response.json();
  const libraries = data.elements.map((el, index) => {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;

    // Skip if no coordinates
    if (!lat || !lng) return null;

    const city = tags['addr:city'] || '';
    const state = tags['addr:state'] || '';
    const citySlug = city.toLowerCase().replace(/[^a-z0-9]/g, '');
    const stateSlug = state.toLowerCase().replace(/[^a-z0-9]/g, '');

    return {
      id: `lib_${stateSlug}_${citySlug}_${index}`,
      name: tags['name'] || 'Unknown Library',
      type: 'library',
      address: tags['addr:street'] || '',
      city,
      state,
      zip: tags['addr:postcode'] || '',
      lat,
      lng,
      website: tags['website'] || tags['contact:website'] || null,
      hasEvents: false,
      osmId: `${el.type}/${el.id}`,
      lastUpdated: new Date().toISOString().split('T')[0]
    };
  }).filter(Boolean);

  // Deduplicate by osmId
  const seen = new Set();
  const deduped = libraries.filter(lib => {
    if (seen.has(lib.osmId)) return false;
    seen.add(lib.osmId);
    return true;
  });

  fs.writeFileSync('data/libraries.json', JSON.stringify(deduped, null, 2));
  console.log(`Written ${deduped.length} libraries to data/libraries.json`);
}

fetchLibraries().catch(console.error);
```

---

## GitHub Action — .github/workflows/refresh.yml

```yaml
name: Refresh Libraries Data

on:
  schedule:
    - cron: '0 4 * * 1'   # Every Monday 4AM UTC
  workflow_dispatch:        # Allow manual trigger

jobs:
  refresh:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Install dependencies
        run: npm install

      - name: Fetch libraries from Overpass
        run: node scripts/fetch-libraries.js

      - name: Commit updated data
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "github-actions[bot]@users.noreply.github.com"
          git add data/libraries.json
          git diff --staged --quiet || git commit -m "chore: refresh libraries data $(date -u +%Y-%m-%d)"
          git push
```

- `workflow_dispatch` allows manual trigger from GitHub UI for first run
- Only commits if data actually changed (the `git diff --staged --quiet` check)
- Runs Monday mornings so fresh data is ready for the week

---

## GitHub Pages Setup

After creating the repo on GitHub:
1. Go to repo Settings → Pages
2. Source: Deploy from branch
3. Branch: `main`, folder: `/` (root)
4. Save

The file will be live at:
`https://mission-mischief.github.io/libraries/data/libraries.json`

Add a `_config.yml` at root to prevent Jekyll processing:
```yaml
# _config.yml
plugins: []
```

Also add a `.nojekyll` file at root (empty file, just needs to exist).

---

## package.json

```json
{
  "name": "missionmischief-libraries",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "fetch": "node scripts/fetch-libraries.js"
  },
  "dependencies": {
    "node-fetch": "^3.3.2"
  }
}
```

---

## First Run Checklist

- [ ] Create repo on GitHub as `missionmischief-libraries`
- [ ] Enable GitHub Pages (Settings → Pages → main branch)
- [ ] Add `.nojekyll` file at root
- [ ] Add `_config.yml` at root
- [ ] Copy `scripts/fetch-libraries.js` from this roadmap
- [ ] Copy `package.json` from this roadmap
- [ ] Run `npm install`
- [ ] Run `npm run fetch` locally to seed initial data
- [ ] Commit and push `data/libraries.json`
- [ ] Add `.github/workflows/refresh.yml`
- [ ] Trigger manual workflow run to verify Action works
- [ ] Confirm JSON is live at GitHub Pages URL
- [ ] Test fetch from Mission Mischief: `fetch('https://mission-mischief.github.io/libraries/data/libraries.json')`

---

## Connection to missionmischief-events

The events repo needs the library website URLs from this data.
When the events crawler runs, it reads `libraries.json`, extracts all `website` fields,
and uses those as the seed list for library event scraping.

When events are found for a library, the events repo sets `hasEvents: true`
for that library's ID. Mission Mischief checks `hasEvents` when filtering
locations for event-type missions.

---

## Known Limitations

- OSM coverage is ~95% for US public libraries — some small rural branches may be missing
- Website field is missing for ~30% of entries — that's fine, location data still works
- Address fields vary in completeness — lat/lng is the source of truth for distance queries
- Overpass can be slow or timeout under heavy load — the script should retry on failure

---

## Status
- [ X ] Repo created on GitHub
- [ ] Initial data seeded
- [ ] GitHub Action running
- [ ] GitHub Pages live
- [ ] Confirmed fetchable from Mission Mischief
