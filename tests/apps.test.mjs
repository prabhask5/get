// The apps' page as it runs at Cloudflare: the real Worker and its object in workerd, with stand-ins for GitHub's
// and Cloudflare's signatures, an iPhone that is added, and an app that is built, signed, installed and opened.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, createSign, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { after, before, describe, it } from "node:test";
import { createTestHarness } from "wrangler";

const GITHUB = "https://token.actions.githubusercontent.com";
const TEAM = "https://alex.cloudflareaccess.com";
const AT = "https://get.prabhas.io";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

function token(claims, { key = privateKey, alg = "RS256" } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64({ alg, kid: "one" })}.${b64({ iat: now, exp: now + 300, ...claims })}`;
  return `${text}.${createSign("RSA-SHA256").update(text).sign(key).toString("base64url")}`;
}
const pipeline = (more = {}, how) =>
  token(
    {
      iss: GITHUB,
      aud: AT,
      repository: "alex/notes",
      repository_id: "7",
      repository_owner: "alex",
      job_workflow_ref: "alex/standards/.github/workflows/standards.yml@refs/tags/v2",
      ...more,
    },
    how,
  );
const signing = (more = {}) =>
  pipeline({
    repository: "alex/standards",
    repository_id: "1",
    job_workflow_ref: "alex/standards/.github/workflows/iphone.yml@refs/heads/main",
    ...more,
  });
const owner = (more = {}, how) =>
  token({ iss: TEAM, aud: ["the-page"], email: "alex@example.com", ...more }, how);

// The Worker's own requests go out through this process, where only the two signers answer.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input.url ?? input);
  if (url === `${GITHUB}/.well-known/jwks` || url === `${TEAM}/cdn-cgi/access/certs`)
    return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "one" }] });
  return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url)
    ? realFetch(input, init)
    : new Response("nowhere", { status: 404 });
};
const server = createTestHarness({
  workers: [
    {
      configPath: "./wrangler.jsonc",
      vars: { STANDARDS: "alex/standards" },
      secrets: { ACCESS_TEAM: TEAM, ACCESS_AUD: "the-page" },
    },
    {
      config: {
        name: "standards-webhook",
        main: "./tests/support/signing.js",
        compatibility_date: "2025-11-01",
      },
    },
  ],
});
before(() => server.listen());
after(() => server.close());
const started = async () =>
  Number(await (await server.getWorker("standards-webhook").fetch("http://x/")).text());

const ask = (path, init = {}) => server.fetch(AT + path, { redirect: "manual", ...init });
let phone = "";
const me = (more = {}) => ({
  cookie: `CF_Authorization=${owner()}${phone ? `; phone=${phone}` : ""}`,
  ...more,
});
const press = (path, body, headers = {}) =>
  ask(`/apps/${path}`, {
    method: "POST",
    headers: me({ origin: AT, "content-type": "application/json", ...headers }),
    body: JSON.stringify(body),
  });
const state = async () => (await ask("/apps/state", { headers: me() })).json();
const notes = async () => (await state()).apps.find((a) => a.id === "notes");
const give = (what, about, body, by) =>
  ask(`/ci/${what}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${by}`,
      "x-about": Buffer.from(JSON.stringify(about)).toString("base64"),
    },
    body,
  });
const tell = (said) =>
  ask("/ci/told", {
    method: "POST",
    headers: { authorization: `Bearer ${signing()}` },
    body: JSON.stringify(said),
  });
const app = (more = {}) => ({
  app: "notes",
  name: "Notes",
  commit: "a".repeat(40),
  notes: [{ text: "One" }],
  ...more,
});
const ipa = randomBytes(2_500_000);
const signed = (more = {}) => ({
  app: "notes",
  version: "1.0.0",
  build: 1,
  commit: "a".repeat(40),
  ends: "2099-12-26",
  bundle: "com.example.notes",
  key: "k".repeat(32),
  notes: [{ text: "One" }],
  phones: [],
  ...more,
});

describe("who may do what", () => {
  it("shows a stranger the demo and nothing else", async () => {
    assert.equal((await ask("/apps/demo")).status, 200);
    for (const path of [
      "/apps",
      "/apps/state",
      "/apps/notes",
      "/apps/icon/notes",
      "/apps/profile",
      "/apps/live",
      "/ci/work",
      "/ci/file/x",
    ])
      assert.equal((await ask(path)).status, 403, path);
    for (const path of ["/i/x/app.ipa", "/i/x/app.plist", "/u/notes", "/phone/x"])
      assert.equal((await ask(path)).status, 404, path);
  });

  it("puts all the page's code together so that it runs", async () => {
    for (const [path, headers] of [
      ["/apps/demo", {}],
      ["/apps", me()],
    ]) {
      const page = await (await ask(path, { headers })).text();
      const code = /<script type="module"[^>]*>([\s\S]*)<\/script>/.exec(page)[1];
      assert.doesNotThrow(() => new Function(code), path);
      assert.equal(page.includes("const SCENES"), path === "/apps/demo");
      assert.ok(gzipSync(page).length < 60_000);
    }
  });

  it("believes no token that is not signed for it", async () => {
    const wrong = [
      owner({ aud: ["another"] }),
      owner({ iss: "https://evil.example.com" }),
      owner({ exp: 1 }),
      owner({}, { key: other }),
      owner({}, { alg: "none" }),
      pipeline(),
      "x.y.z",
    ];
    for (const t of wrong)
      assert.equal(
        (await ask("/apps/state", { headers: { "cf-access-jwt-assertion": t } })).status,
        403,
      );
    assert.equal(
      (await ask("/apps/state", { headers: { "cf-access-jwt-assertion": owner() } })).status,
      200,
    );
  });

  it("lets only standards' own runs hand something over", async () => {
    const wrong = [
      pipeline({ job_workflow_ref: "alex/notes/.github/workflows/ci.yml@refs/heads/main" }),
      pipeline({ job_workflow_ref: "eve/standards/.github/workflows/standards.yml@refs/tags/v2" }),
      pipeline({ repository_owner: "eve" }),
      pipeline({ aud: "https://github.com/alex" }),
      signing({ job_workflow_ref: "alex/standards/.github/workflows/iphone.yml@refs/heads/try" }),
      signing({ repository: "alex/notes" }),
      owner(),
    ];
    for (const t of wrong) assert.equal((await give("built", app(), ipa, t)).status, 403);
    for (const [path, method] of [
      ["work", "GET"],
      ["signed", "POST"],
      ["told", "POST"],
      ["number", "POST"],
    ])
      assert.equal(
        (
          await ask(`/ci/${path}`, {
            method,
            headers: { authorization: `Bearer ${pipeline()}` },
            ...(method === "POST" ? { body: "{}" } : {}),
          })
        ).status,
        403,
        path,
      );
  });

  it("takes nothing that was pressed on another page", async () => {
    assert.equal(
      (await press("try", { app: "notes", pull: 4 }, { origin: "https://evil.example.com" }))
        .status,
      405,
    );
  });
});

describe("an app, from its first build to the Home Screen", () => {
  it("stands on the page from its first pull request, and its name is its repository's", async () => {
    assert.equal(
      (
        await give(
          "built",
          app({ pull: 4, title: "First screens", tests: "All passed" }),
          ipa,
          pipeline(),
        )
      ).status,
      200,
    );
    const a = await notes();
    assert.deepEqual(
      [a.name, a.newest, a.previews.length, a.previews[0].title, a.previews[0].ready],
      ["Notes", null, 1, "First screens", false],
    );
    const taken = await give(
      "built",
      app(),
      ipa,
      pipeline({ repository: "alex/other", repository_id: "8" }),
    );
    assert.equal(taken.status, 409);
    assert.match((await taken.json()).refused, /notes is alex\/notes's/);
    // The repository may be renamed: it is known by its number.
    assert.equal(
      (
        await give(
          "built",
          app({ commit: "b".repeat(40) }),
          ipa,
          pipeline({ repository: "alex/jots" }),
        )
      ).status,
      200,
    );
  });

  it("shows the icon main has", async () => {
    const png = (word) => Buffer.concat([Buffer.from([137, 80, 78, 71]), Buffer.from(word)]);
    const send = (body, by, more = "") =>
      ask(`/ci/icon/notes${more}`, {
        method: "POST",
        headers: { authorization: `Bearer ${by}` },
        body,
      });
    assert.equal((await send(Buffer.from("<svg>"), pipeline())).status, 400);
    await send(png("evil"), pipeline({ repository: "alex/other", repository_id: "8" }));
    assert.equal((await notes()).icon, null);
    await send(png("main"), pipeline());
    await send(png("pull"), pipeline(), "?pull=4");
    const icon = await ask((await notes()).icon, { headers: me() });
    assert.equal(icon.headers.get("content-type"), "image/png");
    assert.ok(png("main").equals(Buffer.from(await icon.arrayBuffer())));
  });

  it("gives signing what is due, whole", async () => {
    const work = await (
      await ask("/ci/work", { headers: { authorization: `Bearer ${signing()}` } })
    ).json();
    const main = work.apps[0].built.find((b) => !b.pull);
    assert.equal(main.sha, createHash("sha256").update(ipa).digest("hex"));
    const file = await ask(`/ci/file/${main.file}`, {
      headers: { authorization: `Bearer ${signing()}` },
    });
    assert.ok(ipa.equals(Buffer.from(await file.arrayBuffer())));
  });

  it("adds an iPhone from the answer of its profile, once", async () => {
    const profile = await (await ask("/apps/profile", { headers: me() })).text();
    const at = /<string>https:\/\/get\.prabhas\.io(\/phone\/[\w-]+)<\/string>/.exec(profile)[1];
    const answer = (udid, product = "iPhone19,2") =>
      Buffer.concat([
        Buffer.from([0x30, 0x82, 0xff]),
        Buffer.from(
          `<?xml version="1.0"?><plist><dict><key>PRODUCT</key><string>${product}</string><key>UDID</key><string>${udid}</string><key>VERSION</key><string>27.2</string></dict></plist>`,
        ),
        Buffer.from([0, 1]),
      ]);
    assert.equal(
      (await ask(at, { method: "POST", body: answer("00008150-0011223344556677", "iPad16,1") }))
        .status,
      400,
    );
    const res = await ask(at, { method: "POST", body: answer("00008150-0011223344556677") });
    assert.equal(res.status, 301);
    assert.equal(
      (await ask(at, { method: "POST", body: answer("00008150-0011223344556677") })).status,
      404,
    );
    const arrived = await ask(res.headers.get("location").slice(AT.length), { headers: me() });
    phone = /phone=([\w-]+);.*Secure; HttpOnly/.exec(arrived.headers.get("set-cookie"))[1];
    const s = await state();
    assert.deepEqual(
      [s.phone, s.phones[0].name, s.phones[0].state],
      [phone, "iPhone 18 Pro", "new"],
    );
  });

  it("follows the signing step by step", async () => {
    await tell({
      phones: [{ id: phone, state: "ready" }],
      making: { app: "notes", version: "1.0.0", step: 9, of: 26, left: 40 },
    });
    assert.deepEqual([(await notes()).making.step, (await state()).phones[0].state], [9, "ready"]);
    assert.equal(
      (await give("signed", signed({ sha: "0".repeat(64) }), ipa, signing())).status,
      409,
    );
    assert.equal((await give("signed", signed({ phones: [phone] }), ipa, signing())).status, 200);
    const a = await notes();
    assert.deepEqual(
      [a.making, a.newest.version, a.newest.size, a.here, a.bundle],
      [null, "1.0.0", ipa.length, null, "com.example.notes"],
    );
  });

  let link;
  it("lets iOS fetch it with a link alone, and says how far it is", async () => {
    const itms = (await (await press("install", { app: "notes" })).json()).link;
    const manifest = decodeURIComponent(
      /^itms-services:\/\/\?action=download-manifest&url=(.+)$/.exec(itms)[1],
    ).slice(AT.length);
    link = manifest.replace("/app.plist", "");
    const plist = await (await ask(manifest)).text();
    assert.match(plist, /<string>com\.example\.notes<\/string>/);
    assert.equal((await notes()).sending.state, "asked");

    const live = (await ask("/apps/live", { headers: me({ upgrade: "websocket", origin: AT }) }))
      .webSocket;
    const seen = [];
    live.accept();
    live.addEventListener("message", ({ data }) => seen.push(JSON.parse(data).apps[0].sending));
    const part = await ask(`${link}/app.ipa`, { headers: { range: "bytes=0-999999" } });
    assert.deepEqual(
      [part.status, part.headers.get("content-range")],
      [206, `bytes 0-999999/${ipa.length}`],
    );
    assert.equal((await part.arrayBuffer()).byteLength, 1_000_000);
    assert.equal((await notes()).sending.state, "sending");
    const rest = await ask(`${link}/app.ipa`, { headers: { range: "bytes=1000000-" } });
    assert.ok(ipa.subarray(1_000_000).equals(Buffer.from(await rest.arrayBuffer())));
    assert.equal((await notes()).sending.state, "finishing");
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(seen.at(-1).state, "finishing");
    live.close();
    assert.equal(
      (await ask(`${link}/app.ipa`, { method: "HEAD" })).headers.get("content-length"),
      String(ipa.length),
    );
    assert.equal(
      (await ask(`${link}/app.ipa`, { headers: { range: "bytes=99999999-" } })).status,
      416,
    );
  });

  const opened = (said, key = "k".repeat(32), id = "notes") =>
    ask(`/u/${id}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: JSON.stringify({
        phone: "E621",
        model: "iPhone19,2",
        version: "1.0.0",
        build: 1,
        ...said,
      }),
    });

  it("knows that it is installed once the app has opened", async () => {
    assert.equal((await opened({}, "x".repeat(32))).status, 404);
    const told = await (await opened({})).json();
    assert.deepEqual([told.version, told.build, told.install], ["1.0.0", 1, undefined]);
    const a = await notes();
    assert.deepEqual([a.here.version, a.here.ends, a.sending], ["1.0.0", "2099-12-26", null]);
  });

  it("tells the app of a newer version, and gives it a link", async () => {
    await give(
      "signed",
      signed({
        version: "1.10.0",
        build: 3,
        commit: "b".repeat(40),
        key: "m".repeat(32),
        notes: [{ text: "Two" }, { text: "Three", fix: true }],
      }),
      ipa,
      signing(),
    );
    await give(
      "signed",
      signed({ version: "1.9.0", build: 2, commit: "c".repeat(40), key: "l".repeat(32) }),
      ipa,
      signing(),
    );
    const told = await (await opened({ install: true })).json();
    assert.deepEqual(
      [told.version, told.notes, told.page],
      ["1.10.0", ["Two", "Three"], `${AT}/apps/notes`],
    );
    assert.match(told.install, /^itms-services:/);
    const a = await notes();
    assert.deepEqual(
      [a.newest.version, a.earlier.map((v) => v.version), a.here.version],
      ["1.10.0", ["1.9.0", "1.0.0"], "1.0.0"],
    );
  });

  it("asks standards to sign what the owner wants", async () => {
    const was = await started();
    assert.equal((await press("try", { app: "notes", pull: 4 })).status, 200);
    assert.equal((await press("back", { app: "notes", version: "1.0.0" })).status, 200);
    assert.equal(await started(), was + 2);
    const work = await (
      await ask("/ci/work", { headers: { authorization: `Bearer ${signing()}` } })
    ).json();
    assert.deepEqual(work.wanted, [
      { app: "notes", pull: 4 },
      { app: "notes", back: "1.0.0" },
    ]);
    await tell({ unwanted: { app: "notes", what: { pull: 4 } } });
    const left = await (
      await ask("/ci/work", { headers: { authorization: `Bearer ${signing()}` } })
    ).json();
    assert.deepEqual(left.wanted, [{ app: "notes", back: "1.0.0" }]);
    // The dashboard knows an app by its number, because its run can be read by everybody.
    const want = (body) =>
      ask("/ci/want", {
        method: "POST",
        headers: { authorization: `Bearer ${signing()}` },
        body: JSON.stringify(body),
      });
    await want({ number: 1, pull: 4 });
    assert.equal((await want({ number: 9, pull: 4 })).status, 200);
    assert.equal((await notes()).previews[0].making.word, "waiting");
    await tell({ unwanted: { app: "notes", what: { pull: 4 } }, made: { app: "notes", pull: 4 } });
  });

  it("puts one preview in the place of another", async () => {
    for (const [pull, key] of [
      [4, "p".repeat(32)],
      [5, "q".repeat(32)],
    ]) {
      await give("built", app({ pull, title: `Pull ${pull}` }), ipa, pipeline());
      await give(
        "signed",
        signed({ pull, version: null, build: 10 + pull, key, bundle: "com.example.notes.preview" }),
        ipa,
        signing(),
      );
      assert.equal((await opened({ version: "0.0.0", build: 10 + pull }, key)).status, 200);
    }
    const a = await notes();
    assert.equal(a.previewHere, 5);
    assert.deepEqual(a.previews.map((p) => [p.pull, p.ready, Boolean(p.here)]).sort(), [
      [4, true, false],
      [5, true, true],
    ]);
    assert.equal(a.here.version, "1.0.0");
  });

  it("keeps the last ten versions, and the one an iPhone has", async () => {
    for (let n = 11; n < 23; n++)
      await give(
        "signed",
        signed({
          version: `1.${n}.0`,
          build: 100 + n,
          commit: String(n).repeat(20),
          key: `key-${n}-${"k".repeat(20)}`,
        }),
        Buffer.from("small"),
        signing(),
      );
    const kept = [(await notes()).newest, ...(await notes()).earlier].map((v) => v.version);
    assert.equal(kept.length, 11);
    assert.deepEqual([kept[0], kept[9], kept[10]], ["1.22.0", "1.13.0", "1.0.0"]);
  });

  it("forgets an iPhone that is removed", async () => {
    await press("remove", { phone });
    const s = await state();
    assert.deepEqual([s.phone, s.phones, s.apps[0].here], [null, [], null]);
  });

  it("holds against broken words", async () => {
    for (const body of ["", "{", "null", "[]", '{"app":"../x"}', '{"app":7}']) {
      const res = await ask("/apps/install", { method: "POST", headers: me({ origin: AT }), body });
      assert.ok([404, 409].includes(res.status), `${body}: ${res.status}`);
    }
    assert.equal(
      (
        await ask("/ci/built", {
          method: "POST",
          headers: { authorization: `Bearer ${pipeline()}`, "x-about": "%%" },
          body: "x",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await ask("/u/notes", {
          method: "POST",
          headers: { authorization: `Bearer ${"k".repeat(32)}` },
          body: "null",
        })
      ).status,
      404,
    );
  });
});
