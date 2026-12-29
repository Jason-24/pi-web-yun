"use client";

import type { MessageKey } from "@/lib/i18n/types";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { getFileName, getRelativeFilePath } from "@/lib/file-paths";
import type { GitStatusResponse } from "@/lib/git-types";
import type { PanelTool } from "@/lib/panel-tools";
import { SidebarMenu, type SidebarMenuAnchor, type SidebarMenuItem, type SidebarMenuSelectEvent } from "./SidebarMenu";
import { getFileIcon } from "./FileIcons";
import { PlusIcon } from "./SidebarIcons";
import type { Tab } from "./TabBar";

export function PanelToolIcon({ tool, size = 20 }: { tool: PanelTool | "launcher"; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {tool === "files" ? <path d="M3 8V6q0-2 2-2h5l2 2h7q2 0 2 2v10q0 2-2 2H5q-2 0-2-2ZM3 9h18" />
      : tool === "side" ? <path d="M20.8 11.5c0 5.1-4 8.7-9 8.7a10 10 0 0 1-4.4-1L3 20.7l1.2-4.5A8.8 8.8 0 1 1 20.8 11.5ZM8 10h8m-8 4h5" />
        : tool === "terminal" ? <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="m7 9 3 3-3 3m6 0h4" /></>
          : tool === "changes" ? <><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M9 9h6m-3-3v6m-3 4h6" /></>
            : <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>}
  </svg>;
}

const TOOLS: { tool: PanelTool; label: MessageKey }[] = [
  { tool: "changes", label: "panel.changes" },
  { tool: "terminal", label: "panel.terminal" },
  { tool: "side", label: "sideChat.title" },
  { tool: "files", label: "panel.files" },
];

function PanelShortcut({ tool, isMac }: { tool: PanelTool; isMac: boolean }) {
  const keys = {
    changes: [isMac ? "⇧" : "Shift", "G"], terminal: ["`"],
    side: [isMac ? "⌥" : "Alt", "S"], files: ["P"],
  };
  return <span className="panel-shortcut">
    <kbd>{isMac ? "⌘" : "Ctrl"}</kbd>
    {keys[tool].map(key => <kbd key={key}>{key}</kbd>)}
  </span>;
}

export function PanelToolLauncher({ cwd, sideDisabled, isMac, onOpen }: {
  cwd: string | null; sideDisabled: string | null; isMac: boolean; onOpen(tool: PanelTool): void | Promise<string | null>;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const open = async (tool: PanelTool) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true); setError(null);
    try {
      const result = await onOpen(tool);
      if (alive.current && result) setError(result);
    } catch {
      if (alive.current) setError(t("panel.openFailed"));
    } finally {
      pendingRef.current = false;
      if (alive.current) setPending(false);
    }
  };
  return <div className="panel-tool-launcher" aria-label={t("panel.tools")}>
    <div className="panel-tool-content">
      <header>
        <div><h2>{t("panel.tools")}</h2>
          {cwd && <p title={cwd}><PanelToolIcon tool="files" size={15} /><span dir="auto">{getFileName(cwd) || cwd}</span></p>}
        </div>
        <svg className="panel-paper-plane" viewBox="0 0 177 67" fill="none" aria-hidden="true" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.65">
          <path d="M2 43C14 44 36 61 54 46C69 33 44 27 45 42S75 66 99 38" strokeDasharray="3 5" opacity=".6" />
          <path d="M101 27 158 7 136 56 126 38 116 45 116 33Z" fill="var(--bg)" />
          <path d="M101 27 158 7 116 33ZM122 36 158 7 136 56ZM83 27q1-7 7-8-6-1-7-8-1 7-7 8 6 1 7 8Z" fill="var(--bg-selected)" />
          <path d="M116 33 158 7 122 36 116 45Z" fill="currentColor" />
          <path d="m138 45 7-16m16-2v-8m-4 4h8M97 8h5m-2.5-2.5v5" />
        </svg>
      </header>
      <div className="panel-tool-grid">
        {TOOLS.map(({ tool, label }) => <div key={tool}>
          <button type="button" data-panel-tool={tool} disabled={pending || !cwd || (tool === "side" && Boolean(sideDisabled))} onClick={() => void open(tool)}>
            <PanelToolIcon tool={tool} size={21} /><span>{t(label)}</span><PanelShortcut tool={tool} isMac={isMac} />
          </button>
          {tool === "side" && sideDisabled && <p className="panel-tool-unavailable">{sideDisabled}</p>}
        </div>)}
      </div>
      {pending && <p role="status">{t("panel.opening")}</p>}
      {error && <p role="alert" className="panel-tool-error">{error}</p>}
      {!cwd && <p>{t("panel.chooseProject")}</p>}
    </div>
  </div>;
}

