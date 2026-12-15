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

async function fetchWithRetry(retries = 3, delayMs = 30000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(QUERY)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (err) {
      console.error(`Attempt ${attempt} failed: ${err.message}`);
      if (attempt === retries) throw err;
      console.log(`Retrying in ${delayMs / 1000}s...`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

async function fetchLibraries() {
  console.log('Querying Overpass API...');
  const data = await fetchWithRetry();

  const seen = new Set();
  const libraries = data.elements
    .map((el, index) => {
      const tags = el.tags || {};
      const lat = el.lat ?? el.center?.lat;
      const lng = el.lon ?? el.center?.lon;

      if (!lat || !lng) return null;

    // Skip non-public libraries (prisons, schools, private institutions)
    if (tags['access'] && tags['access'] !== 'yes' && tags['access'] !== 'public') return null;
    const operator = (tags['operator'] || '').toLowerCase();
    if (/correctional|prison|jail|detention|penitentiary/.test(operator)) return null;
    const name = (tags['name'] || '').toLowerCase();
    if (/correctional|prison|jail|detention|penitentiary/.test(name)) return null;

    // Skip entries missing city (not useful for location-based missions)
    if (!tags['addr:city']) return null;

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
    })
    .filter(Boolean)
    .filter(lib => {
      if (seen.has(lib.osmId)) return false;
      seen.add(lib.osmId);
      return true;
    });

  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/libraries.json', JSON.stringify(libraries, null, 2));
  console.log(`Written ${libraries.length} libraries to data/libraries.json`);
}

fetchLibraries().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
