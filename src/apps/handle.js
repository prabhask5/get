// The owner's own iPhone apps, installed without the App Store (ARCHITECTURE.md § The apps).
//
//   /apps, /apps/<id>, /apps/<id>/<pull>   the page, behind Cloudflare's sign-in
//   /apps/demo                             the same page on invented apps, for everybody
//   /i/<link>/app.plist, app.ipa, icon     what iOS fetches: it cannot sign in, so a link is good for ten minutes
//   /u/<id>                                what an app asks when it opens, with the key signed into it
//   /phone/<invite>                        the answer of an iPhone that is being added
//   /ci/…                                  runs of standards, proven by GitHub
//   /.well-known/jwks                      the key that signs what the standards dashboard is told

import { hash, owner, run, secret } from "./proof.js";
import { LINK_MS } from "./store.js";
import PAGE from "./page/page.html";
import CSS from "./page/page.css";
import VIEW from "./page/view.js";
import LIVE from "./page/live.js";
import DEMO from "./page/demo.js";

const ID = /^[a-z][a-z0-9-]{1,29}$/;
const DEVICE = /^phone=([\w-]{8,40})$/;
const LARGEST = 100_000_000;

export const isApps = (path) => /^\/(apps|i|u|phone|ci|\.well-known\/jwks)(\/|$)/.test(path);

const safe = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
  "cache-control": "no-store",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...safe, "content-type": "application/json" },
  });
const text = (body, status = 200) =>
  new Response(body, { status, headers: { ...safe, "content-type": "text/plain; charset=utf-8" } });
const xml = (body, type) => new Response(body, { headers: { ...safe, "content-type": type } });
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c],
  );

const MANIFEST = `<link rel="manifest" href="/apps/manifest.json" crossorigin="use-credentials">\n`;