export function PanelFileEmpty({ isMac, onSearch }: { isMac: boolean; onSearch?: () => void }) {
  const { t } = useI18n();
  return <div className="workbench-file-empty">
    <svg width="46" height="42" viewBox="0 0 58 52" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M6 40 4 15q0-3 3-3h12l5 5h21v22Z" fill="var(--bg-selected)" />
      <path d="M13 33 10 11l26-5 3 23ZM17 35 19 8l25 3-2 25Z" fill="var(--bg)" />
      <path d="m24 15 13 2m-13 3 9 1" stroke="var(--accent)" />
      <path d="M5 39 10 25q.5-2 4-2l36 1q3 0 2 3l-5 15q-1 2-4 2H9q-6 0-4-5Z" fill="var(--bg-selected)" />
      <path d="M27 30h9M47 6l2-4m1 8 5-2" />
    </svg>
    <strong>{t(onSearch ? "workbench.pickFile" : "files.noneOpen")}</strong>
    {onSearch && <button type="button" onClick={onSearch}>
      {t("sidebar.searchFiles")}<PanelShortcut tool="files" isMac={isMac} />
    </button>}
  </div>;
}

/** The strip uses the right-clicked tab, while the switcher uses the selected tab. */
export function panelTabCloseItems(
  t: ReturnType<typeof useI18n>["t"], tabs: Tab[], keepId: string | null, onCloseTabs: (keepId: string | null) => void,
): SidebarMenuItem[] {
  const closing = tabs.some(tab => tab.closing);
  return [
    { type: "item", id: "close-others", label: t("panel.closeOtherTabs"),
      disabled: closing || !keepId || !tabs.some(tab => tab.id !== keepId),
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <rect x="8" y="4" width="8" height="16" rx="2" /><path d="M4 7v10M20 7v10" />
      </svg>,
      onSelect: () => onCloseTabs(keepId) },
    { type: "item", id: "close-all", label: t("panel.closeAllTabs"), disabled: closing,
      icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <rect x="7" y="3" width="14" height="14" rx="2" /><path d="M3 7v12q0 2 2 2h12M11.5 7.5l5 5m0-5-5 5" />
      </svg>,
      onSelect: () => onCloseTabs(null) },
  ];
}

