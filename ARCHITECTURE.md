# get: architecture

`get` gives each tool a short, permanent install command (`curl -fsSL https://get.prabhas.io/<tool>/install.sh | sh`) while the installer itself lives, and is changed, only in the tool's own repository. Two constraints shaped it: **the installer must work when the owner's server is down** (moi's installer is how that server gets rebuilt), and **an install script must have exactly one home**, so it can never drift between copies.

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [The Worker](#the-worker)
- [The index page](#the-index-page)
- [The icon](#the-icon)
- [Caching](#caching)
- [Security](#security)
- [Infrastructure and deployment](#infrastructure-and-deployment)
- [Testing and CI](#testing-and-ci)
- [Limits and future work](#limits-and-future-work)
- [Glossary](#glossary)

## The system at a glance

```
curl / browser ──HTTPS──▶ Cloudflare edge (get.prabhas.io, custom domain)
                              │
                              ├─ edge cache hit? ──▶ answer from the edge (≤ 5 min old)
                              │
                              ▼
                         Worker (src/index.js)
                              │  GET https://raw.githubusercontent.com/prabhask5/<repo>/main/install.sh
                              ▼
                         GitHub (raw content of the tool's repository)
```

**Tech stack:** a Cloudflare Worker in plain JavaScript (ES modules, no runtime dependencies), configured by `wrangler.jsonc` (compatibility date `2025-11-01`), deployed by Cloudflare Workers Builds. Tests run on Node's built-in `node:test`.

There is no server, database or state. The Worker is one function, `fetch(request)`, run on Cloudflare's edge close to whoever asks.

## The Worker

`src/index.js` is the whole program. A request goes through these steps:

1. **Method check.** Only `GET` and `HEAD` are served; anything else is `405 method not allowed`. An install command never needs more, and refusing the rest keeps the surface minimal.
2. **Routing** on the URL's path, by exact match in a fixed table:

   ```js
   const ROUTES = {
     "/moi/install.sh": "https://raw.githubusercontent.com/prabhask5/moi/main/install.sh",
     "/devbox/install.sh": "https://raw.githubusercontent.com/prabhask5/devbox/main/install.sh",
     "/standards/install.sh":
       "https://raw.githubusercontent.com/prabhask5/standards/main/install.sh",
   };
   ```

   Exact matching (not prefixes or patterns) means the Worker can only ever fetch the URLs in this table. A crafted path cannot make it fetch anything else, so it cannot be used as an open proxy.

3. **`/`** is the index and **`/favicon.ico`** the icon (both below).
4. **A route** is fetched from GitHub with `fetch(upstream, { cf: { cacheTtl: 300, cacheEverything: true } })`, and the body is **streamed** through (`new Response(r.body, …)`), so the Worker never buffers the script in memory.
5. **Upstream failure.** Anything but a 2xx from GitHub becomes `502 upstream error (<status>)`, which a `curl -f` pipe turns into a failed install instead of running an HTML error page as shell.
6. **Unknown paths** are `404 not found`.

Every error body is one plain-text line ending in a newline, so it reads cleanly in a terminal.

## The index page

`/` serves two audiences from one URL, by **content negotiation** on the `Accept` header:

- **Browsers** send `Accept: text/html,…` and get `src/page.html`: one section per tool with its description, the command and a copy button. The page is static HTML with inline CSS (light and dark themes through `prefers-color-scheme`) and a few lines of script for the copy buttons (`navigator.clipboard.writeText`). It has no build step and no third-party requests.
- **Everything else** (curl, scripts) gets the list of script URLs, one per line, generated from `ROUTES`, so the list can never disagree with what is served.

Because one URL has two representations, the response carries `Vary: Accept`, so caches keep them apart.

`page.html` is imported as a string (`import PAGE from "./page.html"`): `wrangler.jsonc` declares a `Text` module rule for `**/*.html` and `**/*.svg`, and wrangler bundles the files into the Worker. There's no file system or asset storage at run time.

## The icon

`src/favicon.svg` is the only icon, served at `/favicon.ico` as `image/svg+xml`. A script is shown as plain text, which has no way to name an icon, and neither has a 404; for those a browser asks for `/favicon.ico` on its own. Answering there gives the icon to every path, including ones added later, with nothing to do per route. The page at `/` links to the same address, so there is one icon and not two. Browsers go by the content type and not by the `.ico` in the name.

## Caching

- **At the edge:** `cacheTtl: 300` with `cacheEverything: true` tells Cloudflare to cache GitHub's response for 5 minutes per data centre. Most installs are answered without touching GitHub.
- **In clients:** responses say `Cache-Control: public, max-age=300`.
- **Why 5 minutes:** a fix to an installer reaches everyone within 5 minutes without a deploy here, while repeated installs (CI, rebuilding several machines) don't hit GitHub each time. Longer would make urgent installer fixes slow; shorter would add load and latency for nothing.

The trade-off: for up to 5 minutes after a push, some edges can serve the previous script. An installer verifies the release it downloads (SHA256SUMS), so an old script still installs a correct, verified binary.

## Security

Piping a URL into `sh` makes this service part of the trust chain, so:

- **TLS everywhere:** the custom domain's certificate is managed by Cloudflare. The upstream is `https://raw.githubusercontent.com`.
- **No arbitrary fetches:** only the exact URLs in `ROUTES` are ever requested.
- **No copies:** the script served is the file on the tool's `main` branch, which changes only through reviewed, CI-gated pull requests in that repository.
- **`text/plain` with `X-Content-Type-Options: nosniff`** on every script response, so a browser shows a script and never runs it.
- **No state and no secrets:** the Worker has no bindings, keys or storage, so there is nothing to leak.
- The installers verify what they download themselves, so a compromised edge or Worker could serve a different script, but could not make a genuine script install an unverified binary.

## Infrastructure and deployment

- **Hosting:** a Cloudflare Worker named `get` (the name in `wrangler.jsonc` must match the dashboard). `workers_dev: false` disables the `*.workers.dev` hostname, so the only way in is the custom domain.
- **Domain:** `routes: [{ pattern: "get.prabhas.io", custom_domain: true }]`, so Cloudflare creates and manages the DNS record and certificate. No zone setup by hand.
- **Deploys:** Cloudflare Workers Builds is connected to the repository and runs `wrangler deploy` on every push to `main`. For other branches it runs `wrangler preview`, which needs the `previews` block in `wrangler.jsonc`; the block is empty because the Worker has no variables or bindings. `main` changes only through pull requests that pass `ci / required`, and CI runs `wrangler deploy --dry-run`, so a configuration that wouldn't deploy never reaches `main`.
- **Why Cloudflare and not the owner's server:** independence. The server is what moi rebuilds; its installer can't be hosted on it.

## Testing and CI

`tests/worker.test.mjs` (12 tests, `node:test`) runs the real Worker module in Node. Node 18+ has the same `Request`, `Response` and `fetch` globals as Workers, so the handler runs unchanged:

- `tests/html-loader.mjs` is a Node module loader hook (`module.register`) that imports `.html` and `.svg` files as text, reproducing wrangler's `Text` rule.
- `globalThis.fetch` is replaced per test to answer as GitHub would (a script, a 404). The tests check the URL asked for and the `cf` cache options sent.
- Covered: plain list vs HTML by `Accept`, `Vary`, `HEAD` without a body, the icon and the page's link to it, proxying with cache headers, both routes' upstream URLs, `502` with the upstream status, `404`, and `405`.

CI is [prabhask5/standards](https://github.com/prabhask5/standards), which finds what there is to check by itself: Prettier, `wrangler deploy --dry-run` and the tests. The pre-push hook runs the same checks on a computer that has its command.

## Limits and future work

- One file per tool at a fixed path; tools that need several files (or per-version installers) would add routes, not change the design.
- GitHub's raw content service has its own rate limits; the edge cache keeps usage far below them.
- No usage analytics by design.

## Glossary

- **Worker**: a JavaScript function Cloudflare runs at its edge for each request to a route.
- **Edge cache**: Cloudflare's per-data-centre HTTP cache, controlled here by `cf.cacheTtl`.
- **Custom domain** (Workers): a hostname Cloudflare attaches to a Worker, with DNS and certificate managed for you.
- **Content negotiation**: choosing a response's format from the request's `Accept` header.
