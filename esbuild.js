const esbuild = require("esbuild");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  logLevel: "info",
};

const extensionCfg = {
  ...common,
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  target: "node18",
};

const webviewCfg = {
  ...common,
  entryPoints: ["webview-src/main.ts"],
  outfile: "dist/webview.js",
  platform: "browser",
  format: "iife",
  target: "es2020",
};

async function run() {
  if (watch) {
    const c1 = await esbuild.context(extensionCfg);
    const c2 = await esbuild.context(webviewCfg);
    await Promise.all([c1.watch(), c2.watch()]);
    console.log("watching...");
  } else {
    await Promise.all([esbuild.build(extensionCfg), esbuild.build(webviewCfg)]);
    console.log("build complete");
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