export function PanelTabSwitcher({ tabs, activeId, mobile, covered, onSelect, onNew, onClose, onCloseTabs }: {
  tabs: Tab[]; activeId: string | null; mobile: boolean; covered: boolean;
  onSelect(id: string): void; onNew(): void; onClose(id: string): void;
  onCloseTabs(keepId: string | null): void;
}) {
  const { t } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<SidebarMenuAnchor | null>(null);
  return <>
    <button ref={trigger} type="button" className="workspace-files-toggle panel-tab-switcher" disabled={covered}
      tabIndex={covered ? -1 : undefined} aria-hidden={covered || undefined}
      title={t(tabs.length ? "panel.openTabsCount" : "panel.newTab", { count: tabs.length })}
      aria-label={t(tabs.length ? "panel.openTabsCount" : "panel.newTab", { count: tabs.length })}
      aria-haspopup={tabs.length ? (mobile ? "dialog" : "menu") : undefined} aria-expanded={tabs.length ? Boolean(anchor) : undefined}
      data-mobile-toolbar-file={mobile ? "true" : undefined}
      onClick={event => {
        if (!tabs.length) { onNew(); return; }
        setAnchor(anchor ? null : { kind: "rect", rect: event.currentTarget.getBoundingClientRect(), align: "end" });
      }}>
      {tabs.length ? <span className="panel-tab-count" aria-hidden="true">{tabs.length}</span> : <PlusIcon size={20} />}
    </button>
    <SidebarMenu open={Boolean(anchor)} anchor={anchor} sheet={mobile} ariaLabel={t("panel.openTabs")} title={t("panel.openTabs")}
      focusKey={tabs.map(tab => tab.id).join("\n")}
      width={300} cancelLabel={t("chat.close")} returnFocusTo={trigger.current} onClose={() => setAnchor(null)} items={[
        { type: "header", id: "heading", label: t("panel.openTabs") },
        ...tabs.map(tab => ({ type: "item" as const, id: tab.id, label: tab.label, title: tab.filePath || tab.label,
          checked: activeId === tab.id, disabled: tab.closing,
          secondary: {
            label: `${t(tab.kind === "terminal" ? "terminal.close" : "i18n.close")} ${tab.label}`,
            disabled: tab.closing, revealOnHover: true,
            icon: <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6" /></svg>,
            onSelect: (event: SidebarMenuSelectEvent) => {
              if (tabs.length > 1) event.keepOpen();
              onClose(tab.id);
            },
          },
          onSelect: () => onSelect(tab.id) })),
        { type: "separator", id: "separator" },
        ...panelTabCloseItems(t, tabs, activeId, onCloseTabs),
        { type: "separator", id: "new-separator" },
        { type: "item", id: "new", label: t("panel.newTab"), icon: <PlusIcon size={16} />, onSelect: onNew },
      ]} />
  </>;
}

/** A list of working-directory changes; file selection delegates to the existing diff viewer. */
export function PanelChanges({ cwd, refreshKey, onOpenFile }: { cwd: string; refreshKey: number; onOpenFile(path: string): void }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ data?: GitStatusResponse; error?: boolean }>({});
  const [reload, setReload] = useState(0);
  const [visible, setVisible] = useState(50);
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    fetch(`/api/git/status?cwd=${encodeURIComponent(cwd)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("read failed");
      const data = await response.json() as GitStatusResponse;
      if (!controller.signal.aborted) setState({ data });
    }).catch(() => { if (!controller.signal.aborted) setState({ error: true }); });
    const focus = () => setReload(value => value + 1);
    window.addEventListener("focus", focus);
    return () => { controller.abort(); window.removeEventListener("focus", focus); };
  }, [cwd, refreshKey, reload]);
  const files = state.data?.files ?? [];
  return <section className="panel-changes" aria-label={t("panel.changes")}>
    <header><h2>{t("panel.changes")}</h2><button type="button" onClick={() => setReload(value => value + 1)}>{t("sidebar.refresh")}</button></header>
    <p>{t("overview.changesHint")}</p>
    {state.error ? <p role="alert">{t("panel.changesLoadFailed")} <button onClick={() => setReload(value => value + 1)}>{t("overview.retry")}</button></p>
      : !state.data ? <p role="status">{t("overview.loading")}</p>
        : !state.data.isGitRepository ? <p>{t("overview.notGit")}</p>
          : !files.length ? <p>{t("overview.noChanges")}</p>
            : <><div className="panel-change-summary"><span>{files.length}</span><span>+{state.data.additions} −{state.data.deletions}</span></div>
              {files.slice(0, visible).map(file => <button className="panel-change-row" key={file.filePath} type="button" title={file.filePath} onClick={() => onOpenFile(file.filePath)}>
                {getFileIcon(getFileName(file.filePath))}<span>{getRelativeFilePath(file.filePath, cwd)}</span><small>{file.code}</small>
              </button>)}
              {files.length > visible && <button onClick={() => setVisible(count => count + 50)}>{t("panel.moreChanges")}</button>}
            </>}
  </section>;
}
