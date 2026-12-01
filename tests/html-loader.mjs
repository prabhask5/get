// Node ESM loader hook: import an .html file as its text, like wrangler's "Text" module rule.
import { readFile } from "node:fs/promises";

export async function load(url, context, next) {
  if (url.endsWith(".html")) {
    const text = await readFile(new URL(url), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(text)};`,
      shortCircuit: true,
    };
  }
  return next(url, context);
}
