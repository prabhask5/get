// Who somebody is: a signed token of Cloudflare Access (the owner in a browser) or of GitHub Actions (a run of
// standards). Both are JSON Web Tokens with RS256, checked against the keys their issuer publishes.

const KEEP_MS = 10 * 60 * 1000;
const published = new Map(); // address → { at, keys }

const bytes = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const part = (text) => JSON.parse(new TextDecoder().decode(bytes(text)));

async function key(address, id) {
  const now = Date.now();
  let known = published.get(address);
  // A key nobody knows may be a new one: asked again, but not for every wrong token.
  if (
    !known ||
    now - known.at > KEEP_MS ||
    (!known.keys.some((k) => k.kid === id) && now - known.at > 60_000)
  ) {
    const res = await fetch(address);
    if (!res.ok) throw new Error(`${address} answered ${res.status}`);
    known = { at: now, keys: (await res.json()).keys ?? [] };
    published.set(address, known);
  }
  const found = known.keys.find((k) => k.kid === id && k.kty === "RSA");
  if (!found) return null;
  return crypto.subtle.importKey("jwk", { kty: "RSA", n: found.n, e: found.e }, RS256, false, [
    "verify",
  ]);
}

/** What a token says, when its issuer signed it for this audience and it is still good; else null. */
export async function claims(token, { issuer, audience, keys }, now = Date.now()) {
  try {
    const [head, body, signature, more] = (token ?? "").split(".");
    if (!signature || more !== undefined) return null;
    const header = part(head);
    if (header.alg !== "RS256") return null;
    const said = part(body);
    const meant = [said.aud].flat();
    const second = now / 1000;
    if (said.iss !== issuer || !meant.includes(audience)) return null;
    if (!(said.exp > second) || (said.nbf ?? 0) > second + 60) return null;
    const by = await key(keys, header.kid);
    const signed = new TextEncoder().encode(`${head}.${body}`);
    return by && (await crypto.subtle.verify("RSASSA-PKCS1-v1_5", by, bytes(signature), signed))
      ? said
      : null;
  } catch {
    return null;
  }
}

/** The owner, signed in through Cloudflare Access, or null. */
export async function owner(request, env) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  const cookie = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(
    request.headers.get("cookie") ?? "",
  )?.[1];
  const token = request.headers.get("cf-access-jwt-assertion") ?? cookie;
  const team = env.ACCESS_TEAM.replace(/\/+$/, "");
  return claims(token, {
    issuer: team,
    audience: env.ACCESS_AUD,
    keys: `${team}/cdn-cgi/access/certs`,
  });
}

const GITHUB = "https://token.actions.githubusercontent.com";

/**
 * A run of standards' own workflow: "pipeline" (any repository of the owner's that calls it) or "signing" (the
 * one place with Apple's keys, on standards' main alone). Null for everything else.
 */
export async function run(request, env, origin) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /i, "");
  const said = await claims(token, {
    issuer: GITHUB,
    audience: origin,
    keys: `${GITHUB}/.well-known/jwks`,
  });
  if (!said) return null;
  const [holder] = env.STANDARDS.split("/");
  if (said.repository_owner?.toLowerCase() !== holder.toLowerCase()) return null;
  const workflows = `${env.STANDARDS}/.github/workflows/`.toLowerCase();
  const [file, ref] = (said.job_workflow_ref ?? "").toLowerCase().split("@");
  if (file === `${workflows}iphone.yml`)
    return ref === "refs/heads/main" &&
      said.repository.toLowerCase() === env.STANDARDS.toLowerCase()
      ? { is: "signing", said }
      : null;
  // The pipeline at its tag, or at a commit of standards that is being tried. Whichever it is, it says only what
  // its own repository built.
  return file === `${workflows}standards.yml` ? { is: "pipeline", said } : null;
}

// ---- What this page signs itself ----------------------------------------------------------------------

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const word = (value) =>
  btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** A private key as a JSON Web Key, with a name. */
export async function keypair() {
  const made = await crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ["sign", "verify"],
  );
  const { kty, n, e, d, p, q, dp, dq, qi } = await crypto.subtle.exportKey("jwk", made.privateKey);
  return { kty, n, e, d, p, q, dp, dq, qi, kid: secret(9) };
}

/** A JSON Web Token that says this. Whoever hears it reads the key at /.well-known/jwks. */
export async function signed(said, { kid, ...key }) {
  const text = [{ alg: "RS256", typ: "JWT", kid }, said]
    .map((part) => word(new TextEncoder().encode(JSON.stringify(part))))
    .join(".");
  const by = await crypto.subtle.importKey("jwk", key, RS256, false, ["sign"]);
  const mark = await crypto.subtle.sign(RS256.name, by, new TextEncoder().encode(text));
  return `${text}.${word(new Uint8Array(mark))}`;
}

export async function hash(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function secret(size = 24) {
  return word(crypto.getRandomValues(new Uint8Array(size)));
}
