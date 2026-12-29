// Node ESM loader hook: import .html and .svg files as their text, like wrangler's "Text" module rule.
import { readFile } from "node:fs/promises";

export async function load(url, context, next) {
  if (/\.(html|svg)$/.test(url)) {
    const text = await readFile(new URL(url), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(text)};`,
      shortCircuit: true,
    };
  }
  return next(url, context);
}
