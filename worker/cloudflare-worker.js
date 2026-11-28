// Optional CORS proxy for Plane Finder. Only needed if a data source stops
// sending CORS headers. Deploy free on Cloudflare Workers, then open the app once with
//   https://<you>.github.io/PlaneFinder/?proxy=https://<worker>.workers.dev
const ALLOWED = new Set([
  "api.adsb.lol", "api.airplanes.live", "opendata.adsb.fi", "opensky-network.org",
  "api.adsbdb.com", "api.planespotters.net",
]);

export default {
  async fetch(request) {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const target = new URL(request.url).searchParams.get("url");
    let u;
    try { u = new URL(target); } catch { return new Response("Missing ?url=", { status: 400, headers: cors }); }
    if (u.protocol !== "https:" || !ALLOWED.has(u.hostname)) return new Response("Host not allowed", { status: 403, headers: cors });
    const r = await fetch(u.toString(), { headers: { "User-Agent": "PlaneFinder-PWA" }, cf: { cacheTtl: 3 } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  },
};
