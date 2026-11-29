import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import { defineConfig, loadEnv, type Plugin } from "vite";
import svgr from "vite-plugin-svgr";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "url";

// Public marketing pages worth indexing. Everything else is the signed-in app.
const INDEXABLE_PATHS = ["/", "/privacy", "/terms"];
const PRIVATE_PATHS = ["/auth/", "/admin/", "/dentist/", "/me/", "/invites/"];

// Emits robots.txt and sitemap.xml at build time from VITE_SITE_URL, so the
// domain is never hardcoded.
function seoFiles(siteUrl: string | undefined): Plugin {
  return {
    name: "predent-seo-files",
    apply: "build",
    generateBundle() {
      if (!siteUrl || !/^https:\/\//.test(siteUrl)) {
        this.warn(
          "VITE_SITE_URL is not an https:// URL, so canonical, share-preview and sitemap URLs will be wrong. Set it to your public origin before deploying.",
        );
      }
      const origin = (siteUrl ?? "").replace(/\/$/, "");

      this.emitFile({
        type: "asset",
        fileName: "robots.txt",
        source: [
          "User-agent: *",
          "Allow: /",
          ...PRIVATE_PATHS.map((path) => `Disallow: ${path}`),
          "",
          `Sitemap: ${origin}/sitemap.xml`,
          "",
        ].join("\n"),
      });

      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...INDEXABLE_PATHS.map((path) => `  <url><loc>${origin}${path}</loc></url>`),
          "</urlset>",
          "",
        ].join("\n"),
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");

  return {
    server: { host: true }, // expose dev server on the LAN
    plugins: [
      react(),
      svgr(),
      tailwindcss(),
      babel({ presets: [reactCompilerPreset()] }),
      seoFiles(env.VITE_SITE_URL),
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
  };
});
