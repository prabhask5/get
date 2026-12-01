# Developing get

`CLAUDE.md` covers the rules; this page covers the commands.

## Prerequisites

| Tool | Version                        | Why                 |
| ---- | ------------------------------ | ------------------- |
| Node | 24 (`.node-version`), 22 works | wrangler, the tests |

No local infrastructure is needed: the Worker only calls GitHub.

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

`wrangler dev` may ask you to log in to Cloudflare once; it doesn't need your account to run locally.

## Tests

```bash
npm test               # tests/**/*.test.mjs with node:test; fetch is stubbed, no network
npm run format:check   # prettier
```

Every test lives in `tests/`, and `tests/ci.toml` says which CI stage runs it. A new test file must match a stage's `covers`, or CI fails.

Before every push, `.githooks/pre-push` runs the quick checks from `tests/ci.toml` (`[quick]`): prettier and a syntax check. To skip it once, use `git push --no-verify`.

## CI and deploys

Pull requests run the shared pipeline from [prabhask5/standards](https://github.com/prabhask5/standards): `static` (format, syntax, `wrangler deploy --dry-run`) and `unit`. `ci / required` must pass before merging. A merge to `main` is deployed by Cloudflare Workers Builds.
