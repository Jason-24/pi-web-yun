"use client";

import { useRef, useState } from "react";
import type { SidebarListMode } from "@/lib/session-tree";
import { useI18n } from "@/hooks/useI18n";
import { SidebarMenu, type SidebarMenuAnchor, type SidebarMenuItem } from "./SidebarMenu";
import { UiIcon } from "./UiIcon";
import { ComposeIcon, FolderPlusIcon } from "./SidebarIcons";

export const BRAND_TEXT = "PI-YUN";

interface Props {
  canCreate?: boolean;
  listMode: SidebarListMode;
  onListModeChange(mode: SidebarListMode): void;
  onNewSession?: (opener: HTMLElement | null) => void;
  onOpenProject?: (opener: HTMLElement | null) => void;
  onOpenSettings?: () => void;
}

/** Desktop application menu; phones use the sidebar's Sessions/Files tabs. */
export function PiWebTitle({ canCreate = true, listMode, onListModeChange, onNewSession, onOpenProject, onOpenSettings }: Props) {
  const { t } = useI18n();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<SidebarMenuAnchor | null>(null);
  const menuLabel = t("navigation.appMenu", { name: BRAND_TEXT });
  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setAnchor({ kind: "rect", rect, align: "start" });
  };
  const items: SidebarMenuItem[] = [
    { type: "item", id: "new", label: t("i18n.newSession"), icon: <ComposeIcon size={16} />, disabled: !canCreate, onSelect: () => onNewSession?.(triggerRef.current) },
    { type: "item", id: "project", label: t("sidebar.openOtherProject"), icon: <FolderPlusIcon size={16} />, onSelect: () => onOpenProject?.(triggerRef.current) },
    { type: "separator", id: "order-separator" },
    { type: "item", id: "projects", label: t("sidebar.listProjects"), checked: listMode === "projects", onSelect: () => onListModeChange("projects") },
    { type: "item", id: "recent", label: t("sidebar.listRecent"), checked: listMode === "recent", onSelect: () => onListModeChange("recent") },
    ...(onOpenSettings ? [
      { type: "separator" as const, id: "settings-separator" },
      { type: "item" as const, id: "settings", label: t("common.settings"), icon: <UiIcon name="settings" />, onSelect: onOpenSettings },
    ] : []),
  ];
  return <>
    <button ref={triggerRef} type="button" className="sidebar-brand" aria-label={menuLabel} aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={() => {
      if (anchor) { setAnchor(null); return; }
      openMenu();
    }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" && !anchor) { event.preventDefault(); openMenu(); }
    }}>
      <span className="sidebar-brand-label">{BRAND_TEXT}</span>
      <UiIcon name="dropdown" size={13} className="sidebar-brand-chevron" />
    </button>
    <SidebarMenu open={Boolean(anchor)} anchor={anchor} sheet={false} ariaLabel={menuLabel} title={BRAND_TEXT} items={items}
      cancelLabel={t("sidebar.cancel")} onClose={() => setAnchor(null)} returnFocusTo={triggerRef.current} />
  </>;
}
