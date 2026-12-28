import { getFileName, normalizeFilePathSlashes } from "../lib/file-paths";
import { PANEL_CHANGES_ID, PANEL_FILES_ID } from "../lib/panel-tools";
import type { Tab } from "./TabBar";

export const FILE_PANEL_LAYOUT_KEY = "pi-web:file-panel-layout";

type ExpandedPane = "file" | "conversation" | null;

// Persist only the strip's local file identifiers. In particular, a file
// linked from a different workspace must not reopen on its own on reload.
function localTab(id: unknown, cwd: string): Tab | null {
  if (id === PANEL_FILES_ID || id === PANEL_CHANGES_ID) {
    return { id, filePath: "", label: "", kind: id === PANEL_FILES_ID ? "files" : "changes" };
  }
  if (typeof id !== "string" || !id.startsWith("file:")) return null;
  const filePath = id.slice(5);
  const root = normalizeFilePathSlashes(cwd).replace(/\/$/, "") + "/";
  if (!filePath.startsWith(root) || /[\\\0]/.test(filePath)) return null;
  if (filePath.slice(root.length).split("/").some(part => !part || part === "." || part === "..")) return null;
  return { id, filePath, label: getFileName(filePath) };
}

export function serializeFilePanelLayout(
  cwd: string, stripIds: readonly string[], activeId: string | null, open: boolean,
  treeCollapsed: boolean, expandedPane: ExpandedPane,
): string | null {
  const ids = stripIds.filter(id => localTab(id, cwd));
  if (!ids.length) return null;
  const active = activeId && ids.includes(activeId) ? activeId : null;
  return JSON.stringify({ cwd, ids, activeId: active, open: !!active && open, treeCollapsed, expandedPane });
}

export function restoreFilePanelLayout(raw: string, cwd: string) {
  try {
    const saved = JSON.parse(raw);
    if (saved?.cwd !== cwd || !Array.isArray(saved.ids)) return null;
    const tabs: Tab[] = [];
    for (const id of new Set(saved.ids)) {
      const tab = localTab(id, cwd);
      if (tab) tabs.push(tab);
    }
    if (!tabs.length) return null;
    const activeId = tabs.find(tab => tab.id === saved.activeId)?.id ?? null;
    const expandedPane: ExpandedPane = saved.expandedPane === "file" || saved.expandedPane === "conversation"
      ? saved.expandedPane : null;
    return {
      tabs, activeId, open: !!activeId && saved.open === true,
      treeCollapsed: saved.treeCollapsed === true, expandedPane,
    };
  } catch { return null; }
}
