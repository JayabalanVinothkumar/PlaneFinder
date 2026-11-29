/* Plane Finder: live aircraft above you. No build step, no API keys. */
(() => {
  "use strict";

  // ---------- Config ----------
  const REFRESH_MS = 8000;          // poll interval for live positions
  const STALE_MS = 45000;           // drop aircraft not reported for this long
  const MAX_EXTRAPOLATE_S = 20;     // dead-reckoning cap between updates
  const DEFAULT_CENTER = [50.11, 8.68]; // Frankfurt, used if location is unavailable
  const DEFAULT_ZOOM = 10;

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };

  // The live ADS-B feeds don't send CORS headers, so browsers can't call them directly.
  // A tiny Cloudflare Worker (worker/cloudflare-worker.js) relays them. DEFAULT_PROXY is
  // baked in; ?proxy=https://other.workers.dev overrides it on one device (?proxy= clears it).
  const DEFAULT_PROXY = "https://planefinder-relay.vinoth-jey.workers.dev";
  const qs = new URLSearchParams(location.search);
  if (qs.has("proxy")) store.set("proxy", qs.get("proxy") || null);
  const PROXY = store.get("proxy", null) || DEFAULT_PROXY || null;

  // ---------- Data sources (all free, keyless, community ADS-B networks) ----------
  const readsb = (name, urlFn, site) => ({
    name, site,
    url: urlFn,
    parse: (j) => (j.ac || j.aircraft || []).map(normReadsb).filter(Boolean),
  });
  // Order: adsb.lol answers through the relay; adsb.fi blocks Cloudflare Workers (bot check), so it is last of the readsb feeds.
  const SOURCES = [
    readsb("adsb.lol", (la, lo, r) => `https://api.adsb.lol/v2/point/${la}/${lo}/${r}`, "https://adsb.lol"),
    readsb("airplanes.live", (la, lo, r) => `https://api.airplanes.live/v2/point/${la}/${lo}/${r}`, "https://airplanes.live"),
    readsb("adsb.fi", (la, lo, r) => `https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/${r}`, "https://adsb.fi"),
    {
      name: "OpenSky", site: "https://opensky-network.org",
      url: (la, lo, r) => {
        la = +la; lo = +lo;
        const dLat = r / 60, dLon = r / (60 * Math.max(0.2, Math.cos(la * Math.PI / 180)));
        return `https://opensky-network.org/api/states/all?lamin=${(la - dLat).toFixed(3)}&lomin=${(lo - dLon).toFixed(3)}&lamax=${(la + dLat).toFixed(3)}&lomax=${(lo + dLon).toFixed(3)}`;
      },
      parse: (j) => (j.states || []).map(normOpenSky).filter(Boolean),
    },
  ];
  let sourceIdx = store.get("sourceIdx3", 0) % SOURCES.length;

  function normReadsb(a) {
    if (a.lat == null || a.lon == null) return null;
    const ground = a.alt_baro === "ground";
    return {
      hex: String(a.hex || "").toLowerCase(),
      callsign: (a.flight || "").trim(),
      reg: a.r || "",
      type: a.t || "",
      desc: a.desc || "",
      operator: a.ownOp || "",
      lat: a.lat, lon: a.lon,
      alt: ground ? 0 : (typeof a.alt_baro === "number" ? a.alt_baro : (a.alt_geom ?? null)),
      ground,
      gs: a.gs ?? null,
      track: a.track ?? a.true_heading ?? a.mag_heading ?? null,
      vr: a.baro_rate ?? a.geom_rate ?? null,
      squawk: a.squawk || "",
      category: a.category || "",
      mil: !!(a.dbFlags & 1),
      seen: a.seen_pos ?? a.seen ?? 0,
      country: countryFromHex(a.hex),
    };
  }
  function normOpenSky(s) {
    if (s[5] == null || s[6] == null) return null;
    const now = Date.now() / 1000;
    return {
      hex: String(s[0]).toLowerCase(),
      callsign: (s[1] || "").trim(),
      reg: "", type: "", desc: "", operator: "",
      lat: s[6], lon: s[5],
      alt: s[8] ? 0 : (s[7] != null ? s[7] * 3.28084 : (s[13] != null ? s[13] * 3.28084 : null)),
      ground: !!s[8],
      gs: s[9] != null ? s[9] * 1.943844 : null,
      track: s[10],
      vr: s[11] != null ? s[11] * 196.8504 : null,
      squawk: s[14] || "",
      category: "", mil: false,
      seen: s[3] ? Math.max(0, now - s[3]) : 0,
      country: s[2] || countryFromHex(s[0]),
    };
  }

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 0) => n == null || Number.isNaN(n) ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
  const R_KM = 6371;
  const toRad = (d) => d * Math.PI / 180, toDeg = (r) => r * 180 / Math.PI;
  function distKm(a, b) {
    const dLat = toRad(b[0] - a[0]), dLon = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin(toRad(b[1] - a[1])) * Math.cos(toRad(b[0]));
    const x = Math.cos(toRad(a[0])) * Math.sin(toRad(b[0])) - Math.sin(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.cos(toRad(b[1] - a[1]));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }
  function move(lat, lon, brg, km) {
    const d = km / R_KM, t = toRad(brg), p1 = toRad(lat), l1 = toRad(lon);
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
    const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [toDeg(p2), ((toDeg(l2) + 540) % 360) - 180];
  }
  const compass = (deg) => deg == null ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Altitude → colour, warm near the ground, cool high up.
  const ALT_STOPS = [[0, 20], [2000, 32], [4000, 43], [6000, 54], [8000, 72], [10000, 100], [15000, 150], [25000, 200], [35000, 260], [42000, 300]];
  function altColor(p) {
    if (p.ground) return "#9aa3b5";
    if (p.alt == null) return "#c7cede";
    const a = Math.max(0, p.alt);
    let h = ALT_STOPS[ALT_STOPS.length - 1][1];
    for (let i = 0; i < ALT_STOPS.length - 1; i++) {
      const [a0, h0] = ALT_STOPS[i], [a1, h1] = ALT_STOPS[i + 1];
      if (a <= a1) { h = h0 + (h1 - h0) * (a - a0) / (a1 - a0); break; }
    }
    return `hsl(${h.toFixed(0)} 90% 58%)`;
  }

  const SHAPES = {
    jet: "M12 1.5c.7 0 1.2 1 1.2 2.3v5.4l8.3 4.8v2.1l-8.3-2.6v5.1l2.6 1.9v1.6L12 21.1l-3.8 1v-1.6l2.6-1.9v-5.1l-8.3 2.6v-2.1l8.3-4.8V3.8c0-1.3.5-2.3 1.2-2.3z",
    light: "M12 3c.6 0 1 .6 1 1.4V9h8v2.2l-8 .8v6l3 1.2V21h-8v-1.8l3-1.2v-6l-8-.8V9h8V4.4C11 3.6 11.4 3 12 3z",
    heli: "M12 6.5a3 3 0 0 1 3 3V14a3 3 0 0 1-2 2.8V22h-2v-5.2A3 3 0 0 1 9 14V9.5a3 3 0 0 1 3-3zM3 4.6l.9-.9L12 8.6l8.1-4.9.9.9-8 5.9-8 5.9-.9-.9 7.2-5z",
  };
  function shapeFor(p) {
    if (p.category === "A7") return "heli";
    if (p.category === "A1" || p.category === "B1" || p.category === "B4") return "light";
    return "jet";
  }
  function planeSvg(p, size = 34) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="transform:rotate(${(p.track ?? 0).toFixed(0)}deg)"><path d="${SHAPES[shapeFor(p)]}" fill="${altColor(p)}" stroke="rgba(0,0,0,.55)" stroke-width=".8" stroke-linejoin="round"/></svg>`;
  }

  // viaProxy: live feeds go through the Worker; adsbdb/planespotters allow CORS and go direct.
  async function fetchJSON(url, ms = 9000, viaProxy = false) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const u = viaProxy && PROXY ? `${PROXY.replace(/\/$/, "")}/?url=${encodeURIComponent(url)}` : url;
      const r = await fetch(u, { signal: ctl.signal, cache: "no-store" });
      if (!r.ok) {
        let body = "";
        try { body = (await r.text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120); } catch { /* ignore */ }
        const e = new Error(`HTTP ${r.status}${body ? ` · ${body}` : ""}`); e.status = r.status; throw e;
      }
      return await r.json();
    } finally { clearTimeout(t); }
  }

  // ---------- Map ----------
  const map = L.map("map", { zoomControl: false, attributionControl: true, worldCopyJump: true, preferCanvas: false })
    .setView(store.get("view", null)?.c || DEFAULT_CENTER, store.get("view", null)?.z || DEFAULT_ZOOM);

  // Vector basemaps from OpenFreeMap (free, no key) drawn with MapLibre, so labels can be
  // switched to English. Satellite is Esri World Imagery with the same English labels on top.
  const OFM = "https://tiles.openfreemap.org/styles/";
  const OFM_ATTR = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const NAME_EN = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];
  const styleCache = {};
  async function loadStyle(id) {
    if (!styleCache[id]) styleCache[id] = fetch(OFM + id, { cache: "force-cache" }).then((r) => { if (!r.ok) throw new Error(`style ${r.status}`); return r.json(); });
    return JSON.parse(JSON.stringify(await styleCache[id]));
  }
  // Show English names where OpenStreetMap has them (Munich, Cologne…), local names otherwise.
  function englishLabels(style) {
    for (const l of style.layers) {
      const tf = l.layout && l.layout["text-field"];
      if (tf && /name/.test(JSON.stringify(tf))) l.layout["text-field"] = NAME_EN;
    }
    return style;
  }
  function satelliteStyle(dark) {
    const keep = new Set(["symbol"]);
    const labels = dark.layers.filter((l) => keep.has(l.type) && !/oneway|poi|housenumber/.test(l.id));
    const lines = dark.layers.filter((l) => /^boundary_(country|state)/.test(l.id));
    return {
      ...dark,
      sources: {
        ...dark.sources,
        esri: { type: "raster", tileSize: 256, maxzoom: 18, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics",
          tiles: ["https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"] },
      },
      layers: [{ id: "esri", type: "raster", source: "esri" }, ...lines, ...labels],
    };
  }
  function vectorLayer(build) {
    const layer = L.maplibreGL({ style: { version: 8, sources: {}, layers: [] }, attribution: OFM_ATTR, interactive: false });
    build().then((style) => { const m = layer.getMaplibreMap && layer.getMaplibreMap(); if (m) m.setStyle(style); else layer.options.style = style; })
      .catch(() => toast("Couldn't load the map style. Check your connection."));
    return layer;
  }
  const BASEMAPS = [
    { name: "Dark", theme: "dark", layer: () => vectorLayer(async () => englishLabels(await loadStyle("dark"))) },
    { name: "Light", theme: "light", layer: () => vectorLayer(async () => englishLabels(await loadStyle("liberty"))) },
    { name: "Satellite", theme: "dark", layer: () => vectorLayer(async () => satelliteStyle(englishLabels(await loadStyle("dark")))) },
  ];
  let baseIdx = store.get("base", 0) % BASEMAPS.length;
  let baseLayer = null;
  function applyBase() {
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = BASEMAPS[baseIdx].layer().addTo(map);
    document.documentElement.dataset.theme = BASEMAPS[baseIdx].theme;
    document.querySelector('meta[name="theme-color"]').content = BASEMAPS[baseIdx].theme === "light" ? "#f1f5f9" : "#0b1020";
  }
  applyBase();
  map.attributionControl.setPrefix(false);

  // ---------- State ----------
  const planes = new Map(); // hex -> { p, t0, marker, trail: [[lat,lon]], lastSeen }
  let me = null;            // [lat, lon]
  let meMarker = null, meAccuracy = null;
  let selected = null;      // hex
  let following = false;
  let trailLine = null;
  let lastOk = 0, inflight = false, timer = null, failCount = 0;
  const lastErrors = {};
  const filters = { air: true, mil: false };

  // ---------- Location ----------
  function setMe(lat, lon, acc) {
    me = [lat, lon];
    if (!meMarker) {
      meMarker = L.marker(me, { icon: L.divIcon({ className: "", html: '<div class="me"><div class="halo"></div><div class="core"></div></div>', iconSize: [20, 20], iconAnchor: [10, 10] }), interactive: false, zIndexOffset: -1000 }).addTo(map);
      meAccuracy = L.circle(me, { radius: acc || 50, color: "#5b9dff", weight: 1, opacity: 0.4, fillOpacity: 0.06, interactive: false }).addTo(map);
    } else {
      meMarker.setLatLng(me);
      meAccuracy.setLatLng(me).setRadius(acc || 50);
    }
  }
  function locate(center = true) {
    if (!("geolocation" in navigator)) { toast("Location isn't available on this device."); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMe(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        if (center) { following = false; updateFollowBtn(); map.flyTo(me, Math.max(map.getZoom(), DEFAULT_ZOOM), { duration: 0.8 }); }
        refresh();
      },
      (err) => {
        toast(err.code === 1 ? locationHelp() : "Couldn't get your location. Showing the last map area. Tap ◎ to try again.", err.code === 1 ? 12000 : 5000);
        refresh();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }
  // Browsers remember a "Don't allow" per site and won't ask again, so tell people where to undo it.
  function locationHelp() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    if (ios) {
      return standalone
        ? "Location is blocked. iPhone Settings › Privacy & Security › Location Services: turn it on, and set Safari Websites to “While Using”. Then fully close and reopen Plane Finder and tap ◎."
        : "Location is blocked for this site. In Safari tap “aA” in the address bar › Website Settings › Location › Allow. Also check Settings › Privacy & Security › Location Services › Safari Websites = “While Using”. Then tap ◎.";
    }
    if (/Android/.test(ua)) return "Location is blocked for this site. Tap the icon left of the address › Permissions › Location › Allow, then tap ◎.";
    return "Location is blocked for this site. Click the icon left of the address bar › Location › Allow, reload the page, then click ◎. Showing Frankfurt for now.";
  }
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition((pos) => setMe(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy), () => {}, { enableHighAccuracy: false, maximumAge: 30000 });
  }

  // ---------- Fetch loop ----------
  function queryRadiusNm() {
    const c = map.getCenter(), ne = map.getBounds().getNorthEast();
    const km = distKm([c.lat, c.lng], [ne.lat, ne.lng]);
    return Math.round(Math.min(250, Math.max(10, km / 1.852)));
  }

  async function refresh() {
    clearTimeout(timer);
    if (document.visibilityState === "hidden") return;
    if (inflight) { timer = setTimeout(refresh, 1000); return; }
    inflight = true;
    const c = map.getCenter();
    const la = c.lat.toFixed(4), lo = c.lng.toFixed(4), r = queryRadiusNm();
    let got = null, used = null;
    for (let i = 0; i < SOURCES.length && !got; i++) {
      const src = SOURCES[(sourceIdx + i) % SOURCES.length];
      try {
        const j = await fetchJSON(src.url(la, lo, r), 9000, true);
        if (!j || !(Array.isArray(j.ac) || Array.isArray(j.aircraft) || "states" in j)) {
          throw new Error(String(j?.msg || j?.message || j?.error || j?.detail || "unexpected reply").slice(0, 120));
        }
        got = src.parse(j);
        used = (sourceIdx + i) % SOURCES.length;
      } catch (e) { lastErrors[src.name] = e.name === "AbortError" ? "timed out" : (e.message || "network/CORS error"); }
    }
    inflight = false;
    if (got) {
      if (used !== sourceIdx) { sourceIdx = used; store.set("sourceIdx3", used); }
      failCount = 0; lastOk = Date.now();
      for (const k in lastErrors) delete lastErrors[k];
      ingest(got);
      setStatus("live");
    } else {
      failCount++;
      setStatus("err");
      if (failCount === 2 && !PROXY) toast("Live data needs the relay (proxy) set up. See the README.");
    }
    timer = setTimeout(refresh, got ? REFRESH_MS : Math.min(30000, REFRESH_MS * 2 ** failCount));
  }

  function ingest(list) {
    const now = Date.now();
    for (const p of list) {
      if (!p.hex) continue;
      const t0 = now - (p.seen || 0) * 1000;
      let e = planes.get(p.hex);
      if (!e) {
        e = { p, t0, trail: [], lastSeen: now, marker: null };
        planes.set(p.hex, e);
      } else {
        // keep enrichment fields we already learned
        for (const k of ["reg", "type", "desc", "operator"]) if (!p[k] && e.p[k]) p[k] = e.p[k];
        e.p = p; e.t0 = t0; e.lastSeen = now;
      }
      const last = e.trail[e.trail.length - 1];
      if (!last || last[0] !== p.lat || last[1] !== p.lon) { e.trail.push([p.lat, p.lon]); if (e.trail.length > 400) e.trail.shift(); }
    }
    for (const [hex, e] of planes) {
      if (now - e.lastSeen > STALE_MS && hex !== selected) { if (e.marker) map.removeLayer(e.marker); planes.delete(hex); }
    }
    tick();
    if (listOpen()) renderList();
  }

  // Current (extrapolated) position of an aircraft
  function posOf(e, now = Date.now()) {
    const p = e.p;
    if (p.ground || !p.gs || p.gs < 30 || p.track == null) return [p.lat, p.lon];
    const dt = Math.min(MAX_EXTRAPOLATE_S, Math.max(0, (now - e.t0) / 1000));
    return move(p.lat, p.lon, p.track, p.gs * 1.852 * dt / 3600);
  }

  function visible(p) {
    if (filters.air && p.ground) return false;
    if (filters.mil && !p.mil) return false;
    return true;
  }

  function tick() {
    const now = Date.now();
    const showLabels = map.getZoom() >= 9;
    map.getContainer().classList.toggle("map-hide-labels", !showLabels);
    for (const [hex, e] of planes) {
      const p = e.p;
      const show = visible(p) || hex === selected;
      if (!show) { if (e.marker) { map.removeLayer(e.marker); e.marker = null; } continue; }
      const ll = posOf(e, now);
      if (!e.marker) {
        e.marker = L.marker(ll, {
          icon: L.divIcon({ className: "", html: `<div class="plane">${planeSvg(p)}<span class="lbl">${esc(p.callsign || p.reg || hex.toUpperCase())}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
          keyboard: false, riseOnHover: true,
        }).addTo(map);
        e.marker.on("click", () => select(hex));
        e.sig = sig(p);
      } else {
        e.marker.setLatLng(ll);
        const s = sig(p);
        if (s !== e.sig) {
          e.sig = s;
          const el = e.marker.getElement();
          if (el) {
            const svg = el.querySelector("svg"), path = el.querySelector("path"), lbl = el.querySelector(".lbl");
            svg.style.transform = `rotate(${(p.track ?? 0).toFixed(0)}deg)`;
            path.setAttribute("fill", altColor(p));
            path.setAttribute("d", SHAPES[shapeFor(p)]);
            lbl.textContent = p.callsign || p.reg || hex.toUpperCase();
          }
        }
      }
      const el = e.marker.getElement();
      if (el) el.firstChild.classList.toggle("sel", hex === selected);
      e.marker.setZIndexOffset(hex === selected ? 10000 : Math.round((p.alt || 0) / 10));
    }
    if (selected) {
      const e = planes.get(selected);
      if (e) {
        const pts = e.trail.concat([posOf(e, now)]);
        if (!trailLine) trailLine = L.polyline(pts, { color: altColor(e.p), weight: 3, opacity: 0.85, interactive: false }).addTo(map);
        else trailLine.setLatLngs(pts).setStyle({ color: altColor(e.p) });
        if (following) map.panTo(pts[pts.length - 1], { animate: true, duration: 0.9, noMoveStart: true });
        if (sheetOpen()) fillDetails(e, false);
      }
    }
    updateCount();
  }
  const sig = (p) => `${Math.round(p.track ?? 0)}|${altColor(p)}|${p.callsign}|${shapeFor(p)}`;

  function updateCount() {
    let n = 0;
    for (const e of planes.values()) if (visible(e.p)) n++;
    if (lastOk) $("statusText").textContent = `${n} aircraft`;
  }

  function setStatus(s) {
    const dot = $("statusDot");
    dot.className = "dot " + (s === "live" ? "live" : s === "err" ? "err" : "");
    if (s === "err") {
      const limited = Object.values(lastErrors).some((v) => /429|key|limit/i.test(v));
      $("statusText").textContent = limited ? "Feed limit · tap" : lastOk ? "Reconnecting…" : "No data · tap";
    }
  }

  // ---------- Selection & details ----------
  function select(hex) {
    selected = hex;
    closeList();
    const e = planes.get(hex);
    if (!e) return;
    if (trailLine) { map.removeLayer(trailLine); trailLine = null; }
    fillDetails(e, true);
    openSheet();
    tick();
    enrich(e);
  }
  function deselect() {
    selected = null; following = false; updateFollowBtn();
    if (trailLine) { map.removeLayer(trailLine); trailLine = null; }
    closeSheet();
    tick();
  }

  function fillDetails(e, full) {
    const p = e.p, now = Date.now();
    const ll = posOf(e, now);
    $("dCallsign").textContent = p.callsign || p.reg || p.hex.toUpperCase();
    const sub = [e.airline, p.desc || p.type].filter(Boolean).join(" · ");
    $("dSub").textContent = sub || (p.mil ? "Military aircraft" : "Aircraft");
    if (p.ground) { $("dAlt").textContent = "Ground"; $("dAlt2").textContent = ""; }
    else { $("dAlt").textContent = p.alt == null ? "—" : `${fmt(p.alt)} ft`; $("dAlt2").textContent = p.alt == null ? "" : `${fmt(p.alt * 0.3048)} m`; }
    $("dSpd").textContent = p.gs == null ? "—" : `${fmt(p.gs)} kt`;
    $("dSpd2").textContent = p.gs == null ? "" : `${fmt(p.gs * 1.852)} km/h`;
    $("dHdg").textContent = p.track == null ? "—" : `${fmt(p.track)}°`;
    $("dHdg2").textContent = compass(p.track);
    $("dVs").textContent = p.vr == null ? "—" : `${p.vr > 0 ? "+" : ""}${fmt(p.vr)}`;
    $("dVs2").textContent = p.vr == null ? "" : (Math.abs(p.vr) < 250 ? "ft/min · level" : p.vr > 0 ? "ft/min · climbing" : "ft/min · descending");
    if (me) {
      const d = distKm(me, ll);
      $("dDist").textContent = `${fmt(d, d < 10 ? 1 : 0)} km`;
      $("dDist2").textContent = `${compass(bearing(me, ll))} of you`;
    } else { $("dDist").textContent = "—"; $("dDist2").textContent = ""; }
    $("dSqk").textContent = p.squawk || "—";
    $("dSqk2").textContent = ({ "7500": "hijack", "7600": "radio failure", "7700": "emergency", "7000": "VFR", "2000": "IFR default" })[p.squawk] || "";
    $("dType").textContent = e.typeName || p.desc || p.type || "—";
    $("dReg").textContent = p.reg || e.regName || "—";
    $("dCountry").textContent = p.country || e.countryName || "—";
    $("dOp").textContent = p.operator || e.ownerName || e.airline || "—";
    $("dHex").textContent = p.hex.toUpperCase().replace(/^~/, "");
    const age = Math.round((now - e.t0) / 1000);
    $("dSeen").textContent = age <= 2 ? "just now" : `${age}s ago`;
    if (full) {
      $("lnkMore").href = `https://globe.adsb.lol/?icao=${encodeURIComponent(p.hex.replace(/^~/, ""))}`;
      if (!e.route) $("dRoute").hidden = true;
      if (!e.photo) $("dPhotoWrap").hidden = true;
    }
    if (e.route) {
      $("dRoute").hidden = false;
      $("dFrom").textContent = e.route.from.iata || e.route.from.icao || "—";
      $("dFromCity").textContent = e.route.from.city || "";
      $("dTo").textContent = e.route.to.iata || e.route.to.icao || "—";
      $("dToCity").textContent = e.route.to.city || "";
    }
    if (e.photo && $("dPhoto").dataset.hex !== p.hex) {
      $("dPhoto").dataset.hex = p.hex;
      $("dPhoto").src = e.photo.src;
      $("dPhotoCredit").innerHTML = e.photo.credit;
      $("dPhotoWrap").hidden = false;
    }
  }

  // Route (adsbdb.com) and photo (planespotters.net). Best effort, cached per aircraft.
  async function enrich(e) {
    const p = e.p, hex = p.hex.replace(/^~/, "");
    if (e.enriched) return;
    e.enriched = true;
    const jobs = [];
    if (p.callsign) {
      jobs.push(fetchJSON(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(p.callsign)}`, 7000).then((j) => {
        const fr = j?.response?.flightroute;
        if (!fr) return;
        const ap = (a) => ({ iata: a?.iata_code, icao: a?.icao_code, city: a?.municipality || a?.name });
        e.route = { from: ap(fr.origin), to: ap(fr.destination) };
        if (fr.airline?.name) e.airline = fr.airline.name;
      }).catch(() => {}));
    }
    jobs.push(fetchJSON(`https://api.adsbdb.com/v0/aircraft/${hex}`, 7000).then((j) => {
      const a = j?.response?.aircraft;
      if (!a) return;
      e.typeName = [a.manufacturer, a.type].filter(Boolean).join(" ");
      e.regName = a.registration;
      e.ownerName = a.registered_owner;
      e.countryName = a.registered_owner_country_name;
      if (!e.photo && a.url_photo) e.photo = e.photo || { src: a.url_photo_thumbnail || a.url_photo, credit: "Photo via adsbdb.com", weak: true };
    }).catch(() => {}));
    jobs.push(fetchJSON(`https://api.planespotters.net/pub/photos/hex/${hex}`, 7000).then((j) => {
      const ph = j?.photos?.[0];
      if (!ph) return;
      e.photo = { src: ph.thumbnail_large?.src || ph.thumbnail?.src, credit: `© ${esc(ph.photographer)} · <a href="${esc(ph.link)}" target="_blank" rel="noopener">Planespotters</a>` };
    }).catch(() => {}));
    await Promise.all(jobs);
    if (selected === p.hex) fillDetails(e, false);
  }

  // ---------- Sheets ----------
  const sheet = $("sheet"), listSheet = $("listSheet");
  const sheetOpen = () => sheet.classList.contains("open");
  const listOpen = () => listSheet.classList.contains("open");
  function openSheet() { sheet.classList.add("open"); sheet.setAttribute("aria-hidden", "false"); document.body.classList.add("sheet-open"); }
  function closeSheet() { sheet.classList.remove("open"); sheet.setAttribute("aria-hidden", "true"); if (!listOpen()) document.body.classList.remove("sheet-open"); }
  function openList() { if (sheetOpen()) deselect(); listSheet.classList.add("open"); listSheet.setAttribute("aria-hidden", "false"); document.body.classList.add("sheet-open"); renderList(); }
  function closeList() { listSheet.classList.remove("open"); listSheet.setAttribute("aria-hidden", "true"); if (!sheetOpen()) document.body.classList.remove("sheet-open"); $("search").blur(); }

  function renderList() {
    const q = $("search").value.trim().toUpperCase();
    const ref = me || [map.getCenter().lat, map.getCenter().lng];
    const rows = [];
    for (const e of planes.values()) {
      const p = e.p;
      if (!visible(p)) continue;
      if (q && ![p.callsign, p.reg, p.type, p.hex, p.desc].some((v) => String(v || "").toUpperCase().includes(q))) continue;
      const ll = posOf(e);
      rows.push({ e, d: distKm(ref, ll), b: bearing(ref, ll) });
    }
    rows.sort((a, b) => a.d - b.d);
    $("listSub").textContent = `${rows.length} aircraft · closest to ${me ? "you" : "map centre"} first`;
    $("list").innerHTML = rows.length ? rows.slice(0, 150).map(({ e, d, b }) => {
      const p = e.p;
      const meta = [p.type || p.desc, p.reg, p.country].filter(Boolean).join(" · ");
      const alt = p.ground ? "Ground" : p.alt == null ? "—" : `${fmt(p.alt)} ft`;
      return `<li data-hex="${esc(p.hex)}"><div class="ico">${planeSvg(p, 20)}</div>
        <div class="main"><div class="cs">${esc(p.callsign || p.reg || p.hex.toUpperCase())}</div><div class="meta">${esc(meta || "Unknown type")}</div></div>
        <div class="right">${fmt(d, d < 10 ? 1 : 0)} km ${compass(b)}<small>${alt} · ${p.gs == null ? "—" : fmt(p.gs) + " kt"}</small></div></li>`;
    }).join("") : `<li class="empty">${lastOk ? "No aircraft match." : "Waiting for live data…"}</li>`;
  }
  $("list").addEventListener("click", (ev) => {
    const li = ev.target.closest("li[data-hex]");
    if (!li) return;
    const hex = li.dataset.hex, e = planes.get(hex);
    if (!e) return;
    map.flyTo(posOf(e), Math.max(map.getZoom(), 10), { duration: 0.7 });
    select(hex);
  });
  $("search").addEventListener("input", renderList);
  document.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
    const k = c.dataset.filter; filters[k] = !filters[k]; c.classList.toggle("on", filters[k]);
    store.set("filters", filters); tick(); renderList();
  }));
  Object.assign(filters, store.get("filters", {}));
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", !!filters[c.dataset.filter]));

  // Swipe down to close sheets
  for (const s of [sheet, listSheet]) {
    let y0 = null;
    s.addEventListener("touchstart", (ev) => { if (ev.target.closest(".list") && $("list").scrollTop > 0) return; if (s.scrollTop <= 0) y0 = ev.touches[0].clientY; }, { passive: true });
    s.addEventListener("touchmove", (ev) => { if (y0 == null) return; const dy = ev.touches[0].clientY - y0; if (dy > 0) s.style.transform = `translateY(${dy}px)`; }, { passive: true });
    s.addEventListener("touchend", (ev) => {
      if (y0 == null) return;
      const dy = (ev.changedTouches[0].clientY - y0); y0 = null; s.style.transform = "";
      if (dy > 90) { s === sheet ? deselect() : closeList(); }
    });
  }

  function updateFollowBtn() { const b = $("btnFollow"); b.textContent = following ? "Following" : "Follow"; b.classList.toggle("on", following); }

  // ---------- Controls ----------
  $("btnClose").addEventListener("click", deselect);
  $("btnListClose").addEventListener("click", closeList);
  $("btnList").addEventListener("click", openList);
  $("btnLocate").addEventListener("click", () => locate(true));
  $("btnFollow").addEventListener("click", () => { following = !following; updateFollowBtn(); if (following && selected) map.setView(posOf(planes.get(selected)), Math.max(map.getZoom(), 10)); });
  $("btnLayers").addEventListener("click", () => { baseIdx = (baseIdx + 1) % BASEMAPS.length; store.set("base", baseIdx); applyBase(); toast(`${BASEMAPS[baseIdx].name} map`); });
  $("statusPill").addEventListener("click", () => {
    const src = SOURCES[sourceIdx];
    const errs = Object.entries(lastErrors).map(([k, v]) => `${k}: ${v}`).join(" | ");
    const fresh = lastOk && Date.now() - lastOk < 30000;
    toast(fresh ? `Live ADS-B data from ${src.name}, updated ${Math.round((Date.now() - lastOk) / 1000)}s ago` : `No live data. ${errs || "Trying the data networks…"}`, fresh ? 3500 : 12000);
    refresh();
  });
  map.on("click", () => { if (sheetOpen()) deselect(); else if (listOpen()) closeList(); });
  map.on("dragstart", () => { if (following) { following = false; updateFollowBtn(); } });
  let moveT = null;
  map.on("moveend", () => {
    store.set("view", { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() });
    clearTimeout(moveT); moveT = setTimeout(() => { if (!following) refresh(); }, 600);
  });
  map.on("zoomend", tick);

  let toastT = null;
  $("toast").addEventListener("click", () => { $("toast").hidden = true; });
  function toast(msg, ms = 3500) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
  }

  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  setInterval(() => { if (document.visibilityState === "visible") tick(); }, 1000);

  // ---------- Start ----------
  if (!store.get("view", null)) map.setView(DEFAULT_CENTER, 8);
  locate(true);
  setTimeout(() => { if (!lastOk && !inflight) refresh(); }, 2500);

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // Exposed for debugging in the console
  window.__pf = { planes, refresh, SOURCES, get source() { return SOURCES[sourceIdx].name; } };
})();
