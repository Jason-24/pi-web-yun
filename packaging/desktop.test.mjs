import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const pkg = JSON.parse(read("../package.json"));
const repo = new URL(pkg.repository.url).pathname.slice(1).replace(/\.git$/, "");

test("desktop launchers start the CLI shipped in the PI-YUN package", () => {
  const entry = ["node_modules", pkg.name, ...pkg.bin[pkg.name].split("/")];
  assert.ok(read("macos/launcher/main.swift").includes(entry.join("/")));
  assert.ok(read("windows/launcher/Program.cs").includes(entry.map((part) => JSON.stringify(part)).join(", ")));
  for (const os of ["macos", "windows"]) {
    assert.ok(read(`${os}/build-app.sh`).includes(`spec="${pkg.name}@$version"`));
  }
});

test("desktop updaters look for the release archives built by this repository", () => {
  for (const [os, source] of [["macos", "updater.swift"], ["windows", "Support.cs"]]) {
    const updater = read(`${os}/launcher/${source}`);
    const launcher = read(os === "macos" ? "macos/launcher/main.swift" : "windows/launcher/Program.cs");
    assert.ok(launcher.includes(`https://github.com/${repo}/releases`));
    const workflow = read(`../.github/workflows/${os}-app.yml`);
    assert.ok(updater.includes(`https://api.github.com/repos/${repo}/releases/latest`));
    assert.ok(workflow.includes(`github.repository == '${repo}'`));
    const prefix = `PI-YUN-${os}-`;
    assert.ok(updater.includes(prefix));
    assert.ok(read(`${os}/build-app.sh`).includes(`${prefix}$arch.zip`));
    for (const arch of ["arm64", "x64"]) {
      assert.ok(workflow.includes(`out/${prefix}${arch}.zip`));
    }
  }
});
