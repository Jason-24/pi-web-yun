import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("AppShell also lazy-loads PI-YUN archive and history panels", async () => {
  const source = (await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  for (const name of ["ArchiveView", "SessionHistoryViewer"]) {
    assert.doesNotMatch(
      source,
      new RegExp(`^import\\s+(?!type\\b)[^;]*?from\\s+["']\\./${name}["'];`, "m"),
      `${name} should not be statically imported by AppShell`,
    );
    assert.match(
      source,
      new RegExp(`const ${name} = dynamic\\(\\(\\) => loadPagePart\\(\\(\\) => import\\("\\./${name}"\\)`),
      `${name} should be dynamically imported in AppShell`,
    );
  }
});

test("SettingsPanel code-splits heavy configuration sections on demand", async () => {
  const source = (await readFile(new URL("./SettingsPanel.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  for (const name of ["ModelsConfig", "SkillsConfig", "AgentsConfig", "PluginsConfig", "McpConfig"]) {
    assert.doesNotMatch(
      source,
      new RegExp(`^import\\s+(?!type\\b)[^;]*?from\\s+["']\\./${name}["'];`, "m"),
      `${name} should not be statically imported by SettingsPanel`,
    );
    assert.match(
      source,
      new RegExp(`const ${name} = (?:memo\\()?dynamic\\(\\(\\) => import\\("\\./${name}"\\)`),
      `${name} should be dynamically imported in SettingsPanel`,
    );
  }
});
