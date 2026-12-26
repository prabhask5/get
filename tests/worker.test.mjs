// The Worker's request handling, run in Node with fetch replaced. src/page.html and src/favicon.svg
// are imported as text, as wrangler's "Text" rule does (tests/support/html-loader.mjs).
import { register } from "node:module";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

register("./support/html-loader.mjs", import.meta.url);
const { default: worker } = await import("../src/index.js");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const request = (path, init = {}) =>
  worker.fetch(new Request(`https://get.prabhas.io${path}`, init));

describe("the index", () => {
  it("gives curl a plain list of the scripts", async () => {
    const res = await request("/", { headers: { accept: "*/*" } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /^text\/plain/);
    assert.equal(
      await res.text(),
      "https://get.prabhas.io/moi/install.sh\nhttps://get.prabhas.io/devbox/install.sh\nhttps://get.prabhas.io/standards/install.sh\n",
    );
  });

  it("gives browsers the page, varying on Accept", async () => {
    const res = await request("/", { headers: { accept: "text/html,application/xhtml+xml" } });
    assert.match(res.headers.get("content-type"), /^text\/html/);
    assert.equal(res.headers.get("vary"), "Accept");
    assert.match(await res.text(), /<title>get\.prabhas\.io<\/title>/);
  });

  it("answers HEAD without a body", async () => {
    const res = await request("/", { method: "HEAD" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "");
  });
});

describe("scripts", () => {
  it("serves each script from its repository's main branch, cached", async () => {
    const asked = [];
    globalThis.fetch = async (url, init) => {
      asked.push([url, init.cf]);
      return new Response("#!/bin/sh\necho hi\n");
    };
    const res = await request("/moi/install.sh");
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "#!/bin/sh\necho hi\n");
    assert.match(res.headers.get("content-type"), /^text\/plain/);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.deepEqual(asked, [
      [
        "https://raw.githubusercontent.com/prabhask5/moi/main/install.sh",
        { cacheTtl: 300, cacheEverything: true },
      ],
    ]);
  });

  for (const tool of ["devbox", "standards"])
    it(`serves ${tool}'s script too`, async () => {
      let asked;
      globalThis.fetch = async (url) => {
        asked = url;
        return new Response("x");
      };
      await request(`/${tool}/install.sh`);
      assert.equal(asked, `https://raw.githubusercontent.com/prabhask5/${tool}/main/install.sh`);
    });

  it("reports an upstream failure as 502 with its status", async () => {
    globalThis.fetch = async () => new Response("nope", { status: 404 });
    const res = await request("/moi/install.sh");
    assert.equal(res.status, 502);
    assert.equal(await res.text(), "upstream error (404)\n");
  });
});

describe("the icon", () => {
  it("is served where browsers look for a page that names none, such as a script", async () => {
    const res = await request("/favicon.ico");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/svg+xml");
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.match(await res.text(), /^<svg /);
  });

  it("is the one the page uses", async () => {
    const res = await request("/", { headers: { accept: "text/html" } });
    assert.deepEqual((await res.text()).match(/<link rel="icon"[^>]*>/g), [
      '<link rel="icon" href="/favicon.ico" type="image/svg+xml">',
    ]);
  });

  it("answers HEAD without a body", async () => {
    const res = await request("/favicon.ico", { method: "HEAD" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "");
  });
});

describe("everything else", () => {
  it("is not found", async () => {
    const res = await request("/moi/uninstall.sh");
    assert.equal(res.status, 404);
    assert.equal(await res.text(), "not found\n");
  });

  it("refuses methods other than GET and HEAD", async () => {
    const res = await request("/moi/install.sh", { method: "POST" });
    assert.equal(res.status, 405);
  });
});
