import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = defineCloudflareConfig({
  // To enable R2 incremental caching, bind NEXT_INC_CACHE_R2_BUCKET in wrangler.jsonc
  // and pass `incrementalCache: r2IncrementalCache` here.
  // See https://opennext.js.org/cloudflare/caching
});

// Invoke `next build` directly so `npm run build` (`opennextjs-cloudflare build`) does not recurse.
config.buildCommand = "npm run build:next";

export default config;
