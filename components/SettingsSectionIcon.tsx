"use client";

import type { SettingsSection } from "@/lib/settings-navigation";

import { UiIcon, type UiIconName } from "./UiIcon";

const icons = {
  general: "settings", typography: "type", notifications: "bell", tools: "tools",
  models: "model", skills: "skills", agents: "people", mcp: "server", plugins: "plug",
} satisfies Record<SettingsSection, UiIconName>;

export function SettingsSectionIcon({ section, size = 16, strokeWidth }: { section: SettingsSection; size?: number; strokeWidth?: number }) {
  return <UiIcon name={icons[section]} size={size} strokeWidth={strokeWidth}
    className={section === "agents" ? "settings-section-icon is-agent" : "settings-section-icon"} />;
}
