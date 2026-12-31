import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const dir = mkdtempSync(join(tmpdir(), "update-feed-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("the file beside a zip names its version, release URL and sha256", () => {
  const zip = join(dir, "PI-YUN-macos-arm64.zip");
  writeFileSync(zip, "abc");
  execFileSync(process.execPath, [join(root, "packaging/update-feed.mjs"), zip, "1.2.3"]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "PI-YUN-macos-arm64.json"), "utf8")), {
    version: "1.2.3",
    url: "https://github.com/Jason-24/pi-web-yun/releases/download/v1.2.3/PI-YUN-macos-arm64.zip",
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  });
});

// A release without the file leaves every installed app unable to update, and
// nothing shows it before the release is out.
test("each app asks for the file its workflow attaches to a release", () => {
  const asks = {
    macos: ["packaging/macos/launcher/updater.swift", 'releases/latest/download/PI-YUN-macos-\\(appArch).json"'],
    windows: ["packaging/windows/launcher/Support.cs", 'releases/latest/download/PI-YUN-windows-" + Arch + ".json"'],
  };
  for (const [os, [source, url]] of Object.entries(asks)) {
    assert.ok(read(source).includes(`https://github.com/Jason-24/pi-web-yun/${url}`), source);
    const workflow = read(`.github/workflows/${os}-app.yml`);
    for (const arch of ["arm64", "x64"]) assert.ok(workflow.includes(`packaging/${os}/out/PI-YUN-${os}-${arch}.json`), `${os} ${arch}`);
    assert.match(workflow, new RegExp(`gh release upload .* PI-YUN-${os}-\\*\\.json `));
    assert.match(read(`packaging/${os}/build-app.sh`), /update-feed\.mjs" "\$zip" "\$version"/);
  }
});