/** One page with everything in it: a phone reads it with one request. */
function page(kind, first) {
  const nonce = secret(12);
  const code = [VIEW, ...(kind === "demo" ? [DEMO] : []), LIVE]
    .join("\n")
    .replace(/^(import .*?;|export )/gms, "");
  const body = PAGE.replace("/*css*/", () => CSS)
    .replaceAll("$nonce", nonce)
    .replace("$kind", kind)
    .replace("$more", kind === "live" ? MANIFEST : "")
    .replace("/*state*/", () => JSON.stringify(first ?? null).replace(/</g, "\\u003c"))
    .replace("/*js*/", () => code);
  return new Response(body, {
    headers: {
      ...safe,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

const cookie = (request) =>
  (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .map((c) => DEVICE.exec(c)?.[1])
    .find(Boolean) ?? "";

export async function apps(request, env) {
  const url = new URL(request.url);
  url.protocol = "https:"; // it has no other address, whatever a proxy in between says
  const store = env.APPS.get(env.APPS.idFromName("apps"));
  const [, top, ...rest] = url.pathname.replace(/\/+$/, "").split("/");
  if (top === "apps") return owners(request, env, store, url, rest);
  if (top === "i") return installing(request, store, url, rest);
  if (top === "u") return asking(request, store, url, rest);
  if (top === "phone") return adding(request, store, url, rest);
  if (top === ".well-known") return json(await store.keys());
  return runs(request, env, store, url, rest);
}

// ---- The owner ----------------------------------------------------------------------------------------

async function owners(request, env, store, url, [what, more]) {
  if (what === "demo" && request.method === "GET") return page("demo");
  if (!env.ACCESS_AUD)
    return request.method === "GET" && !what ? page("setup") : text("not set up\n", 503);
  if (!(await owner(request, env))) return text("sign in first\n", 403);
  const phone = cookie(request);
  if (request.method === "GET") {
    if (what === "live") {
      if (request.headers.get("upgrade") !== "websocket" || !own(request, url))
        return text("not found\n", 404);
      return store.fetch(new Request(`https://store/live?phone=${phone}`, request));
    }
    if (what === "state") return json(await store.state(phone));
    if (what === "icon") {
      const icon = ID.test(more ?? "") && (await store.icon(more));
      if (!icon) return text("not found\n", 404);
      return new Response(icon, {
        headers: {
          ...safe,
          "content-type": "image/png",
          "cache-control": "private, max-age=31536000, immutable",
        },
      });
    }
    if (what === "manifest.json")
      return json({
        name: "Apps",
        short_name: "Apps",
        start_url: "/apps",
        display: "standalone",
        background_color: "#fbfaf7",
        theme_color: "#fbfaf7",
      });
    if (what === "added") {
      const id = await store.arrived(url.searchParams.get("k") ?? "");
      const headers = { ...safe, location: "/apps" };
      if (id)
        headers["set-cookie"] =
          `phone=${id}; Path=/apps; Max-Age=63072000; Secure; HttpOnly; SameSite=Lax`;
      return new Response(null, { status: 303, headers });
    }
    if (what === "profile") return profile(url, await store.invite());
    return page("live", await store.state(phone));
  }
  if (request.method !== "POST" || !own(request, url)) return text("not allowed\n", 405);
  const said = (await request.json().catch(() => null)) ?? {};
  const pull = Number.isInteger(said.pull) && said.pull > 0 ? said.pull : 0;
  if (what === "remove") {
    await store.remove(String(said.phone));
    return json({});
  }
  if (!ID.test(said.app ?? "")) return text("no such app\n", 404);
  if (what === "install") {
    const token = phone && (await store.link(said.app, pull, phone));
    return token ? json({ link: itms(url.origin, token) }) : text("nothing to install\n", 409);
  }
  if (what === "try" && pull) await store.want(said.app, { pull });
  else if (what === "back" && /^\d+\.\d+\.\d+$/.test(said.version ?? ""))
    await store.want(said.app, { back: said.version });
  else return text("not found\n", 404);
  await sign(env);
  return json({});
}

/** From this page and no other. */
const own = (request, url) =>
  /^https?:\/\/([^/]+)$/.exec(request.headers.get("origin") ?? "")?.[1] === url.host;

const itms = (origin, token) =>
  `itms-services://?action=download-manifest&url=${encodeURIComponent(`${origin}/i/${token}/app.plist`)}`;

/** Has standards look at once at what there is to sign; it looks every night anyway. */
async function sign(env) {
  try {
    await env.SIGNING?.start();
  } catch (error) {
    console.log(`signing was not started: ${error}`);
  }
}

// ---- What iOS fetches ---------------------------------------------------------------------------------

async function installing(request, store, url, [token, what]) {
  const link = await store.linked(token ?? "");
  if (!link) return text("this link has ended\n", 404);
  const at = `${url.origin}/i/${token}`;
  if (what === "app.plist")
    return xml(
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array>
<dict><key>kind</key><string>software-package</string><key>url</key><string>${at}/app.ipa</string></dict>
<dict><key>kind</key><string>display-image</string><key>url</key><string>${at}/icon.png</string></dict>
</array>
<key>metadata</key><dict>
<key>bundle-identifier</key><string>${escape(link.bundle)}</string>
<key>bundle-version</key><string>${link.version}</string>
<key>kind</key><string>software</string>
<key>title</key><string>${escape(link.name)}</string>
</dict></dict></array></dict></plist>
`,
      "text/xml; charset=utf-8",
    );
  if (what === "icon.png") {
    const icon = await store.icon(link.app);
    return icon
      ? new Response(icon, { headers: { ...safe, "content-type": "image/png" } })
      : text("not found\n", 404);
  }
  if (what !== "app.ipa" || !["GET", "HEAD"].includes(request.method))
    return text("not found\n", 404);
  const file = await store.fetch(
    new Request(`https://store/file?link=${token}`, {
      method: request.method,
      headers: pick(request, "range"),
    }),
  );
  const headers = new Headers({ ...safe, "content-type": "application/octet-stream" });
  for (const [k, v] of file.headers) headers.set(k, v);
  return new Response(file.body, { status: file.status, headers });
}

const pick = (request, name) =>
  request.headers.has(name) ? { [name]: request.headers.get(name) } : {};

async function asking(request, store, url, [id]) {
  if (request.method !== "POST" || !ID.test(id ?? "")) return text("not found\n", 404);
  const key = /^Bearer ([\w-]{20,80})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const said = await request.json().catch(() => null);
  if (!key || !said || !Number.isInteger(said.build)) return text("not found\n", 404);
  const answer = await store.asked(key, {
    build: said.build,
    version: String(said.version ?? "").slice(0, 20),
    phone: String(said.phone ?? "").slice(0, 60),
    model: String(said.model ?? "").slice(0, 40),
    install: said.install === true,
  });
  if (!answer) return text("not found\n", 404);
  const { link, ...rest } = answer;
  return json({
    ...rest,
    page: `${url.origin}/apps/${id}`,
    ...(link ? { install: itms(url.origin, link) } : {}),
  });
}

// ---- Adding an iPhone ---------------------------------------------------------------------------------

function profile(url, invite) {
  const id = crypto.randomUUID().toUpperCase();
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><dict>
<key>URL</key><string>${url.origin}/phone/${invite}</string>
<key>DeviceAttributes</key><array><string>UDID</string><string>PRODUCT</string><string>VERSION</string></array>
</dict>
<key>PayloadOrganization</key><string>${escape(url.host)}</string>
<key>PayloadDisplayName</key><string>Add this iPhone</string>
<key>PayloadDescription</key><string>Tells ${escape(url.host)} this iPhone's ID and model, once. It installs nothing and stays nowhere.</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadUUID</key><string>${id}</string>
<key>PayloadIdentifier</key><string>${escape(url.host.split(".").reverse().join("."))}.add</string>
<key>PayloadType</key><string>Profile Service</string>
</dict></plist>
`;
  const res = xml(body, "application/x-apple-aspen-config");
  res.headers.set("content-disposition", 'attachment; filename="add-this-iphone.mobileconfig"');
  return res;
}

const MODELS = {
  "iPhone19,2": "iPhone 18 Pro",
  "iPhone19,3": "iPhone 18 Pro Max",
  "iPhone19,7": "iPhone 18 Pro Max",
  "iPhone18,1": "iPhone 17 Pro",
  "iPhone18,2": "iPhone 17 Pro Max",
  "iPhone18,3": "iPhone 17",
  "iPhone18,4": "iPhone Air",
  "iPhone17,1": "iPhone 16 Pro",
  "iPhone17,2": "iPhone 16 Pro Max",
  "iPhone17,3": "iPhone 16",
  "iPhone17,4": "iPhone 16 Plus",
  "iPhone17,5": "iPhone 16e",
  "iPhone16,1": "iPhone 15 Pro",
  "iPhone16,2": "iPhone 15 Pro Max",
  "iPhone15,4": "iPhone 15",
  "iPhone15,5": "iPhone 15 Plus",
};

async function adding(request, store, url, [invite]) {
  if (request.method !== "POST" || !(await store.invited(invite ?? "")))
    return text("this link has ended\n", 404);
  // The answer is signed by the iPhone and holds a property list as it is written.
  const raw = new TextDecoder("latin1").decode((await request.arrayBuffer()).slice(0, 100_000));
  const said = (key) =>
    new RegExp(`<key>${key}</key>\\s*<string>([\\w,.-]{1,64})</string>`).exec(raw)?.[1] ?? "";
  const udid = said("UDID");
  if (!/^[0-9A-Fa-f]{8}-?[0-9A-Fa-f]{16,32}$/.test(udid) || !said("PRODUCT").startsWith("iPhone"))
    return text("this is not an iPhone\n", 400);
  const model = said("PRODUCT");
  const arrival = await store.added(invite, {
    udid,
    model,
    ios: said("VERSION"),
    name: MODELS[model] ?? "iPhone",
  });
  if (!arrival) return text("this link has ended\n", 404);
  return new Response(null, {
    status: 301,
    headers: { ...safe, location: `${url.origin}/apps/added?k=${arrival}` },
  });
}

// ---- Runs of standards --------------------------------------------------------------------------------

async function runs(request, env, store, url, [what, more]) {
  const by = await run(request, env, url.origin);
  if (!by) return text("not a run of standards\n", 403);
  const about = () => {
    try {
      return JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(request.headers.get("x-about") ?? ""), (c) => c.charCodeAt(0)),
        ),
      );
    } catch {
      return null;
    }
  };
  const answer = (got) => (got?.refused ? json(got, 409) : json(got ?? {}));
  if (what === "built" && request.method === "POST") {
    const said = about();
    if (
      !said ||
      !ID.test(said.app ?? "") ||
      !request.body ||
      Number(request.headers.get("content-length")) > LARGEST
    )
      return text("not an app\n", 400);
    return answer(
      await store.built(
        said,
        { id: Number(by.said.repository_id), name: by.said.repository },
        request.body,
      ),
    );
  }
  if (what === "icon" && request.method === "POST" && ID.test(more ?? "")) {
    const bytes = await request.arrayBuffer();
    const png = new Uint8Array(bytes.slice(0, 4)).join() === "137,80,78,71";
    if (!png || bytes.byteLength > 300_000) return text("not an icon\n", 400);
    await store.picture(more, Number(by.said.repository_id), url.searchParams.has("pull"), bytes);
    return json({});
  }
  if (by.is !== "signing") return text("not allowed\n", 403);
  if (what === "work" && request.method === "GET") return json(await store.work());
  if (what === "file" && request.method === "GET")
    return store.fetch(`https://store/file?file=${encodeURIComponent(more ?? "")}`);
  if (request.method !== "POST") return text("not found\n", 404);
  if (what === "number") return json({ build: await store.number((await request.json()).app) });
  if (what === "want") {
    const said = await request.json();
    const app = (await store.work()).apps.find((a) => a.number === said.number);
    if (app && said.gone)
      await store.told({ withdrawn: { app: app.id, version: said.gone, gone: true } });
    else if (app) await store.want(app.id, said.pull ? { pull: said.pull } : { back: said.back });
    return json({});
  }
  if (what === "told") {
    const said = await request.json();
    await store.told(said);
    return json({});
  }
  if (what === "signed") {
    const said = about();
    if (!said || !request.body) return text("not an app\n", 400);
    return answer(await store.signed({ ...said, key: await hash(said.key) }, request.body));
  }
  return text("not found\n", 404);
}

export { LINK_MS };
