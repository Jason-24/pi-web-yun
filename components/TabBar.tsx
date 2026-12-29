"use client";

import { useRef, useState } from "react";
import { getFileIcon } from "./FileIcons";
import { useHorizontalStrip } from "@/hooks/useHorizontalStrip";
import { useI18n } from "@/hooks/useI18n";
import type { FileLineRange } from "@/lib/file-links";
import type { FileViewerDisplayMode, FileViewerState } from "@/lib/file-viewer-state";
import { panelTabCloseItems, PanelToolIcon } from "./PanelTools";
import { SidebarMenu, type SidebarMenuAnchor } from "./SidebarMenu";
import { CloseIcon } from "./SidebarIcons";

export interface Tab {
  id: string;
  label: string;
  filePath: string;
  kind?: "extension" | "terminal" | "agent" | "side" | "files" | "changes" | "launcher" | "subagents";
  closing?: boolean;
  sourceSessionId?: string | null;
  initialDisplayMode?: FileViewerDisplayMode;
  /** PDF page requested by the link that opened this tab (`#page=N`). */
  page?: number;
  /** Lines requested by the link that opened this tab (`:42`, `:10-20`); dropped once its viewer reports. */
  lines?: FileLineRange;
  viewerState?: FileViewerState;
  viewerRevision?: number;
}

interface Props {
  tabs: Tab[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCloseTabs: (keepId: string | null) => void;
  onReorderTab?: (source: string, target: string, after: boolean) => void;
  onOpenFiles?: () => void;
  onOpenTools?: () => void;
}

export function TabBar({ tabs, activeTabId, onSelectTab, onCloseTab, onCloseTabs, onOpenFiles, onOpenTools, onReorderTab }: Props) {
  const { t } = useI18n();
  // The strip has no scrollbar (globals.css): a vertical wheel scrolls it
  // sideways, and an opened or selected tab is brought into view.
  const listRef = useHorizontalStrip<HTMLDivElement>('[role="tab"][aria-selected="true"]', `${tabs.length}\n${activeTabId}`);
  const draggedId = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: SidebarMenuAnchor; opener: HTMLElement } | null>(null);
  const menuTab = menu && tabs.find(tab => tab.id === menu.id);
  const openTabMenu = (id: string, opener: HTMLElement, anchor?: SidebarMenuAnchor) => {
    setMenu({ id, opener, anchor: anchor ?? { kind: "rect", rect: opener.getBoundingClientRect(), align: "start" } });
  };

