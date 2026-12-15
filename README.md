# missionmischief-libraries

A static data repo containing every public library in the USA, served as a single JSON file via GitHub Pages.

Used by [Mission Mischief](https://github.com/mission-mischief) — a location-based mission card game. The game filters libraries by the player's location and radius, then injects a nearby library as the real-world destination for a mission.

## Data

`data/libraries.json` — ~19,000 US public libraries with name, coordinates, address, and website.

Live URL:
```
https://mission-mischief.github.io/libraries/data/libraries.json
```

Refreshed automatically every Monday via GitHub Actions.

## Usage

```js
const res = await fetch('https://mission-mischief.github.io/libraries/data/libraries.json');
const libraries = await res.json();
```

## Running locally

```bash
npm install
npm run fetch
```

## Attribution

Library data sourced from [OpenStreetMap](https://www.openstreetmap.org/) via the [Overpass API](https://overpass-api.de/).
© OpenStreetMap contributors — data available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/).

## License

Code in this repo is licensed under [MIT](./LICENSE).
Data in `data/libraries.json` is derived from OpenStreetMap and remains under ODbL.
