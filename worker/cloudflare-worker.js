// Plane Finder relay. The live ADS-B feeds don't send CORS headers, so a web page
// can't read them directly. This Worker fetches them and adds the CORS header.
// Free on Cloudflare Workers (100,000 requests/day).
const ALLOWED = new Set([
  "opendata.adsb.fi", "api.adsb.lol", "api.airplanes.live", "opensky-network.org",
]);

export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const target = new URL(request.url).searchParams.get("url");
    if (!target) return new Response("Plane Finder relay is running.", { headers: cors });
    let u;
    try { u = new URL(target); } catch { return new Response("Bad url", { status: 400, headers: cors }); }
    if (u.protocol !== "https:" || !ALLOWED.has(u.hostname)) {
      return new Response("Host not allowed", { status: 403, headers: cors });
    }
    const r = await fetch(u.toString(), {
      headers: { "User-Agent": "PlaneFinder-PWA (github.com/JayabalanVinothkumar/PlaneFinder)", "Accept": "application/json" },
      cf: { cacheTtl: 2, cacheEverything: true },
    });
    return new Response(r.body, {
      status: r.status,
      headers: { ...cors, "Content-Type": r.headers.get("Content-Type") || "application/json" },
    });
  },
};
