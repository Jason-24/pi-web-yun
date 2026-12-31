import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const HEADER = "x-prerender-revalidate";
const PREVIEW_ID = "187a04243912e842766b031c8ae4e039";

// An install whose Next CLI is a server that answers with what the installed
// Next's own check (`runMiddleware` skips proxy.ts on true) says of a request.
const processes = new Map();
function makeInstall(t) {
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-entry-"));
  processes.set(pkg, []);
  t.after(async () => {
    // Windows keeps a child process's working directory locked until it exits.
    for (const { child, exited } of processes.get(pkg)) {
      child.kill();
      await exited;
    }
    processes.delete(pkg);
    fs.chmodSync(path.join(pkg, ".next"), 0o700);
    fs.rmSync(pkg, { recursive: true, force: true, maxRetries: 5 });
  });
  fs.cpSync(fileURLToPath(new URL("../bin/", import.meta.url)), path.join(pkg, "bin"), { recursive: true });
  fs.copyFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), path.join(pkg, "package.json"));
  fs.mkdirSync(path.join(pkg, ".next"));
  // The PI-YUN launcher checks the runtime and the packaged build before starting Next.
  const { version, dependencies } = require("../package.json");
  const file = (name, value) => {
    const target = path.join(pkg, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value));
  };
  file("node_modules/next/package.json", { version: dependencies.next });
  file("node_modules/next/dist/shared/lib/constants.js", 'exports.PREVIEW_PROPS_MANIFEST = "preview-props.json";');
  file(".next/diagnostics/framework.json", { version: dependencies.next });
  file(".next/required-server-files.json", { config: { env: { NEXT_PUBLIC_APP_VERSION: version } } });
  file(".next/BUILD_ID", "test");
  for (const name of ["prerender-manifest.json", "routes-manifest.json", "server/preview-props.json"]) file(`.next/${name}`, {});
  const nextBin = path.join(pkg, "node_modules/next/dist/bin");
  fs.mkdirSync(nextBin, { recursive: true });
  fs.writeFileSync(path.join(nextBin, "next"), `
    const { checkIsOnDemandRevalidate } = require(${JSON.stringify(require.resolve("next/dist/server/api-utils"))});
    const server = require("node:http").createServer((request, response) => {
      const skipsProxy = checkIsOnDemandRevalidate(request.headers, { previewModeId: ${JSON.stringify(PREVIEW_ID)} }).isOnDemandRevalidate;
      response.end(JSON.stringify({ skipsProxy, other: request.headers["x-other"], args: process.argv.slice(2) }));
    });
    if (process.connected) process.on("disconnect", () => process.exit(0));
    server.listen(0, "127.0.0.1", () => console.log("port=" + server.address().port));
  `);
  return pkg;
}

async function start(pkg, args) {
  const child = spawn(process.execPath, args, { cwd: pkg, stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(child, "exit");
  processes.get(pkg).push({ child, exited });
  let output = "";
  child.stderr.on("data", (chunk) => { output += chunk; });
  const port = await new Promise((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const match = /port=(\d+)/.exec(output);
      if (match) resolve(match[1]);
    });
    exited.then(() => reject(new Error(`exited before listening: ${output}`)));
  });
  return async (headers) => (await fetch(`http://127.0.0.1:${port}/`, { headers })).json();
}

test("the published preview id does not get a request past proxy.ts", async (t) => {
  const pkg = makeInstall(t);
  // The bare CLI is open to it: the check above is the one Next makes.
  const bare = await start(pkg, ["node_modules/next/dist/bin/next", "start"]);
  assert.equal((await bare({ [HEADER]: PREVIEW_ID })).skipsProxy, true);

  const served = await start(pkg, ["bin/next-server.js", "start", "-p", "0"]);
  for (const name of [HEADER, HEADER.toUpperCase()]) {
    assert.deepEqual(await served({ [name]: PREVIEW_ID, "x-other": "kept" }), {
      skipsProxy: false, other: "kept", args: ["start", "-p", "0"],
    });
  }
});

test("the launcher starts from an install it cannot write to, without the bypass", async (t) => {
  const pkg = makeInstall(t);
  const snapshot = () => fs.readdirSync(path.join(pkg, ".next"), { recursive: true })
    .map((file) => path.join(pkg, ".next", file)).filter((file) => fs.statSync(file).isFile())
    .map((file) => [file, fs.readFileSync(file, "utf8")]);
  const before = snapshot();
  fs.chmodSync(path.join(pkg, ".next"), 0o500);
  const served = await start(pkg, ["bin/pi-web.js", "--no-open", "-H", "127.0.0.1", "-p", "0"]);
  assert.equal((await served({ [HEADER]: PREVIEW_ID })).skipsProxy, false);
  assert.deepEqual(snapshot(), before);
});

test("both npm start scripts go through the same entry", () => {
  const { scripts } = require("../package.json");
  for (const name of ["start", "start:lan"]) assert.match(scripts[name], /^node bin\/next-server\.js start\b/);
});
