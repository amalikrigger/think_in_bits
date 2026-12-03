/// <reference types="vitest/config" />
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { ClientRequest, IncomingMessage } from "node:http";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import { devProxyOrigin } from "./src/lib/dev-origin";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const workspace = fileURLToPath(new URL("../..", import.meta.url));
const outDir = fileURLToPath(new URL("../../../play", import.meta.url));

// `pnpm build:publish` makes the build that goes live at thinkinbits.site/play (DEPLOY.md):
// it must know the game server's address, and it is meant to be committed.
const publishing = process.env.BITBLITZ_PUBLISH === "1";
const apiBase = process.env.VITE_API_BASE ?? "";
// A local address is allowed too, to rehearse the published build against `pnpm dev`'s Worker.
if (publishing && !/^(https:\/\/[^/]+|http:\/\/(localhost|127\.0\.0\.1):\d+)$/.test(apiBase)) {
  throw new Error("build:publish needs VITE_API_BASE=https://<worker>.workers.dev (no trailing slash)");
}

// Until deployment is decided, the build output in /play is kept out of git: it would
// otherwise ship to thinkinbits.site/play with no game server behind it.
// Delete play/.gitignore deliberately when it is time to publish.
const keepBuildOutOfGit: Plugin = {
  name: "bitblitz-keep-build-out-of-git",
  apply: (_config, { command }) => !publishing && command === "build",
  closeBundle() {
    writeFileSync(`${outDir}/.gitignore`, "# BitBlitz build output: not committed until deployment is decided.\n*\n");
  },
};

// GitHub Pages cannot send response headers, so the published page carries its policy in a
// meta tag: scripts and connections only to this site and the game server, fonts from Google
// Fonts, https images (quizzes may link one), inline styles (Motion animates through the
// style attribute) and blob workers (canvas-confetti). It also names the commit it was built from.
const publishedPage: Plugin = {
  name: "bitblitz-published-page",
  apply: () => publishing,
  transformIndexHtml(html) {
    const ws = apiBase.replace(/^http/, "ws"); // https → wss, as lib/api.ts wsUrl does
    const policy = [
      "default-src 'self'",
      "script-src 'self'",
      `connect-src 'self' ${apiBase} ${ws}`,
      `img-src 'self' https: data: blob: ${apiBase}`,
      `media-src 'self' ${apiBase}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "worker-src blob:",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; ");
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
    return html.replace(
      "<head>",
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />\n    <meta name="bitblitz-build" content="${sha}" />`,
    );
  },
};

// The site's logo lives at /images on thinkinbits.site; in dev, serve it from the repo so the
// game references the real file instead of bundling a 150 KB copy.
const serveSiteImages: Plugin = {
  name: "bitblitz-serve-site-images",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/images", (req, res, next) => {
      const file = `${repoRoot}/images${(req.url ?? "").split("?")[0]}`;
      const url = req.url ?? "";
      if (!/^[\w/.-]+$/.test(url) || url.includes("..") || !existsSync(file)) return next();
      res.setHeader("Content-Type", "image/png");
      res.end(readFileSync(file));
    });
  },
};

// Phones on the classroom Wi-Fi only need to reach this one port. Their requests carry the
// Mac's LAN address as Origin, which the game server doesn't know; see devProxyOrigin.
function apiProxy(devOrigin: string): ProxyOptions {
  return {
    target: "http://127.0.0.1:8787",
    ws: true,
    changeOrigin: false,
    configure(proxy) {
      const rewrite = (proxyReq: ClientRequest, req: IncomingMessage) => {
        const origin = devProxyOrigin(req.headers.origin, req.headers.host, devOrigin);
        if (origin) proxyReq.setHeader("Origin", origin);
      };
      proxy.on("proxyReq", rewrite);
      proxy.on("proxyReqWs", rewrite);
    },
  };
}

export default defineConfig({
  base: "/play/",
  plugins: [react(), tailwindcss(), keepBuildOutOfGit, publishedPage, serveSiteImages],
  build: { outDir, emptyOutDir: true },
  // Screen tests (*.screen.test.tsx) pick jsdom per file; this setup adds the DOM matchers.
  test: { setupFiles: ["./src/test/setup.ts"] },
  server: {
    port: 5173,
    // Students' phones load from this server over the classroom Wi-Fi, so it serves only what
    // the app needs: its own source, the shared schema package, the practice samples, the
    // dependencies and the site's colour tokens (imported rather than copied). Never the
    // rest of the repo, which holds .dev.vars, the game server's local state (with every
    // live game's answers) and quizzes-private/.
    fs: {
      allow: [
        fileURLToPath(new URL(".", import.meta.url)),
        `${workspace}packages/schema`,
        `${workspace}samples`,
        `${workspace}node_modules`,
        `${repoRoot}templates/base/variables.css`,
      ],
      // Vite's defaults, plus the secrets and state above as a second line of defence.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", ".dev.vars", "**/.wrangler/**", "**/quizzes-private/**"],
    },
    proxy: { "/api": apiProxy("http://localhost:5173") },
  },
  preview: {
    port: 4173,
    proxy: { "/api": apiProxy("http://localhost:4173") },
  },
});
