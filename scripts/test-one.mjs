import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import path from "node:path";
const root = process.cwd();
const files = process.argv.slice(2);
const out = path.join(root, "node_modules", ".cache", "one-test");
await build({ entryPoints: files, bundle: true, platform: "node", format: "esm", outdir: out, outExtension: { ".js": ".mjs" }, jsx: "automatic", packages: "external", loader: { ".css": "empty" }, logLevel: "warning" });
execFileSync(process.execPath, ["--test", ...files.map((f) => path.join(out, path.basename(f).replace(/\.tsx?$/, ".mjs")))], { stdio: "inherit" });