  const closeTabWithFocus = (tabId: string, restoreFocus: boolean) => {
    const index = tabs.findIndex((item) => item.id === tabId);
    onCloseTab(tabId);
    if (!restoreFocus || index < 0 || tabs.length <= 1) return;
    const targetIndex = Math.min(index, tabs.length - 2);
    requestAnimationFrame(() => {
      listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[targetIndex]?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="file-tab-strip">
    <div
      ref={listRef}
      role="tablist"
      className="file-tab-list tabbar-scroll"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            className={`file-tab${isActive ? " is-active" : ""}`}
            aria-label={tab.kind === "terminal" ? t("terminal.tabLabel", { name: tab.label }) : tab.kind === "agent" ? t("subagent.tabLabel", { name: tab.label }) : tab.kind === "side" ? t("sideChat.tabLabel") : tab.label}
            aria-selected={isActive}
            aria-haspopup="menu"
            onContextMenu={event => {
              event.preventDefault();
              event.stopPropagation();
              openTabMenu(tab.id, event.currentTarget, event.clientX || event.clientY
                ? { kind: "point", x: event.clientX, y: event.clientY } : undefined);
            }}
            draggable={Boolean(onReorderTab)}
            onDragStart={(event) => {
              if (!onReorderTab) return;
              draggedId.current = tab.id;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", tab.id);
            }}
            onDragOver={(event) => {
              if (!draggedId.current || draggedId.current === tab.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const rect = event.currentTarget.getBoundingClientRect();
              const after = event.clientX >= rect.left + rect.width / 2;
              setDropTarget((prev) => prev?.id === tab.id && prev.after === after ? prev : { id: tab.id, after });
            }}
            onDrop={(event) => {
              if (!draggedId.current || draggedId.current === tab.id) return;
              event.preventDefault();
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              onReorderTab?.(draggedId.current, tab.id, event.clientX >= rect.left + rect.width / 2);
              draggedId.current = null;
              setDropTarget(null);
            }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              setDropTarget((prev) => prev?.id === tab.id ? null : prev);
            }}
            onDragEnd={() => { draggedId.current = null; setDropTarget(null); }}
            tabIndex={isActive || (!activeTabId && tabs[0].id === tab.id) ? 0 : -1}
            aria-keyshortcuts={onReorderTab ? "Alt+ArrowLeft Alt+ArrowRight Delete" : "Delete"}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                event.preventDefault();
                openTabMenu(tab.id, event.currentTarget);
              } else if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelectTab(tab.id);
              } else if (event.key === "Delete" && !tab.closing) {
                event.preventDefault();
                closeTabWithFocus(tab.id, true);
              } else if (onReorderTab && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                event.preventDefault();
                const index = tabs.findIndex((item) => item.id === tab.id);
                const direction = event.key === "ArrowRight" ? 1 : -1;
                const targetIndex = index + direction;
                if (targetIndex >= 0 && targetIndex < tabs.length) {
                  onReorderTab(tab.id, tabs[targetIndex].id, direction > 0);
                  requestAnimationFrame(() => {
                    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[targetIndex]?.focus({ preventScroll: true });
                  });
                }
              } else if (!event.altKey && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const index = tabs.findIndex((item) => item.id === tab.id);
                const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
                  : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                onSelectTab(tabs[next].id);
                (event.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
              }
            }}
            onClick={() => onSelectTab(tab.id)}
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              e.stopPropagation();
              if (!tab.closing) onCloseTab(tab.id);
            }}
            style={{ boxShadow: dropTarget?.id === tab.id ? `inset ${dropTarget.after ? "-2px" : "2px"} 0 var(--accent)` : undefined }}
          >
            <span className="file-tab-icon">
              {tab.kind === "files" || tab.kind === "changes" || tab.kind === "launcher" ? <PanelToolIcon tool={tab.kind} size={17} /> : tab.kind === "terminal" ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" />
                </svg>
              ) : tab.kind === "agent" || tab.kind === "subagents" ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="5" y="7" width="14" height="11" rx="2" /><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4" />
                </svg>
              ) : tab.kind === "side" ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a8 8 0 0 1-8 8H5.5a2 2 0 0 1-1.4-3.4A8 8 0 1 1 21 12z" />
                </svg>
              ) : tab.kind === "extension" ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 3h4v3a2 2 0 1 0 4 0V3h3v7h-3a2 2 0 1 0 0 4h3v7h-7v-3a2 2 0 1 0-4 0v3H3v-7h3a2 2 0 1 0 0-4H3V3h7z" />
                </svg>
              ) : getFileIcon(tab.label, 17)}
            </span>
            <span
              className="file-tab-label"
              dir="auto"
              title={tab.filePath}
            >
              {tab.label}
            </span>
            <button
              type="button"
              className="file-tab-close"
              draggable={false}
              onDragStart={(event) => event.stopPropagation()}
              disabled={tab.closing}
              onClick={(e) => { e.stopPropagation(); closeTabWithFocus(tab.id, e.detail === 0); }}
               title={t(tab.kind === "terminal" ? "terminal.close" : "i18n.close")}
               aria-label={`${t(tab.kind === "terminal" ? "terminal.close" : "i18n.close")} ${tab.label}`}
            >
              <svg width="11" height="11" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <line x1="2" y1="2" x2="8" y2="8" />
                <line x1="8" y1="2" x2="2" y2="8" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
    {(onOpenTools || onOpenFiles) && <button type="button" className="file-tab-add" onClick={onOpenTools ?? onOpenFiles}
      title={t(onOpenTools ? "panel.newTab" : "files.chooseFile")} aria-label={t(onOpenTools ? "panel.newTab" : "files.chooseFile")}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
    </button>}
    {menu && menuTab && <SidebarMenu open anchor={menu.anchor} sheet={false} width={224}
      ariaLabel={menuTab.label} cancelLabel={t("chat.close")} returnFocusTo={menu.opener}
      onClose={() => setMenu(null)} items={[
        { type: "item", id: "close", label: t(menuTab.kind === "terminal" ? "terminal.close" : "panel.closeTab"),
          icon: <CloseIcon size={16} />, disabled: menuTab.closing, onSelect: () => closeTabWithFocus(menuTab.id, true) },
        { type: "separator", id: "separator" },
        ...panelTabCloseItems(t, tabs, menuTab.id, onCloseTabs),
      ]} />}
    </div>
  );
}
