"use client";

import type { Translate } from "@/lib/i18n/types";

// app/globals.css: 36px, 44px on a phone or touch screen.
const TOP_BAR_ICON_BUTTON_SIZE = "var(--top-bar-height)";

/**
 * Presentational top-bar buttons moved out of AppShell verbatim. Each reads
 * only its props, so AppShell's hooks order and effect timing are unchanged;
 * AppShell keeps thin render helpers that pass the live values through.
 */

export function ProjectTrustWarningButton({
  mobileBanner,
  onOpen,
  translate,
}: {
  mobileBanner: boolean;
  onOpen: () => void;
  translate: Translate;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={translate("trust.resourcesNotLoaded")}
      aria-label={translate("trust.resourcesNotLoaded")}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: mobileBanner ? "flex-start" : "center",
        gap: 6,
        width: mobileBanner ? "100%" : undefined,
        minHeight: mobileBanner ? 32 : undefined,
        height: mobileBanner ? undefined : "100%",
        padding: mobileBanner ? "6px 12px" : "0 12px",
        background: mobileBanner ? "color-mix(in srgb, #d97706 8%, var(--bg-panel))" : "none",
        border: "none",
        borderRight: mobileBanner ? "none" : "1px solid var(--border)",
        borderBottom: mobileBanner ? "1px solid var(--border)" : "none",
        color: "var(--warning)",
        cursor: "pointer",
        flexShrink: 0,
        fontSize: 11,
        lineHeight: 1.35,
        textAlign: "left",
      }}
      data-mobile-trust-banner={mobileBanner ? "true" : undefined}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        <path d="M12 8v4" />
        <path d="M12 16h.01" />
      </svg>
      <span className={mobileBanner ? undefined : "top-bar-label"}>{translate("trust.resourcesNotLoaded")}</span>
    </button>
  );
}

// While subagents run: their count, ringed by a spinner; otherwise all of them.
export function AgentsBadge({ badge, mobile }: { badge: { count: number; running: boolean }; mobile: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        position: "relative",
        minWidth: 15, height: 15, padding: "0 4px", display: "grid", placeItems: "center",
        borderRadius: 7,
        background: badge.running ? "color-mix(in srgb, var(--accent) 22%, var(--bg-panel))" : "var(--bg-selected)",
        color: "var(--accent)",
        fontSize: 10, lineHeight: 1, fontVariantNumeric: "tabular-nums",
        fontWeight: badge.running ? 600 : undefined,
        ...(mobile ? { position: "absolute", top: 3, right: 3, minWidth: 13, height: 13, padding: "0 3px", fontSize: 9 } : {}),
      }}
    >
      {badge.running && (
        <svg
          className="animate-spin motion-reduce:animate-none"
          viewBox="0 0 24 24" fill="none" aria-hidden="true"
          style={{ position: "absolute", top: -3, left: -3, width: "calc(100% + 6px)", height: "calc(100% + 6px)", pointerEvents: "none" }}
        >
          <circle cx="12" cy="12" r="11" stroke="currentColor" strokeWidth="2" opacity="0.2" />
          <path d="M23 12a11 11 0 0 0-11-11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      {badge.count}
    </span>
  );
}

// The Agents switcher's button. A narrow phone shows it left of the More button instead of
// folding it into that menu: the bar has the room, and the badge stays in sight.
export function AgentsButton({
  mobile,
  rail = false,
  buttonRef,
  onClick,
  disabled,
  label,
  active,
  badge,
  translate,
}: {
  mobile: boolean;
  rail?: boolean;
  buttonRef: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  disabled: boolean;
  label: string;
  active: boolean;
  badge: { count: number; running: boolean } | null;
  translate: Translate;
}) {
  return (
    <button
      ref={buttonRef}
      data-top-panel-button="agents"
      type="button"
      // On a narrow phone it sits outside the More menu, so it leaves that menu as it is.
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      style={{
        position: "relative",
        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
        width: (mobile || rail) ? TOP_BAR_ICON_BUTTON_SIZE : undefined,
        height: "100%", padding: (mobile || rail) ? 0 : "0 12px",
        background: active ? "var(--bg-selected)" : "none",
        border: "none",
        borderTop: active ? "2px solid var(--accent)" : "2px solid transparent",
        borderRight: "1px solid var(--border)",
        color: active ? "var(--text)" : !disabled ? "var(--text-muted)" : "var(--text-dim)",
        cursor: !disabled ? "pointer" : "not-allowed", opacity: !disabled ? 1 : 0.45,
        flexShrink: 0, fontSize: 11, whiteSpace: "nowrap",
      }}
      data-mobile-toolbar-action={mobile ? "agents" : undefined}
    >
      <svg width={mobile ? 16 : 13} height={mobile ? 16 : 13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="7" width="14" height="11" rx="2" /><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4" />
      </svg>
      {!mobile && !rail && <span>{translate("agentSwitcher.title")}</span>}
      {badge && badge.count > 0 && <AgentsBadge badge={badge} mobile={mobile} />}
    </button>
  );
}
