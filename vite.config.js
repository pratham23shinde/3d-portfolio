import { defineConfig } from "vite";

// GitHub Actions builds the site for GitHub Pages at /3d-portfolio/; locally it stays at /.
export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? "/3d-portfolio/" : "/",
  build: {
    // three.js alone is about 700 KB minified (190 KB gzipped); no need to warn about it.
    chunkSizeWarningLimit: 800,
  },
});
