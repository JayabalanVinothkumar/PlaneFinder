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
- Real, live ADS-B positions refreshed every 5 seconds, with smooth movement in between.
- Plane icons rotate with the heading and are coloured by altitude (orange low, purple high). Helicopters and light aircraft get their own icons.
- Tap a plane for callsign, airline, route (from → to), photo, altitude, speed, heading, climb/descent, distance from you, squawk, aircraft type, registration and country.
- **Follow** keeps the map on the selected plane and draws its trail.
- **Nearby** list (☰) sorted by distance from you, with search and Airborne / Military filters.
- Map styles: dark, light and satellite (layers button).

## Data
All sources are free and need no API key. The app uses the first one that answers and switches automatically if one is down:

| Purpose | Source |
|---|---|
| Live positions | [adsb.lol](https://adsb.lol) → [airplanes.live](https://airplanes.live) → [adsb.fi](https://adsb.fi) → [OpenSky Network](https://opensky-network.org) |
| Route and airline | [adsbdb.com](https://www.adsbdb.com) |
| Aircraft photos | [planespotters.net](https://www.planespotters.net) |
| Map | © OpenStreetMap contributors, © CARTO, Esri imagery |

Route information comes from a community database and can occasionally be outdated for a callsign.

## Optional CORS proxy
The data sources allow browser requests directly. If one ever stops doing so, deploy `worker/cloudflare-worker.js` as a free Cloudflare Worker and open the app once with
`?proxy=https://<your-worker>.workers.dev` appended to the URL. The setting is remembered on that device (`?proxy=` with nothing after it clears it).

## Development
Plain HTML, CSS and JavaScript with [Leaflet](https://leafletjs.com) vendored in `vendor/`. No build step.

```
python3 -m http.server 8000   # then open http://localhost:8000
```

Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`.
