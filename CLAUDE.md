# get

A Cloudflare Worker (`src/index.js`) that serves install scripts from GitHub at stable URLs on get.prabhas.io, and the page the owner's iPhone apps are installed from (`src/apps/`). `README.md` says what it does; [`ARCHITECTURE.md`](ARCHITECTURE.md) explains every part in depth; `docs/development.md` how to run it. This file holds the rules.

## Layout

| Path              | What                                                                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.js`    | The whole Worker: `ROUTES` (path → raw GitHub URL), the index, the proxy                                                                                                    |
| `src/apps/`       | The iPhone apps: `handle.js` (every address), `store.js` (the Durable Object: apps, files, iPhones, who looks), `proof.js` (who is asking), `page/` (the page and its demo) |
| `src/page.html`   | The page at `/` for browsers, imported as text (the `Text` rule in `wrangler.jsonc`)                                                                                        |
| `src/favicon.svg` | The icon, served at `/favicon.ico` for every path; imported as text too                                                                                                     |
| `wrangler.jsonc`  | Worker name (must match the dashboard), custom domain, module rules                                                                                                         |
| `tests/`          | `node:test` tests of the handler with `fetch` stubbed; `html-loader.mjs` imports `.html` and `.svg` like wrangler                                                           |

## Rules

- **Never copy a script into this repository.** The point is that a tool's `install.sh` has one home, its own repository. A route maps a path to that file on `main`.
- **Keep the URLs stable.** Install commands are pasted in READMEs and people's notes. Never rename or remove a route; add new ones.
- **No app is named here.** Any repository can have one; the page lists what standards hands over. The names in the demo and the tests are invented.
- **`/apps/demo` shows every state** (`src/apps/page/demo.js`): a new one is a step of it in the same pull request. The page and the demo are one program, `view.js`.
- **Nothing under `/apps` answers without the sign-in** but the demo, and the Worker checks it itself; `/i` and `/u` prove themselves with a link or a key, `/ci` with GitHub's word.
- **A table only grows** (`TABLES` in `store.js`): the live object has the ones before. A new column needs an `alter table` that can run twice.
- **No dependencies at runtime.** The Worker uses only the platform (`fetch`, `Response`). `wrangler` and `prettier` are dev tools.
- Every response of the tools is `text/plain` except the page and the icon; `x-content-type-options: nosniff` everywhere, so a browser never runs a script it was shown.
- **One icon for every path.** It is `src/favicon.svg`, served at `/favicon.ico`, where browsers look when a page names no icon (a script, a 404). A new page links to `/favicon.ico` or names none; it never brings its own.
- The cache is 5 minutes (`CACHE_SECONDS`) at the edge and in browsers. Longer makes fixes to installers slow to reach people.
- Changing a route or the index output: change `tests/worker.test.mjs` first.

## Deploying

Cloudflare Workers Builds is connected to the repository and runs `npx wrangler deploy` on every push to `main`. A configuration that would not deploy fails the pull request (`wrangler deploy --dry-run`). For other branches it runs `npx wrangler preview`, which fails without the `previews` block in `wrangler.jsonc`, even an empty one.

## Outside programs

- **Cloudflare Workers** (compatibility date `2025-11-01`): `fetch` with `cf.cacheTtl` and `cacheEverything` caches the upstream response at the edge; a `custom_domain` route makes Cloudflare manage the DNS record and certificate.
- **wrangler** 4.170 (with `ws` overridden to a fixed 8.x; wrangler pins a vulnerable one): the `Text` rule turns `import PAGE from "./page.html"` (and `./favicon.svg`) into a string.
