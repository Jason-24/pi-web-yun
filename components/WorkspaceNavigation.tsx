"use client";

import type { MessageKey } from "@/lib/i18n/types";

import { useId, type Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import { UiIcon } from "./UiIcon";
import { AppUpdateButton } from "./AppUpdateButton";

export type WorkspacePanel = "archive" | "history" | "system" | "tools" | "agents" | "branches" | "session" | "debug";
export type WorkspaceView = "home" | "chat" | "settings" | WorkspacePanel;

export const WORKSPACE_VIEW_LABELS: Record<WorkspaceView, MessageKey> = {
  home: "navigation.home", chat: "navigation.chat", settings: "common.settings", archive: "sidebar.archived",
  history: "history.full", system: "system.prompt", tools: "tools.title",
  agents: "agentSwitcher.title", branches: "i18n.branches", session: "session.title", debug: "debug.title",
};

function ViewIcon({ view, active }: { view: WorkspaceView; active: boolean }) {
  if (view === "home" || view === "chat" || view === "system" || view === "tools") {
    return <UiIcon name={active ? `${view}-filled` : view} size={20} />;
  }
  if (view === "history" || view === "settings") return <UiIcon name={view} size={20} />;
  return null;
}

interface Props {
  activeView: WorkspaceView;
  conversationAvailable: boolean;
  inspectionAvailable: boolean;
  sessionAvailable: boolean;
  mobile: boolean;
  covered?: boolean;
  homeButtonRef?: Ref<HTMLButtonElement>;
  onHomeHover?(): void;
  onHomeLeave?(): void;
  onPrepareSettings?(): void;
  onNavigate(view: WorkspaceView): void;
}

export function WorkspaceNavigation({ activeView, conversationAvailable, inspectionAvailable, sessionAvailable, mobile, covered = false, homeButtonRef, onHomeHover, onHomeLeave, onPrepareSettings, onNavigate }: Props) {
  const { t } = useI18n();
  const sessionRequiredId = useId();
  const items: (WorkspaceView | "update" | "project-divider")[] = mobile ? ["home", "chat", "history", "update", "settings"]
    : ["home", "chat", "project-divider", "system", "tools", "update", "settings"];
  return <nav className={`workbench-settings-navigation${mobile ? " is-mobile" : ""}`} aria-label={t("navigation.workspace")} inert={covered}>
    <span hidden id={sessionRequiredId}>{t("navigation.sessionRequired")}</span>
    {items.map((view) => {
      if (view === "project-divider") return <div key={view} className="workbench-rail-divider" aria-hidden="true" />;
      if (view === "update") return <AppUpdateButton key="update" mobile={mobile} />;
      const disabled = view === "chat" ? !conversationAvailable : view === "system" || view === "tools" ? !inspectionAvailable
        : view === "history" && !sessionAvailable;
      const label = t(WORKSPACE_VIEW_LABELS[view]);
      return <button key={view} type="button" className={`workbench-view-button${view === "home" ? " workbench-home-button" : ""}`}
        ref={view === "home" ? homeButtonRef : undefined}
        onPointerEnter={view === "home" && !mobile ? (event) => { if (event.pointerType === "mouse") onHomeHover?.(); } : undefined}
        onFocus={view === "settings" ? onPrepareSettings : undefined}
        onMouseEnter={view === "settings" ? onPrepareSettings : undefined}
        onPointerLeave={view === "home" && !mobile ? onHomeLeave : undefined}
        data-workspace-view={view} aria-label={label} aria-describedby={disabled ? sessionRequiredId : undefined}
        title={disabled ? `${label} · ${t("navigation.sessionRequired")}` : label}
        aria-current={activeView === view ? "page" : undefined} disabled={disabled} onClick={() => onNavigate(view)}>
        <ViewIcon view={view} active={activeView === view} /><span className="workbench-settings-label">{label}</span>
      </button>;
    })}
  </nav>;
}
