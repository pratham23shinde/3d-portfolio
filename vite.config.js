import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // three.js alone is about 700 KB minified (190 KB gzipped); no need to warn about it.
    chunkSizeWarningLimit: 800,
  },
});
