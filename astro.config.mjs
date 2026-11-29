import { defineConfig } from "astro/config";
import { resolveRuntimeConfig } from "./site.config.mjs";

const runtime = resolveRuntimeConfig();

export default defineConfig({
  site: runtime.siteOrigin,
  base: runtime.base,
  trailingSlash: "always",
  compressHTML: true,
  build: {
    format: "directory",
  },
  vite: {
    build: {
      cssCodeSplit: false,
    },
  },
});
