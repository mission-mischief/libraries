import fetch from 'node-fetch';
import fs from 'fs';

const OVERPASS_MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const STATES = [
  { code: 'AL', bbox: [30.1,-88.5,35.0,-84.9] },
  { code: 'AK', bbox: [54.5,-163.0,71.5,-129.0] },
  { code: 'AZ', bbox: [31.3,-114.8,37.0,-109.0] },
  { code: 'AR', bbox: [33.0,-94.6,36.5,-89.6] },
  { code: 'CA', bbox: [32.5,-124.5,42.0,-114.1] },
  { code: 'CO', bbox: [36.9,-109.1,41.0,-102.0] },
  { code: 'CT', bbox: [40.9,-73.7,42.1,-71.8] },
  { code: 'DE', bbox: [38.4,-75.8,39.8,-75.0] },
  { code: 'FL', bbox: [24.4,-87.6,31.0,-80.0] },
  { code: 'GA', bbox: [30.4,-85.6,35.0,-80.8] },
  { code: 'HI', bbox: [18.9,-160.3,22.2,-154.8] },
  { code: 'ID', bbox: [41.9,-117.2,49.0,-111.0] },
  { code: 'IL', bbox: [36.9,-91.5,42.5,-87.0] },
  { code: 'IN', bbox: [37.7,-88.1,41.8,-84.8] },
  { code: 'IA', bbox: [40.4,-96.6,43.5,-90.1] },
  { code: 'KS', bbox: [36.9,-102.1,40.0,-94.6] },
  { code: 'KY', bbox: [36.5,-89.6,39.1,-81.9] },
  { code: 'LA', bbox: [28.9,-94.0,33.0,-88.8] },
  { code: 'ME', bbox: [43.0,-71.1,47.5,-66.9] },
  { code: 'MD', bbox: [37.9,-79.5,39.7,-75.0] },
  { code: 'MA', bbox: [41.2,-73.5,42.9,-69.9] },
  { code: 'MI', bbox: [41.7,-90.4,48.3,-82.4] },
  { code: 'MN', bbox: [43.5,-97.2,49.4,-89.5] },
  { code: 'MS', bbox: [30.1,-91.7,35.0,-88.1] },
  { code: 'MO', bbox: [35.9,-95.8,40.6,-89.1] },
  { code: 'MT', bbox: [44.3,-116.0,49.0,-104.0] },
  { code: 'NE', bbox: [39.9,-104.1,43.0,-95.3] },
  { code: 'NV', bbox: [35.0,-120.0,42.0,-114.0] },
  { code: 'NH', bbox: [42.7,-72.6,45.3,-70.6] },
  { code: 'NJ', bbox: [38.9,-75.6,41.4,-73.9] },
  { code: 'NM', bbox: [31.3,-109.1,37.0,-103.0] },
  { code: 'NY', bbox: [40.5,-79.8,45.0,-71.9] },
  { code: 'NC', bbox: [33.8,-84.3,36.6,-75.5] },
  { code: 'ND', bbox: [45.9,-104.1,49.0,-96.6] },
  { code: 'OH', bbox: [38.4,-84.8,42.0,-80.5] },
  { code: 'OK', bbox: [33.6,-103.0,37.0,-94.4] },
  { code: 'OR', bbox: [41.9,-124.6,46.3,-116.5] },
  { code: 'PA', bbox: [39.7,-80.5,42.3,-74.7] },
  { code: 'RI', bbox: [41.1,-71.9,42.0,-71.1] },
  { code: 'SC', bbox: [32.0,-83.4,35.2,-78.5] },
  { code: 'SD', bbox: [42.5,-104.1,45.9,-96.4] },
  { code: 'TN', bbox: [34.9,-90.3,36.7,-81.6] },
  { code: 'TX', bbox: [25.8,-106.6,36.5,-93.5] },
  { code: 'UT', bbox: [36.9,-114.1,42.0,-109.0] },
  { code: 'VT', bbox: [42.7,-73.4,45.0,-71.5] },
  { code: 'VA', bbox: [36.5,-83.7,39.5,-75.2] },
  { code: 'WA', bbox: [45.5,-124.8,49.0,-116.9] },
  { code: 'WV', bbox: [37.2,-82.6,40.6,-77.7] },
  { code: 'WI', bbox: [42.5,-92.9,47.1,-86.8] },
  { code: 'WY', bbox: [40.9,-111.1,45.0,-104.1] },
  { code: 'PR', bbox: [17.9,-65.1,18.6,-64.5] },
];

