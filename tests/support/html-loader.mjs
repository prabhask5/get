// Node ESM loader hook: import a page's files as their text, like wrangler's "Text" module rule, and what only
// Cloudflare's runtime has as a name.
import { readFile } from "node:fs/promises";

export async function load(url, context, next) {
  if (url === "cloudflare:workers")
    return { format: "module", source: "export class DurableObject {}", shortCircuit: true };
  if (/\.(html|svg|css)$|\/apps\/page\/.*\.js$/.test(url)) {
    const text = await readFile(new URL(url), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(text)};`,
      shortCircuit: true,
    };
  }
  return next(url, context);
}

export const resolve = (name, context, next) =>
  name === "cloudflare:workers" ? { url: name, shortCircuit: true } : next(name, context);
