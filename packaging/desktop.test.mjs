import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readTables } from "./locales/strings.mjs";
import { renderPage } from "./phone-access/page.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const pkg = JSON.parse(read("../package.json"));
const repo = new URL(pkg.repository.url).pathname.slice(1).replace(/\.git$/, "");

test("both desktop apps bundle phone access and keep phone-only sessions on loopback", () => {
  for (const [os, file] of [["macos", "main.swift"], ["windows", "Program.cs"]]) {
    const launcher = read(`${os}/launcher/${file}`);
    assert.ok(read(`${os}/build-app.sh`).includes(`phone-access/bundle.sh" ${os}`));
    assert.match(launcher, /RemoteAccess\.enabled \? "0\.0\.0\.0" : "127\.0\.0\.1"/i);
    assert.match(launcher, /serverProtected && PhoneAccess\.enabled|PhoneAccess\.enabled && serverProtected/i);
    for (const key of ["phone.menu", "phone.setup"]) assert.ok(launcher.includes(`"${key}"`));
  }
  assert.match(read("windows/launcher/PhoneAccess.cs"), /namespace PiYun\b/);
  assert.ok(read("windows/build-app.sh").includes("packet.dll"));
});

test("every phone setup page points to this repository's signed Android asset", () => {
  const apk = "PI-YUN-android-arm64.apk";
  const workflow = read("../.github/workflows/android-app.yml");
  assert.ok(workflow.includes(`github.repository == '${repo}'`));
  assert.ok(workflow.includes(`gh release upload "$GITHUB_REF_NAME" ${apk}`));
  for (const [lang, strings] of Object.entries(readTables())) {
    const html = renderPage({ strings, lang, nonce: "test", port: 30141, code: "code", config: "config", nodes: [], defaultNodes: [] });
    assert.ok(html.includes(`href="https://github.com/${repo}/releases/latest/download/${apk}"`), lang);
    assert.doesNotMatch(html, /agegr|Pi Web|phone\.(page|status)\./, lang);
    assert.match(html, /href="pi-yun-phone\.toml"/);
  }
});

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
