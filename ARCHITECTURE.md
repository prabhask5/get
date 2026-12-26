# get: architecture

`get` gives each tool a short, permanent install command (`curl -fsSL https://get.prabhas.io/<tool>/install.sh | sh`) while the installer itself lives, and is changed, only in the tool's own repository. Two constraints shaped it: **the installer must work when the owner's server is down** (moi's installer is how that server gets rebuilt), and **an install script must have exactly one home**, so it can never drift between copies.

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [The Worker](#the-worker)
- [The index page](#the-index-page)
- [The icon](#the-icon)
- [Caching](#caching)
- [The apps](#the-apps)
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

For the install scripts there is no server, database or state: one function, `fetch(request)`, run on Cloudflare's edge close to whoever asks. [The apps](#the-apps) have one Durable Object beside it, which the scripts never touch.

## The Worker

`src/index.js` is all of it for the scripts; a path that belongs to the apps goes to `src/apps/handle.js` first. A request goes through these steps:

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

## The apps

The owner's iPhone apps, installed without the App Store. standards builds and signs them ([its side](https://github.com/prabhask5/standards/blob/main/ARCHITECTURE.md#iphone-apps)); here they are kept, listed and installed.

```
a run of any repository ──/ci/built──▶ ┌──────────────────────────────┐ ◀──/apps── the owner's browser, signed in
standards' iphone.yml ──/ci/work, …──▶ │ Apps: one Durable Object      │ ◀──/i───── iOS, with a link for ten minutes
                                       │ SQLite: apps, files, iPhones  │ ◀──/u───── an app that opens, with its key
the dashboard ◀──what there is──────── └──────────────────────────────┘
```

**One Durable Object holds everything**, the files too, in pieces of 1 MB in its SQLite. One object means that nothing can be half true, that every open page hears of a change the moment it is made, and that an install can say how many bytes the iPhone has taken: they go through it. _R2 is made for files, but has to be switched on with a card, and a download from it would tell nobody how far it is._ It is far below what is free: 5 GB, and ten versions of an app of 20 MB are 200 MB.

**An app is there because a run says so.** There is no list. The first one that hands over an app with an ID ties it to its repository, by the repository's number.

**The page** (`src/apps/page/`) is one document of 20 KB with nothing to load. `view.js` makes it out of the state, without asking anything; `live.js` listens on a WebSocket and changes only what is another one than before; `demo.js` gives the same page invented states, for `/apps/demo`. So what the demo shows is what the page is.

**Installing** is Apple's `itms-services` link to a property list, and iOS fetches that and the app without any cookie. So a press makes an address with a secret in it that is good for ten minutes, for one build. iOS says nothing about how it goes. What the page shows comes from what is known: the bytes it took, and the app itself, which says when it is opened which version it is (`/u`). An iPhone that never asked for the file after two minutes has not understood the link, and the page says so.

**Adding an iPhone**: iOS lets no page read its ID, but answers a profile that asks for it (Profile Service), after the owner installs that in Settings. The answer goes to an address that was made for it and is good once; the iPhone's browser goes on from there and is known by a cookie.

**Who is asking** (`proof.js`):

| Path                    | Who                                                             | How it is known                                                                                                              |
| ----------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `/apps/demo`            | Everybody                                                       |                                                                                                                              |
| `/apps…`                | The owner                                                       | Cloudflare Access in front, and its token checked here again, so that a sign-in that was taken away by mistake opens nothing |
| `/i/<link>/…`           | iOS                                                             | The link                                                                                                                     |
| `/u/<app>`              | An app                                                          | The key signed into that build. Only its hash is kept                                                                        |
| `/phone/<invite>`       | An iPhone that is being added                                   | The address                                                                                                                  |
| `/ci/built`, `/ci/icon` | A run of standards' pipeline in one of the owner's repositories | A token GitHub signed for that run (OIDC). It may only say what its own repository built                                     |
| the rest of `/ci`       | standards' `iphone.yml` on `main`                               | The same                                                                                                                     |

A press comes from the page itself (`Origin`), and a refusal reads the request to its end first, or the sender sees a broken connection in place of the reason.

**The dashboard is told** (`report`) within a second or so of a change, with a token this page signs with a key it made itself; the public half is at `/.well-known/jwks`. It is told again after 1, 5, 15 and 60 minutes when it does not answer, and everything after each of the hourly looks. Neither side keeps a secret of the other's.

**Signing starts at once** through a binding to standards' webhook Worker (`SIGNING`), which has the right to start a workflow and is told nothing but to look.

## Security

Piping a URL into `sh` makes this service part of the trust chain, so:

- **TLS everywhere:** the custom domain's certificate is managed by Cloudflare. The upstream is `https://raw.githubusercontent.com`.
- **No arbitrary fetches:** only the exact URLs in `ROUTES` are ever requested.
- **No copies:** the script served is the file on the tool's `main` branch, which changes only through reviewed, CI-gated pull requests in that repository.
- **`text/plain` with `X-Content-Type-Options: nosniff`** on every script response, so a browser shows a script and never runs it.
- **The scripts have no state and no secrets.** What the apps keep is behind other paths and other code, and no request for a script reaches it.
- The installers verify what they download themselves, so a compromised edge or Worker could serve a different script, but could not make a genuine script install an unverified binary.

## Infrastructure and deployment

- **Hosting:** a Cloudflare Worker named `get` (the name in `wrangler.jsonc` must match the dashboard). `workers_dev: false` disables the `*.workers.dev` hostname, so the only way in is the custom domain.
- **Domain:** `routes: [{ pattern: "get.prabhas.io", custom_domain: true }]`, so Cloudflare creates and manages the DNS record and certificate. No zone setup by hand.
- **Deploys:** Cloudflare Workers Builds is connected to the repository and runs `wrangler deploy` on every push to `main`. For other branches it runs `wrangler preview`, which needs the `previews` block in `wrangler.jsonc`; the block is empty: a preview has the scripts and the demo, and no apps. `main` changes only through pull requests that pass `ci / required`, and CI runs `wrangler deploy --dry-run`, so a configuration that wouldn't deploy never reaches `main`.
- **Why Cloudflare and not the owner's server:** independence. The server is what moi rebuilds; its installer can't be hosted on it.

## Testing and CI

`tests/worker.test.mjs` (`node:test`) runs the real Worker module in Node. Node 18+ has the same `Request`, `Response` and `fetch` globals as Workers, so the handler runs unchanged:

- `tests/support/html-loader.mjs` is a Node module loader hook (`module.register`) that imports `.html` and `.svg` files as text, reproducing wrangler's `Text` rule.
- `globalThis.fetch` is replaced per test to answer as GitHub would (a script, a 404). The tests check the URL asked for and the `cf` cache options sent.
- Covered: plain list vs HTML by `Accept`, `Vary`, `HEAD` without a body, the icon and the page's link to it, proxying with cache headers, both routes' upstream URLs, `502` with the upstream status, `404`, and `405`.

`tests/apps.test.mjs` runs the whole Worker in workerd (wrangler's test harness), with signatures of its own in place of GitHub's and Cloudflare's and a dashboard that listens: an app is built, signed, installed by an iPhone that is added, opened, renewed and withdrawn. `tests/view.test.mjs` holds what the page says of each state, and that every state of the demo has a page.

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
