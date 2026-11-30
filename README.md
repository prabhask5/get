# get

Cloudflare Worker behind **https://get.prabhas.io**. It serves install scripts straight from their GitHub repos:

| URL | Source |
|---|---|
| `https://get.prabhas.io/moi/install.sh` | `prabhask5/moi` → `main/install.sh` |
| `https://get.prabhas.io/devbox/install.sh` | `prabhask5/devbox` → `main/install.sh` |

```bash
curl -fsSL https://get.prabhas.io/moi/install.sh | sh
```

## How it works

- Cloudflare Workers Builds is connected to this repo. Every push to `main` runs `npx wrangler deploy`.
- `wrangler.jsonc` attaches the `get.prabhas.io` custom domain, so Cloudflare manages the DNS record and certificate.
- Responses are cached for 5 minutes, so a change to an install script can take up to 5 minutes to show up.
- This is deliberately not hosted on the homelab: the moi installer has to work when the server is down.

- `/` content-negotiates: browsers get `src/page.html`, `curl` gets a plain list of the script URLs.

## Adding a tool

Add a line to `ROUTES` in `src/index.js`, add a section to `src/page.html`, and push.

## Local dev

```bash
npx wrangler dev
```
