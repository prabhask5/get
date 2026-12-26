# get

The Cloudflare Worker behind **[get.prabhas.io](https://get.prabhas.io)**. It gives each tool a short, stable install command and serves the tool's `install.sh` straight from its GitHub repository:

```bash
curl -fsSL https://get.prabhas.io/moi/install.sh | sh
curl -fsSL https://get.prabhas.io/devbox/install.sh | sh
curl -fsSL https://get.prabhas.io/standards/install.sh | sh
```

| URL                     | Served from                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `/moi/install.sh`       | [`prabhask5/moi`](https://github.com/prabhask5/moi), `main/install.sh`             |
| `/devbox/install.sh`    | [`prabhask5/devbox`](https://github.com/prabhask5/devbox), `main/install.sh`       |
| `/standards/install.sh` | [`prabhask5/standards`](https://github.com/prabhask5/standards), `main/install.sh` |
| `/`                     | A page listing the tools for browsers; a plain list of the script URLs for `curl`  |
| `/favicon.ico`          | The icon browsers show for every path, from `src/favicon.svg`                      |
| `/apps`                 | The owner's own iPhone apps, installed without the App Store ([below](#the-apps))  |

## How it works

- Nothing is copied: every request fetches the script from GitHub, cached at Cloudflare's edge for 5 minutes. A change to an install script is live within 5 minutes and needs no deploy here.
- It runs on Cloudflare rather than on the server the tools manage. moi's installer is what you use to rebuild that server, so it has to work while the server is down.
- `/` negotiates content: a request that accepts `text/html` gets `src/page.html`; anything else gets the URLs, one per line.
- Unknown paths are `404`, a failing upstream is `502` with GitHub's status, and only `GET` and `HEAD` are allowed.

## The apps

**[get.prabhas.io/apps](https://get.prabhas.io/apps/demo)** is where the owner's iPhone apps are installed from. The link is its demo, on invented apps, open to everybody; the page itself asks for a sign-in.

- It lists every app of every repository that has one, by itself: an app is there from its first pull request. [standards](https://github.com/prabhask5/standards/blob/main/docs/iphone.md) builds, tests and signs them, and hands them over.
- On an iPhone it installs, says how far it is while it does, and knows which version is there. It offers newer versions, a preview of a pull request, an earlier version, and a new signature before the old one ends.
- An iPhone is added on the page: it downloads a profile from Apple's own mechanism that tells the page the iPhone's ID, once.
- It tells the [standards dashboard](https://github.com/prabhask5/standards/blob/main/docs/dashboard.md) what there is, which shows it and pushes.

`standards iphone setup` puts the sign-in in front of it and stores what the page needs to check it. Until then there is only the demo.

## Adding a tool

Add a line to `ROUTES` in `src/index.js` and a section to `src/page.html`, and extend `tests/worker.test.mjs`. A merge to `main` deploys it (Cloudflare Workers Builds runs `wrangler deploy`).

## Development

How it works, in depth: [ARCHITECTURE.md](ARCHITECTURE.md). Setting up and running it: [docs/development.md](docs/development.md).

## License

[MIT](LICENSE)
