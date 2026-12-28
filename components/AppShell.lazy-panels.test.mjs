import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const LAZY_PANELS = [
  "FileViewer",
  "SettingsPanel",
  "ProjectTrustDialog",
  "SystemPromptPanel",
  "ToolDefinitionsPanel",
  "DebugPanel",
  "TerminalPanel",
];

test("AppShell dynamically loads default-closed heavy panels without static value imports", async () => {
  const shellSource = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");

  assert.match(shellSource, /import dynamic from "next\/dynamic";/);

  // Settings are closed on the server. A stable boundary keeps the old view
  // visible during a transition instead of mounting a fresh empty fallback.
  assert.ok(shellSource.includes("useState<SettingsSection | null>(null)"));
  assert.match(shellSource, /<Suspense fallback=\{null\}>\s*\{settingsSection && \(\s*<SettingsPanel embedded/);
  for (const name of LAZY_PANELS) {
    const binding = name === "SettingsPanel" ? "LazySettingsPanel" : name;
    const options = name === "SettingsPanel" ? "" : ", { ssr: false }";
    const declaration = `const ${binding} = dynamic(() => loadPagePart(() => import("./${name}").then((mod) => mod.${name}))${options});`;
    assert.ok(shellSource.includes(declaration), `${name} should be loaded via next/dynamic through loadPagePart`);

    const staticValueImport = new RegExp(
      `^import\\s+(?!type\\b)[^;]*?from\\s+["']\\./${name}["'];`,
      "m",
    );
    assert.doesNotMatch(
      shellSource,
      staticValueImport,
      `${name} must not have a static value import in AppShell.tsx`,
    );
  }
});
