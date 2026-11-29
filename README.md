# Plane Finder ✈️

A live map of the aircraft flying above you, built as an installable web app (PWA) for iPhone.

**Open it:** https://jayabalanvinothkumar.github.io/PlaneFinder/

## Add it to your iPhone home screen
1. Open the link above in **Safari** (not Chrome; only Safari can install home-screen apps on iOS).
2. Tap the **Share** button (square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**, then **Add**.
4. Open **Plane Finder** from your home screen and tap **Allow** when it asks for your location.

It then opens full screen like a normal app.

## What it does
- Opens on a full-screen map centred on your location, with the aircraft around you.
- Real, live ADS-B positions refreshed every 8 seconds, with smooth movement in between.
- Plane icons rotate with the heading and are coloured by altitude (orange low, purple high). Helicopters and light aircraft get their own icons.
- Tap a plane for callsign, airline, route (from → to), photo, altitude, speed, heading, climb/descent, distance from you, squawk, aircraft type, registration and country.
- **Follow** keeps the map on the selected plane and draws its trail.
- **Nearby** list (☰) sorted by distance from you, with search and Airborne / Military filters.
- Map styles: dark, light and satellite (layers button).

## Data
All sources are free and need no API key.

| Purpose | Source |
|---|---|
| Live positions | [adsb.lol](https://adsb.lol) → [airplanes.live](https://airplanes.live) → [adsb.fi](https://adsb.fi) → [OpenSky Network](https://opensky-network.org) (automatic failover) |
| Route and airline | [adsbdb.com](https://www.adsbdb.com) |
| Aircraft photos | [planespotters.net](https://www.planespotters.net) |
| Map | [OpenFreeMap](https://openfreemap.org) vector maps (© OpenMapTiles, data © OpenStreetMap) with English place names; satellite imagery © Esri. No API keys. |

Route information comes from a community database and can occasionally be outdated for a callsign.

## The relay (required once)
The live position feeds don't send CORS headers, so a web page can't read them directly
(checked by `.github/workflows/check-sources.yml`). A tiny free Cloudflare Worker relays them:

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Start with Hello World** → name it `planefinder-relay` → **Deploy**.
2. **Edit code**, replace everything with [`worker/cloudflare-worker.js`](worker/cloudflare-worker.js), then **Deploy**.
3. Its URL goes into `DEFAULT_PROXY` in `app.js` (currently `https://planefinder-relay.vinoth-jey.workers.dev`).

To try a different relay on one device, open the app with `?proxy=https://...workers.dev` (`?proxy=` clears it).

## Development
Plain HTML, CSS and JavaScript with [Leaflet](https://leafletjs.com) vendored in `vendor/`. No build step.

```
python3 -m http.server 8000   # then open http://localhost:8000
```

Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`.
