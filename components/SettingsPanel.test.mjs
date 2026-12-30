import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const cssSource = await readFile(new URL("../app/settings.css", import.meta.url), "utf8");
const loginSource = await readFile(new URL("../app/login/page.tsx", import.meta.url), "utf8");

test("the trust dialog Settings › MCP opens stacks above Settings", () => {
  const zIndex = (selector) => Number(cssSource.match(new RegExp(`\\${selector} \\{[^}]*z-index: (\\d+);`))?.[1]);
  assert.ok(zIndex(".project-trust-backdrop") > zIndex(".settings-dialog-backdrop"));
});

// Draft-discard confirmation is covered by the ConfigConfirmDialog test below.

test("signing out removes the stored drafts once the server signed out", async () => {
  const panelSource = (await readFile(new URL("./SettingsPanel.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.match(
    panelSource,
    /if \(!response\.ok\) throw new Error\([^\n]*\);\n(?:\s*\/\/[^\n]*\n)*\s*clearStoredDrafts\(\);\n\s*window\.location\.replace\("\/login"\);/,
  );
});

test("the login page returns only to a destination safeLoginDestination() accepts", () => {
  assert.match(loginSource, /safeLoginDestination\(destination, window\.location\.origin\)/);
});

test("SettingsPanel tracks dirty editors and confirms before discarding on close", async () => {
  const panelSource = (await readFile(new URL("./SettingsPanel.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const uiSource = (await readFile(new URL("./SettingsUi.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.match(panelSource, /<ModelsConfig[^>]*onDirtyChange=\{onModelsDirtyChange\}/);
  assert.match(panelSource, /<AgentsConfig[^>]*onDirtyChange=\{onAgentsDirtyChange\}/);
  assert.match(panelSource, /<McpConfig[^>]*onDirtyChange=\{onMcpDirtyChange\}/);
  assert.match(panelSource, /<PluginsConfig[^>]*onTrustProject=\{onOpenTrustDialog\}/);
  assert.match(panelSource, /listenForPanelEscape\(document, editingSection \? detailNavigation\.closeDetail : requestClose\)/);
  assert.match(panelSource, /\{confirmClose && \(\s*<ConfigConfirmDialog/);
  assert.match(uiSource, /export function ConfigConfirmDialog/);
  assert.match(uiSource, /listenForStackedDialogEscape\(document, \(\) => cancelRef\.current\(\)\)/);
});

test("mobile modal dialogs use the tracked app viewport height and FileExplorer guards IME with error retry", async () => {
  const globalsCss = (await readFile(new URL("../app/globals.css", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const fileExplorerSource = (await readFile(new URL("./FileExplorer.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");

  assert.match(cssSource, /\.config-panel-root\.is-modal > \.config-panel-surface \{[^}]*var\(--app-viewport-height, 100dvh\)/);
  assert.match(cssSource, /\.settings-dialog-surface \{[^}]*var\(--app-viewport-height, 100dvh\)/);
  assert.match(globalsCss, /\.image-preview-dialog \{[^}]*height: var\(--app-viewport-height, 100dvh\);/);
  assert.match(globalsCss, /\.mermaid-zoom-dialog \{[^}]*height: var\(--app-viewport-height, 100dvh\);/);

  assert.match(fileExplorerSource, /event\.nativeEvent\.isComposing \|\| event\.keyCode === 229/);
  assert.match(fileExplorerSource, /aria-label=\{label\}/);
  assert.match(fileExplorerSource, /role="alert"[\s\S]*setTreeRefreshKey\(\(k\) => k \+ 1\)[\s\S]*t\("overview\.retry"\)/);
});
