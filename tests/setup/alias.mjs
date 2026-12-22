// Låter testerna läsa kod som importerar med "@/lib/…" och "next/…", precis som i appen.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";

const src = new URL("../../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const file = new URL(`${specifier.slice(2)}.ts`, src);
      return next(existsSync(file) ? file.href : new URL(`${specifier.slice(2)}/index.ts`, src).href, context);
    }
    if (/^next\/[\w-]+$/.test(specifier)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
