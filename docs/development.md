# Developing get

`CLAUDE.md` covers the rules; this page covers the commands.

## Prerequisites

| Tool | Version                        | Why                 |
| ---- | ------------------------------ | ------------------- |
| Node | 24 (`.node-version`), 22 works | wrangler, the tests |

No local infrastructure is needed: wrangler runs the Worker, its Durable Object included.

## Setup

```bash
git clone https://github.com/prabhask5/get && cd get
git config core.hooksPath .githooks   # the pre-push checks (skip if your global git config sets it)
npm ci
```

## Running it

```bash
npm run dev        # wrangler dev: the Worker on http://localhost:8787
curl localhost:8787/                    # the plain list
curl localhost:8787/moi/install.sh      # proxied from GitHub
```

`http://localhost:8787/apps/demo` is the apps' page on invented apps; `?still&s=<state>#<state>` opens it at one of `SCENES` (`src/apps/page/demo.js`) with nothing moving, for a picture. The page itself needs the sign-in: `tests/apps.test.mjs` runs the Worker in workerd with signatures of its own.

`wrangler dev` may ask you to log in to Cloudflare once; it doesn't need your account to run locally.

## Tests

```bash
npm test               # tests/**/*.test.mjs with node:test; no network
npm run format:check   # prettier
```

Every test lives in `tests/` and is found and run by itself; nothing lists it. With [`standards`](https://github.com/prabhask5/standards#on-your-computer) installed, `standards suites` shows what is run, and `standards check` runs the format, the lint and the tests your change can affect, as the pre-push hook does before every push (skip it once with `git push --no-verify`).

## CI and deploys

Pull requests are tested by [prabhask5/standards](https://github.com/prabhask5/standards), which finds this repository's tests: the format, `wrangler deploy --dry-run` and the handler's tests. `ci / required` must pass before merging. A merge to `main` is deployed by Cloudflare Workers Builds.
