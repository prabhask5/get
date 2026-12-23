// get.prabhas.io — serves install scripts straight from their public GitHub repos.
// To add a tool: add one line to ROUTES, push to main, Cloudflare redeploys.

import PAGE from "./page.html";

const ROUTES = {
  "/moi/install.sh": "https://raw.githubusercontent.com/prabhask5/moi/main/install.sh",
  "/devbox/install.sh": "https://raw.githubusercontent.com/prabhask5/devbox/main/install.sh",
  "/standards/install.sh": "https://raw.githubusercontent.com/prabhask5/standards/main/install.sh",
};

const CACHE_SECONDS = 300;

const text = (body, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
  });

export default {
  async fetch(req) {
    if (req.method !== "GET" && req.method !== "HEAD") return text("method not allowed\n", 405);

    const { pathname } = new URL(req.url);

    if (pathname === "/") {
      // Browsers get the page; curl and friends keep getting the plain list.
      const wantsHtml = (req.headers.get("accept") || "").includes("text/html");
      const headers = {
        "content-type": wantsHtml ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
        "cache-control": `public, max-age=${CACHE_SECONDS}`,
        "x-content-type-options": "nosniff",
        vary: "Accept",
      };
      const body = wantsHtml
        ? PAGE
        : Object.keys(ROUTES)
            .map((p) => `https://get.prabhas.io${p}`)
            .join("\n") + "\n";
      return new Response(req.method === "HEAD" ? null : body, { headers });
    }

    const upstream = ROUTES[pathname];
    if (!upstream) return text("not found\n", 404);

    const r = await fetch(upstream, { cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true } });
    if (!r.ok) return text(`upstream error (${r.status})\n`, 502);

    return new Response(req.method === "HEAD" ? null : r.body, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": `public, max-age=${CACHE_SECONDS}`,
        "x-content-type-options": "nosniff",
      },
    });
  },
};