const CHECKPOINT_FILE = 'data/checkpoint-libraries.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function slugify(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function buildQuery(bbox) {
  const b = bbox.join(',');
  return `[out:json][timeout:60];
(
  node["amenity"="library"](${b});
  way["amenity"="library"](${b});
  relation["amenity"="library"](${b});
);
out center tags;`;
}

async function queryOverpass(query) {
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const res = await fetch(mirror, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('json')) return res.json();
      console.error(`  ${mirror} → HTTP ${res.status}`);
    } catch (e) {
      console.error(`  ${mirror} → ${e.message}`);
    }
  }
  throw new Error('All mirrors failed');
}

async function main() {
  let checkpoint = {};
  if (fs.existsSync(CHECKPOINT_FILE)) {
    checkpoint = JSON.parse(fs.readFileSync(CHECKPOINT_FILE, 'utf8'));
    console.log(`Resuming from checkpoint — ${Object.keys(checkpoint).length} states done`);
  }

  const today = new Date().toISOString().split('T')[0];
  const seen = new Set();
  const libraries = [];

  for (const records of Object.values(checkpoint)) {
    for (const r of records) {
      if (!seen.has(r.osmId)) { seen.add(r.osmId); libraries.push(r); }
    }
  }

  for (let i = 0; i < STATES.length; i++) {
    const { code, bbox } = STATES[i];
    if (checkpoint[code]) { process.stdout.write(`${code} ✓ (cached)\n`); continue; }

    process.stdout.write(`${code} (${i + 1}/${STATES.length})... `);
    try {
      const json = await queryOverpass(buildQuery(bbox));
      const stateRecords = [];

      for (const el of json.elements) {
        const tags = el.tags || {};
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (!lat || !lng) continue;

        if (tags['access'] && tags['access'] !== 'yes' && tags['access'] !== 'public') continue;
        const operator = (tags['operator'] || '').toLowerCase();
        const name = (tags['name'] || '').toLowerCase();
        if (/correctional|prison|jail|detention|penitentiary/.test(operator + name)) continue;

        const osmId = `${el.type}/${el.id}`;
        if (seen.has(osmId)) continue;
        seen.add(osmId);

        const city  = tags['addr:city']  || null;
        const state = tags['addr:state'] || code;

        const record = {
          id:          `lib_${slugify(state)}_${slugify(city)}_${String(el.id).slice(-6)}`,
          name:        tags['name'] || 'Unknown Library',
          type:        'library',
          address:     tags['addr:housenumber'] && tags['addr:street']
                         ? `${tags['addr:housenumber']} ${tags['addr:street']}`.trim()
                         : tags['addr:street'] || null,
          city,
          state,
          zip:         tags['addr:postcode'] || null,
          lat,
          lng,
          phone:       tags['phone'] || tags['contact:phone'] || null,
          website:     tags['website'] || tags['contact:website'] || null,
          hasEvents:   false,
          osmId,
          lastUpdated: today,
        };

        stateRecords.push(record);
        libraries.push(record);
      }

      checkpoint[code] = stateRecords;
      fs.mkdirSync('data', { recursive: true });
      fs.writeFileSync(CHECKPOINT_FILE, JSON.stringify(checkpoint, null, 2));
      console.log(`${stateRecords.length} libraries`);
    } catch (e) {
      console.log(`FAILED — ${e.message}`);
    }

    if (i < STATES.length - 1) await sleep(10000);
  }

  fs.writeFileSync('data/libraries.json', JSON.stringify(libraries, null, 2));
  console.log(`\nWrote ${libraries.length} libraries to data/libraries.json`);
  if (fs.existsSync(CHECKPOINT_FILE)) fs.unlinkSync(CHECKPOINT_FILE);
}

main().catch(err => { console.error('Fatal error:', err); process.exit(1); });
