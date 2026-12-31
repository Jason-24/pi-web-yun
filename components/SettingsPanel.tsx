"use client";

import { UiIcon } from "./UiIcon";
import dynamic from "next/dynamic";
import { memo, startTransition, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useBackToClose } from "@/hooks/useBackToClose";
import { dropPageEntries } from "@/lib/back-entries";
import { useI18n } from "@/hooks/useI18n";
import { useIsMobile } from "@/hooks/useIsMobile";
import { setGlassEffect, useGlassEffect, useTheme } from "@/hooks/useTheme";
import { THEME_OPTIONS, type ResolvedTheme, type ThemePreference } from "@/lib/theme";
import {
  CHAT_CONTENT_WIDTH_DEFAULT,
  CHAT_CONTENT_WIDTH_MAX,
  CHAT_CONTENT_WIDTH_MIN,
  CHAT_CONTENT_FONT_SIZE_DEFAULT,
  CHAT_CONTENT_FONT_SIZE_MAX,
  CHAT_CONTENT_FONT_SIZE_MIN,
  useChatAppearance,
} from "@/hooks/useChatAppearance";
import { useEnterSendMode, setEnterSendMode } from "@/hooks/useEnterSendMode";
import { sendAgentCommand } from "@/lib/agent-client";
import { clearStoredDrafts } from "@/lib/draft-store";
import type { ProjectTrustStatus, ToolSettingsResponse } from "@/lib/api-types";
import { SETTINGS_BUILTIN_TOOLS } from "@/lib/tool-presets";
import { NOTICE_SETTING_KEYS, type NoticeSettingKey, type NoticeSettings } from "@/lib/transcript-notices";
import {
  setLastSettingsSection,
  settingsSectionRequiresProject,
  type ModelsSettingsTarget,
  type SettingsSection,
} from "@/lib/settings-navigation";
import { focusModalPanel, listenForPanelEscape } from "@/lib/stacked-dialog";
import {
  isThinkingExpandedByDefault,
  setThinkingExpandedByDefault,
} from "@/lib/thinking-expansion-preference";
import { setupPushSubscription } from "@/lib/push-client";
import { setNotificationPreference, useNotificationPreferences } from "@/hooks/useNotificationPreferences";
import { ConfigButton, ConfigConfirmDialog, ConfigDetailNavigationContext, ConfigSwitch, type ConfigDetailNavigation } from "./SettingsUi";
import { FontPresets, FontSettings } from "./FontSettings";
import { HttpProxyForm } from "./HttpProxyForm";
import { SettingsSectionIcon } from "./SettingsSectionIcon";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";

// Settings sections stay unmounted until visited; load each heavy section chunk on demand.
const ModelsConfig = memo(dynamic(() => import("./ModelsConfig").then((mod) => mod.ModelsConfig)));
const SkillsConfig = memo(dynamic(() => import("./SkillsConfig").then((mod) => mod.SkillsConfig)));
const AgentsConfig = memo(dynamic(() => import("./AgentsConfig").then((mod) => mod.AgentsConfig)));
const PluginsConfig = memo(dynamic(() => import("./PluginsConfig").then((mod) => mod.PluginsConfig)));
const McpConfig = memo(dynamic(() => import("./McpConfig").then((mod) => mod.McpConfig)));

type SettingsExit = { afterClose?: () => void };

interface Props {
  embedded?: boolean;
  workspaceExitRef?: Ref<(afterClose: () => void) => void>;
  workspaceActions?: ReactNode;
  returnSessionTitle?: string;
  cwd: string | null;
  sessionId: string | null;
  initialSection: SettingsSection;
  /** The pane Settings › Models opens on, when `initialSection` is "models". */
  modelsTarget?: ModelsSettingsTarget | null;
  /** A phone opens on the list of sections instead of `initialSection` (the plain Settings button). */
  openAtHome?: boolean;
  onClose: () => void;
  onSessionReloaded: () => void;
  archivedCount: number | null;
  onOpenArchive: () => void;
  quoteSelectionEnabled: boolean;
  onQuoteSelectionChange: (enabled: boolean) => void;
  /** The page's trust status for `cwd`; Settings › MCP reloads when it changes, as after trusting. */
  projectTrust?: ProjectTrustStatus | null;
  /** Opens the page's trust dialog for `cwd`, above Settings; Settings › MCP's trust notice offers it. */
  onOpenTrustDialog?: () => void;
  /** Settings › MCP added a project server, which changed `cwd`'s trust (and may have trusted a fresh folder). */
  onProjectTrustChanged?: (cwd: string, status: ProjectTrustStatus) => void;
}

const PREVIEW_THEMES: ThemePreference[] = ["auto", "light", "dark", "breeze"];
const themeRank = (id: ThemePreference) => PREVIEW_THEMES.includes(id) ? PREVIEW_THEMES.indexOf(id) : PREVIEW_THEMES.length;
const APPEARANCE_THEME_OPTIONS = [...THEME_OPTIONS].sort((a, b) => themeRank(a.id) - themeRank(b.id));

function ThemePreview({ theme }: { theme: ResolvedTheme }) {
  return (
    <span className="settings-theme-fill" data-theme={theme}>
      <span className="settings-theme-rail"><i /><i /><i /><i /></span>
      <span className="settings-theme-chat"><i /><i /><i /><i /></span>
    </span>
  );
}

function AppearanceSettings() {
  const { locale, setLocale, supportedLocales, t } = useI18n();
  const { preference, setThemePreference } = useTheme();
  const glass = useGlassEffect();
  const [expanded, setExpanded] = useState(false);
  const featured = PREVIEW_THEMES.includes(preference) ? "breeze" : preference;
  const visibleThemes = APPEARANCE_THEME_OPTIONS.filter(({ id }) =>
    expanded || id === "auto" || id === "light" || id === "dark" || id === featured,
  );

  return (
    <section className="settings-general-section">
      <div className="settings-heading-row">
        <h3 className="settings-general-heading">{t("settings.appearance")}</h3>
        <button
          type="button"
          className="settings-theme-toggle"
          aria-expanded={expanded}
          aria-controls="settings-themes"
          onClick={() => setExpanded(!expanded)}
        >
          {t("settings.allThemes")}
          <SettingsChevron />
        </button>
      </div>
      <div id="settings-themes" role="radiogroup" aria-label={t("settings.appearance")} className="settings-theme-options">
        {visibleThemes.map((option) => (
          <label key={option.id} className="settings-theme-option">
            <input
              type="radio"
              name="theme"
              value={option.id}
              checked={preference === option.id}
              onChange={() => setThemePreference(option.id)}
              className="sr-only"
            />
            <span className="settings-theme-swatch" aria-hidden="true">
              {option.id === "auto" ? (
                <>
                  <ThemePreview theme="light" />
                  <ThemePreview theme="dark" />
                </>
              ) : <ThemePreview theme={option.id} />}
            </span>
            <span className="settings-theme-name">{t(option.label)}</span>
          </label>
        ))}
      </div>
      <div className="settings-chat-option settings-chat-switch-option">
        <span>{t("settings.glass")}</span>
        <ConfigSwitch checked={glass} label={t("settings.glass")} onChange={setGlassEffect} />
      </div>
      <label className="settings-chat-option settings-chat-switch-option">
        <span>{t("common.language")}</span>
        <span className="settings-choice">
          <select value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)}>
            {supportedLocales.map((plugin) => (
              <option key={plugin.id} value={plugin.id} lang={plugin.id}>{plugin.label}</option>
            ))}
          </select>
          <SettingsChevron />
        </span>
      </label>
    </section>
  );
}

function SettingsChevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

type QueueMode = "one-at-a-time" | "all";
type QueueModes = { steeringMode: QueueMode; followUpMode: QueueMode };
const QUEUE_MODE_SETTINGS = [
  ["steeringMode", "settings.steeringMode"],
  ["followUpMode", "settings.followUpMode"],
] as const;
const QUEUE_MODES = [
  ["one-at-a-time", "settings.queueModeOneAtATime"],
  ["all", "settings.queueModeAll"],
] as const;
const NOTIFICATION_KIND_SWITCHES = [
  ["turnComplete", "settings.notifyTurnComplete"],
  ["needsInput", "settings.notifyNeedsInput"],
] as const;

const GeneralSettings = memo(function GeneralSettings({
  quoteSelectionEnabled, onQuoteSelectionChange, archivedCount, onOpenArchive,
}: Pick<Props, "quoteSelectionEnabled" | "onQuoteSelectionChange" | "archivedCount" | "onOpenArchive">) {
  const { t } = useI18n();
  const enterSendMode = useEnterSendMode();
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [queueModes, setQueueModes] = useState<QueueModes | null>(null);
  const [queueModesSaving, setQueueModesSaving] = useState(false);
  const [queueModesError, setQueueModesError] = useState<string | null>(null);
  const [webAuthEnabled, setWebAuthEnabled] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    setThinkingExpanded(isThinkingExpandedByDefault());
    void fetch("/api/web-auth")
      .then((response) => response.ok ? response.json() : null)
      .then((data: { enabled?: boolean } | null) => setWebAuthEnabled(data?.enabled === true))
      .catch(() => {});
  }, []);

  const logOut = async () => {
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/web-auth", { method: "DELETE" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // Unsent text stays in this browser's storage otherwise.
      clearStoredDrafts();
      window.location.replace("/login");
    } catch {
      setLogoutError(t("auth.logoutFailed"));
    } finally {
      setLoggingOut(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/queue-modes")
      .then(async (response) => {
        const data = await readJsonOrThrow<QueueModes>(response);
        if (!cancelled) setQueueModes(data);
      })
      .catch((cause) => {
        if (!cancelled) setQueueModesError(errorMessage(cause));
      });
    return () => { cancelled = true; };
  }, []);

  // pi's steeringMode (#1771) and followUpMode; the server applies them to the open sessions too.
  const chooseQueueMode = async (key: keyof QueueModes, mode: QueueMode) => {
    setQueueModesSaving(true);
    setQueueModesError(null);
    try {
      const response = await fetch("/api/queue-modes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: mode }),
      });
      setQueueModes(await readJsonOrThrow<QueueModes>(response));
    } catch (cause) {
      setQueueModesError(errorMessage(cause));
    } finally {
      setQueueModesSaving(false);
    }
  };

  return (
    <div className="settings-general">
      <h2 className="settings-page-title">{t("settings.general")}</h2>
      <AppearanceSettings />
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.chat")}</h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.enterSendMode")}>
            <span>{t("settings.enterSendMode")}</span>
            <div className="settings-send-mode-options">
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="enter-send-mode"
                  value="enter"
                  checked={enterSendMode === "enter"}
                  onChange={() => setEnterSendMode("enter")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.enterSendModeEnter")}</span>
              </label>
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="enter-send-mode"
                  value="ctrlEnter"
                  checked={enterSendMode === "ctrlEnter"}
                  onChange={() => setEnterSendMode("ctrlEnter")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.enterSendModeCtrlEnter")}</span>
              </label>
            </div>
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.thinkingExpandedDefault")}</span>
            <ConfigSwitch
              checked={thinkingExpanded}
              label={t("settings.thinkingExpandedDefault")}
              onChange={(enabled) => {
                setThinkingExpandedByDefault(enabled);
                setThinkingExpanded(enabled);
              }}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.quoteSelection")}</span>
            <ConfigSwitch
              checked={quoteSelectionEnabled}
              label={t("settings.quoteSelection")}
              onChange={onQuoteSelectionChange}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" data-archive-entry="">
            <span id="settings-archive-label">{t("settings.archivedChats")}</span>
            <div className="settings-archive-actions">
              <span id="settings-archive-count" className="settings-scope">
                {archivedCount === null ? "—" : t("settings.archiveCount", { count: archivedCount })}
              </span>
              <ConfigButton id="settings-archive-manage" aria-labelledby="settings-archive-manage settings-archive-label"
                aria-describedby="settings-archive-count" onClick={onOpenArchive}>
                {t("settings.manageArchive")}
              </ConfigButton>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-general-section">
        <div className="settings-heading-row">
          <h3 className="settings-general-heading">{t("settings.queue")}</h3>
          <span className="settings-scope">{t("settings.queueScope")}</span>
        </div>
        <div className="settings-chat-options">
          {QUEUE_MODE_SETTINGS.map(([key, heading]) => (
            <label key={key} className="settings-chat-option settings-chat-switch-option">
              <span>{t(heading)}</span>
              <span className="settings-choice">
                <select
                  name={key}
                  value={queueModes?.[key] ?? ""}
                  disabled={queueModes === null || queueModesSaving}
                  onChange={(event) => void chooseQueueMode(key, event.target.value as QueueMode)}
                >
                  {!queueModes?.[key] && <option value="" disabled>—</option>}
                  {QUEUE_MODES.map(([mode, label]) => <option key={mode} value={mode}>{t(label)}</option>)}
                </select>
                <SettingsChevron />
              </span>
            </label>
          ))}
        </div>
        {queueModesError && <p role="alert" className="settings-general-error">{queueModesError}</p>}
      </section>

      {webAuthEnabled && (
        <section className="settings-general-section">
          <ConfigButton variant="secondary" disabled={loggingOut} onClick={() => void logOut()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
            </svg>
            {loggingOut ? t("auth.loggingOut") : t("auth.logOut")}
          </ConfigButton>
          {logoutError && <p role="alert" className="settings-general-error">{logoutError}</p>}
        </section>
      )}
    </div>
  );
});

const TypographySettings = memo(function TypographySettings() {
  const { t } = useI18n();
  const { width: chatContentWidth, setWidth: setChatContentWidth, fontSize, setFontSize } = useChatAppearance();
  const widthRatio = (chatContentWidth - CHAT_CONTENT_WIDTH_MIN) / (CHAT_CONTENT_WIDTH_MAX - CHAT_CONTENT_WIDTH_MIN);
  return (
    <div className="settings-general">
      <h2 className="settings-page-title">{t("settings.typography")}</h2>
      <div className="settings-font-gallery">
        <FontPresets />
        <div className="settings-type-sample">
          <div style={{ width: `${76 + 24 * widthRatio}%` }}>
            <p>{t("settings.fontSampleQuestion")}</p>
            <p>{t("settings.fontSampleAnswer")}</p>
            <code>saveDraft(sessionId, text)</code>
          </div>
        </div>
      </div>
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.customFonts")}</h3>
        <p id="settings-typography-description" className="settings-general-description">{t("settings.fontDescription")}</p>
        <div className="settings-chat-options">
          <FontSettings />
        </div>
      </section>
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.chatDisplay")}</h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-range-option">
            <div className="settings-chat-range-header">
              <label htmlFor="settings-chat-content-font-size">{t("settings.chatContentFontSize")}</label>
              <output htmlFor="settings-chat-content-font-size">{fontSize}px</output>
              <ConfigButton
                variant="ghost"
                size="small"
                className="settings-chat-reset"
                title={t("settings.resetChatContentFontSize")}
                aria-label={t("settings.resetChatContentFontSize")}
                disabled={fontSize === CHAT_CONTENT_FONT_SIZE_DEFAULT}
                onClick={() => setFontSize(CHAT_CONTENT_FONT_SIZE_DEFAULT)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5" />
                </svg>
              </ConfigButton>
            </div>
            <input
              id="settings-chat-content-font-size"
              type="range"
              min={CHAT_CONTENT_FONT_SIZE_MIN}
              max={CHAT_CONTENT_FONT_SIZE_MAX}
              step={1}
              value={fontSize}
              onChange={(event) => setFontSize(Number(event.target.value))}
            />
          </div>
          <div className="settings-chat-option settings-chat-range-option">
            <div className="settings-chat-range-header">
              <label htmlFor="settings-chat-content-width">{t("settings.chatContentWidth")}</label>
              <output htmlFor="settings-chat-content-width">{chatContentWidth}px</output>
              <ConfigButton
                variant="ghost"
                size="small"
                className="settings-chat-reset"
                title={t("settings.resetChatContentWidth")}
                aria-label={t("settings.resetChatContentWidth")}
                disabled={chatContentWidth === CHAT_CONTENT_WIDTH_DEFAULT}
                onClick={() => setChatContentWidth(CHAT_CONTENT_WIDTH_DEFAULT)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5" />
                </svg>
              </ConfigButton>
            </div>
            <input
              id="settings-chat-content-width"
              type="range"
              min={CHAT_CONTENT_WIDTH_MIN}
              max={CHAT_CONTENT_WIDTH_MAX}
              step={10}
              value={chatContentWidth}
              onChange={(event) => setChatContentWidth(Number(event.target.value))}
            />
          </div>
        </div>
      </section>
    </div>
  );
});

type ReloadProps = Pick<Props, "sessionId" | "onSessionReloaded">;

const NotificationSettings = memo(function NotificationSettings({ sessionId, onSessionReloaded }: ReloadProps) {
  const { t, locale } = useI18n();
  const [notices, setNotices] = useState<NoticeSettings | null>(null);
  const [noticeSaving, setNoticeSaving] = useState<NoticeSettingKey | null>(null);
  const [noticesError, setNoticesError] = useState<string | null>(null);
  const notificationPreferences = useNotificationPreferences();
  const [pushRegistering, setPushRegistering] = useState(false);
  const [pushStatus, setPushStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/notices")
      .then(async (response) => {
        const data = await readJsonOrThrow<{ notices: NoticeSettings }>(response);
        if (!cancelled) setNotices(data.notices);
      })
      .catch((cause) => {
        if (!cancelled) setNoticesError(errorMessage(cause));
      });
    return () => { cancelled = true; };
  }, []);

  // pi's notices.* (#1265); the open chat is read again to show or drop them.
  const toggleNotice = async (key: NoticeSettingKey, shown: boolean) => {
    setNoticeSaving(key);
    setNoticesError(null);
    try {
      const response = await fetch("/api/notices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, shown }),
      });
      const data = await readJsonOrThrow<{ notices: NoticeSettings }>(response);
      setNotices(data.notices);
      if (sessionId) onSessionReloaded();
    } catch (cause) {
      setNoticesError(errorMessage(cause));
    } finally {
      setNoticeSaving(null);
    }
  };

  const registerPush = async () => {
    if (pushRegistering) return;
    setPushRegistering(true);
    setPushStatus(null);
    try {
      if (typeof window === "undefined" || !("Notification" in window)) {
        throw new Error(t("settings.pushUnsupportedOrDenied"));
      }
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") throw new Error(t("settings.pushUnsupportedOrDenied"));
      const ok = await setupPushSubscription(locale, notificationPreferences);
      if (!ok) throw new Error(t("settings.pushUnsupportedOrDenied"));
      setPushStatus({ kind: "ok", message: t("settings.pushRegistered") });
    } catch (cause) {
      setPushStatus({ kind: "error", message: `${t("settings.pushRegisterFailed")} ${errorMessage(cause)}` });
    } finally {
      setPushRegistering(false);
    }
  };

  return (
    <div className="settings-general">
      <h2 className="settings-page-title">{t("settings.noticesAndNotifications")}</h2>
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.notices")}</h3>
        <div className="settings-chat-options">
          {NOTICE_SETTING_KEYS.map((key) => (
            <div key={key} className="settings-chat-option settings-chat-switch-option">
              <span>{t(`settings.notice.${key}`)}</span>
              <ConfigSwitch
                checked={notices?.[key] === true}
                loading={(notices === null && !noticesError) || noticeSaving === key}
                disabled={noticeSaving !== null}
                label={t(`settings.notice.${key}`)}
                describedBy="settings-notices-description"
                onChange={(shown) => void toggleNotice(key, shown)}
              />
            </div>
          ))}
        </div>
        <p id="settings-notices-description" className="settings-general-description">{t("settings.noticesDescription")}</p>
        <p role="alert" className="settings-switch-error">{noticesError}</p>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.notifications")}</h3>
        {/* AppShell follows these: it re-sends the push subscription or removes it (#2165). */}
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.browserNotifications")}</span>
            <ConfigSwitch
              checked={notificationPreferences.enabled}
              label={t("settings.browserNotifications")}
              onChange={(on) => {
                setPushStatus(null);
                setNotificationPreference("enabled", on);
              }}
            />
          </div>
          {NOTIFICATION_KIND_SWITCHES.map(([kind, label]) => (
            <div
              key={kind}
              className={`settings-chat-option settings-chat-switch-option is-nested${notificationPreferences.enabled ? "" : " is-disabled"}`}
            >
              <span>{t(label)}</span>
              <ConfigSwitch
                checked={notificationPreferences[kind]}
                disabled={!notificationPreferences.enabled}
                label={t(label)}
                onChange={(on) => setNotificationPreference(kind, on)}
              />
            </div>
          ))}
        </div>
        {/* The Android app has notifications and no push: nothing to register. */}
        {!(typeof window !== "undefined" && "Notification" in window && !("PushManager" in window)) && <div className="settings-shell-option">
          <span>{t("settings.pushPermissionDescription")}</span>
          <button
            type="button"
            className="config-button config-button-small config-button-secondary"
            disabled={pushRegistering || !notificationPreferences.enabled}
            onClick={() => void registerPush()}
          >
            {pushRegistering ? t("settings.pushRegisterLoading") : t("settings.pushRegister")}
          </button>
        </div>}
        {pushStatus && (
          <p
            role="status"
            className="settings-general-error"
            style={pushStatus.kind === "ok" ? { color: "var(--accent)" } : undefined}
          >
            {pushStatus.message}
          </p>
        )}
      </section>
    </div>
  );
});

const ToolSettings = memo(function ToolSettings({ sessionId, onSessionReloaded }: ReloadProps) {
  const { t } = useI18n();
  const [shellSettings, setShellSettings] = useState<ToolSettingsResponse | null>(null);
  const [shellSaving, setShellSaving] = useState(false);
  const [shellError, setShellError] = useState<string | null>(null);
  const [builtinToolsSaving, setBuiltinToolsSaving] = useState(false);
  const [builtinToolsError, setBuiltinToolsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/tools/settings")
      .then(async (response) => {
        const data = await readJsonOrThrow<ToolSettingsResponse>(response);
        if (!cancelled) setShellSettings(data);
      })
      .catch((cause) => {
        if (!cancelled) setShellError(errorMessage(cause));
      });
    return () => { cancelled = true; };
  }, []);

  const togglePowerShell = async (enabled: boolean) => {
    setShellSaving(true);
    setShellError(null);
    try {
      const response = await fetch("/api/tools/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = await readJsonOrThrow<ToolSettingsResponse>(response);
      setShellSettings(data);
      if (sessionId) {
        await sendAgentCommand(sessionId, { type: "reload" });
        onSessionReloaded();
      }
    } catch (cause) {
      setShellError(errorMessage(cause));
    } finally {
      setShellSaving(false);
    }
  };

  // The global defaultTools the configured preset follows: new sessions only.
  const toggleBuiltinTool = async (name: string, enabled: boolean) => {
    if (!shellSettings) return;
    setBuiltinToolsSaving(true);
    setBuiltinToolsError(null);
    try {
      const builtinTools = enabled ? [...shellSettings.builtinTools, name] : shellSettings.builtinTools.filter((tool) => tool !== name);
      const response = await fetch("/api/tools/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ builtinTools }),
      });
      const data = await readJsonOrThrow<ToolSettingsResponse>(response);
      setShellSettings(data);
    } catch (cause) {
      setBuiltinToolsError(errorMessage(cause));
    } finally {
      setBuiltinToolsSaving(false);
    }
  };

  return (
    <div className="settings-general settings-tools">
      <h2 className="settings-page-title">{t("settings.toolsAndNetwork")}</h2>
      {shellSettings && (
        <section className="settings-general-section">
          <h3 className="settings-general-heading">{t("settings.builtinTools")}</h3>
          <p id="settings-builtin-tools-description" className="settings-general-description">{t("settings.builtinToolsDescription")}</p>
          <div className="settings-send-mode-options settings-builtin-tools" role="group" aria-label={t("settings.builtinTools")} aria-describedby="settings-builtin-tools-description">
            {SETTINGS_BUILTIN_TOOLS.map((name) => (
              <label key={name} className="settings-send-mode-option">
                <input
                  type="checkbox"
                  checked={shellSettings.builtinTools.includes(name)}
                  disabled={builtinToolsSaving}
                  onChange={(event) => void toggleBuiltinTool(name, event.target.checked)}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{name === "bash" && shellSettings.powerShellEnabled ? "powershell" : name}</span>
              </label>
            ))}
          </div>
          <p role="alert" className="settings-switch-error">{builtinToolsError}</p>
          {shellSettings.isWindows && (
            <div className="settings-general-subsection">
              <h3 className="settings-general-heading">{t("settings.shellTool")}</h3>
              <p className="settings-general-description">{t("settings.shellToolDescription")}</p>
              <div className="settings-shell-option">
                <span>{t("settings.usePowerShell")}</span>
                <ConfigSwitch
                  checked={shellSettings.powerShellEnabled}
                  loading={shellSaving}
                  label={t("settings.usePowerShell")}
                  onChange={(enabled) => void togglePowerShell(enabled)}
                />
              </div>
              <p role="alert" className="settings-switch-error">{shellError}</p>
            </div>
          )}
        </section>
      )}
      {!shellSettings && shellError && (
        <section className="settings-general-section">
          <h3 className="settings-general-heading">{t("settings.builtinTools")}</h3>
          <p role="alert" className="settings-general-error">{shellError}</p>
        </section>
      )}

      <section className="settings-general-section">
        <HttpProxyForm label={t("settings.httpProxy")} />
      </section>
    </div>
  );
});

// A phone shows Settings one level at a time: the sections, a section (its list), a row's detail.
type PhoneLevel = "home" | "section" | "detail";

const PHONE_PARENT_LEVEL: Record<PhoneLevel, PhoneLevel> = { home: "home", section: "home", detail: "section" };
const PHONE_LEVEL_DEPTH: Record<PhoneLevel, number> = { home: 0, section: 1, detail: 2 };
const PHONE_LEVEL_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * A phone's level change slides the new level in: from the right going in,
 * from the left (a shorter way, fading up) going back, as a navigation stack
 * does. The header's Back and title fade in with it. Only the new level moves
 * (the old one is gone at once), so the main area clips it; nothing moves
 * under prefers-reduced-motion.
 */
function animatePhoneLevelChange(main: HTMLElement | null, header: HTMLElement | null, from: PhoneLevel, to: PhoneLevel) {
  if (!main || typeof main.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const forward = PHONE_LEVEL_DEPTH[to] > PHONE_LEVEL_DEPTH[from];
  main.animate(forward
    ? [
      { transform: "translateX(100%)", boxShadow: "-12px 0 24px rgba(0, 0, 0, 0.12)" },
      { transform: "translateX(0)", boxShadow: "-12px 0 24px rgba(0, 0, 0, 0)" },
    ]
    : [{ transform: "translateX(-30%)", opacity: 0.4 }, { transform: "translateX(0)", opacity: 1 }], {
    duration: 280,
    easing: PHONE_LEVEL_EASING,
  });
  header?.querySelectorAll<HTMLElement>(".settings-phone-back, .settings-dialog-title").forEach((element) => {
    element.animate([
      { opacity: 0, transform: `translateX(${forward ? 16 : -16}px)` },
      { opacity: 1, transform: "translateX(0)" },
    ], { duration: 220, easing: PHONE_LEVEL_EASING });
  });
}

/**
 * The phone's level, with an entry in the browser history for each level
 * entered, so the system Back gesture goes up one level instead of leaving the
 * page. The entry copies the current history state (Next's router reads it)
 * and keeps the URL. Closing Settings drops the entries it added.
 */
function usePhoneSettingsLevel(isPhone: boolean, openAtHome: boolean) {
  const [level, setLevel] = useState<PhoneLevel>(openAtHome ? "home" : "section");
  // A desktop shows a section, so a window narrowed to a phone's width stays
  // on it instead of falling back to the level the panel opened at.
  if (!isPhone && level !== "section") setLevel("section");
  const levelRef = useRef(level);
  levelRef.current = level;
  const pushedRef = useRef(0);
  const pendingEnterRef = useRef<PhoneLevel | null>(null);

  useLayoutEffect(() => {
    pendingEnterRef.current = null;
  }, [level]);

  useEffect(() => {
    if (!isPhone) return;
    const onPopState = () => {
      if (pushedRef.current === 0) return;
      pushedRef.current -= 1;
      pendingEnterRef.current = null;
      setLevel((current) => PHONE_PARENT_LEVEL[current]);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isPhone]);

  const enter = useCallback((next: PhoneLevel) => {
    if (!isPhone) return;
    if (levelRef.current === next) return;
    if (pendingEnterRef.current !== next) {
      window.history.pushState(window.history.state, "");
      pushedRef.current += 1;
      pendingEnterRef.current = next;
    }
    setLevel(next);
  }, [isPhone]);

  const goUp = useCallback(() => {
    // An entry this panel added: popstate goes up, as the system Back does.
    if (pushedRef.current > 0) window.history.back();
    else setLevel((current) => PHONE_PARENT_LEVEL[current]);
  }, []);

  const dropHistory = useCallback(() => {
    pendingEnterRef.current = null;
    const pushed = pushedRef.current;
    pushedRef.current = 0;
    if (pushed > 0) dropPageEntries(pushed);
  }, []);

  return { level, levelRef, enter, goUp, dropHistory };
}

export function SettingsPanel({
  embedded = false,
  workspaceExitRef,
  workspaceActions,
  returnSessionTitle,
  cwd,
  sessionId,
  initialSection,
  modelsTarget = null,
  openAtHome = false,
  onClose: closeSettings,
  onSessionReloaded,
  archivedCount,
  onOpenArchive,
  quoteSelectionEnabled,
  onQuoteSelectionChange,
  projectTrust,
  onOpenTrustDialog,
  onProjectTrustChanged,
}: Props) {
  const { t } = useI18n();
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [mountedSections, setMountedSections] = useState<ReadonlySet<SettingsSection>>(
    () => new Set([section]),
  );
  // Which sections need a project is decided once, in lib/settings-navigation.ts.
  const sections: { id: SettingsSection; label: string; requiresProject: boolean }[] = useMemo(() => ([
    { id: "general", label: t("settings.general") },
    { id: "typography", label: t("settings.typography") },
    { id: "notifications", label: t("settings.noticesAndNotifications") },
    { id: "tools", label: t("settings.toolsAndNetwork") },
    { id: "models", label: t("common.models") },
    { id: "skills", label: t("common.skills") },
    { id: "agents", label: t("common.agents") },
    { id: "plugins", label: t("common.plugins") },
    { id: "mcp", label: t("settings.mcp") },
  ] as const).map((item) => ({ ...item, requiresProject: settingsSectionRequiresProject(item.id) })), [t]);
  const sectionRequiresProject = settingsSectionRequiresProject(section);
  const isPhone = useIsMobile();
  const phone = usePhoneSettingsLevel(isPhone, openAtHome);
  const { dropHistory, enter: enterPhoneLevel, goUp: goUpPhoneLevel, levelRef: phoneLevelRef } = phone;
  const headerRef = useRef<HTMLDivElement>(null);
  const sectionNavRef = useRef<HTMLElement>(null);
  const backdropPressRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const shownPhoneLevelRef = useRef(phone.level);
  // Before paint, so the new level never shows in place first.
  useLayoutEffect(() => {
    const from = shownPhoneLevelRef.current;
    shownPhoneLevelRef.current = phone.level;
    if (isPhone && from !== phone.level) animatePhoneLevelChange(mainRef.current, headerRef.current, from, phone.level);
  }, [isPhone, phone.level]);
  // A docked panel can turn the sidebar into a horizontal strip without changing sections.
  useLayoutEffect(() => {
    if (isPhone) return;
    const nav = sectionNavRef.current;
    if (!nav) return;
    // ResizeObserver also delivers an initial entry after layout. Avoid forcing
    // layout synchronously on every click, or scrolling an already visible tab.
    const observer = new ResizeObserver(() => {
      if (nav.scrollWidth <= nav.clientWidth && nav.scrollHeight <= nav.clientHeight) return;
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const bounds = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < bounds.left - 1 || tab.right > bounds.right + 1 ||
          tab.top < bounds.top - 1 || tab.bottom > bounds.bottom + 1) {
        active.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
    observer.observe(nav);
    return () => observer.disconnect();
  }, [isPhone, section, t]);
  const finishExit = useCallback(({ afterClose }: SettingsExit) => {
    dropHistory();
    closeSettings();
    afterClose?.();
  }, [closeSettings, dropHistory]);
  const dirtySectionsRef = useRef<Set<SettingsSection>>(new Set());
  const [modelsSaving, setModelsSaving] = useState(false);
  const [exitAfterSave, setExitAfterSave] = useState<SettingsExit | null>(null);
  const [confirmClose, setConfirmClose] = useState<SettingsExit | null>(null);
  const reportDirty = useCallback((id: SettingsSection, dirty: boolean) => {
    if (dirty) dirtySectionsRef.current.add(id);
    else dirtySectionsRef.current.delete(id);
  }, []);
  const onModelsDirtyChange = useCallback((dirty: boolean, saving: boolean) => {
    reportDirty("models", dirty);
    setModelsSaving(saving);
  }, [reportDirty]);
  const onAgentsDirtyChange = useCallback((dirty: boolean) => reportDirty("agents", dirty), [reportDirty]);
  const onMcpDirtyChange = useCallback((dirty: boolean) => reportDirty("mcp", dirty), [reportDirty]);
  const requestExit = useCallback((destination: SettingsExit) => {
    // A submitted write cannot be discarded. Wait for its result and check
    // the draft against the file that actually made it to disk.
    if (modelsSaving) {
      setExitAfterSave(destination);
      return;
    }
    if (dirtySectionsRef.current.size > 0) {
      setConfirmClose(destination);
      return;
    }
    finishExit(destination);
  }, [finishExit, modelsSaving]);
  useEffect(() => {
    if (!exitAfterSave || modelsSaving) return;
    setExitAfterSave(null);
    requestExit(exitAfterSave);
  }, [exitAfterSave, modelsSaving, requestExit]);
  useImperativeHandle(workspaceExitRef, () => afterClose => requestExit({ afterClose }), [requestExit]);
  const requestClose = useCallback(() => requestExit({}), [requestExit]);
  const requestArchive = useCallback(() => requestExit({ afterClose: onOpenArchive }), [requestExit, onOpenArchive]);
  // The system Back: up a level, as the header's Back, then out of Settings.
  // Held at every level (#2228/#2278), so the entries under Settings' own ones
  // stay put; Back at home goes through requestClose so a dirty section confirms.
  useBackToClose(isPhone, () => {
    if (phone.level === "home") requestClose();
    else goUpPhoneLevel();
  });
  const sectionLabel = sections.find((item) => item.id === section)?.label ?? t("settings.title");
  // Named by the detail's active row (ConfigSidebarItem); none until one reports.
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  // Each visited section keeps its own editor and draft across tab changes.
  const [desktopDetails, setDesktopDetails] = useState<Partial<Record<SettingsSection, boolean>>>({});
  // Project-scoped sections remount when cwd changes, so clear their desktop detail state.
  useEffect(() => {
    setDesktopDetails((current) => (
      current.skills || current.agents || current.plugins || current.mcp
        ? { ...current, skills: false, agents: false, plugins: false, mcp: false }
        : current
    ));
  }, [cwd]);
  const editingSection = !isPhone && desktopDetails[section] === true;
  const sectionDetailNavigations = useMemo(() => {
    const map = {} as Record<SettingsSection, ConfigDetailNavigation>;
    for (const item of sections) {
      const open = isPhone
        ? section === item.id && phone.level === "detail"
        : desktopDetails[item.id] === true;
      map[item.id] = {
        detailOpen: open,
        detailVisible: open && section === item.id,
        backLabel: isPhone ? undefined : t("settings.backTo", { name: item.label }),
        openDetail: () => {
          if (!isPhone) {
            setDesktopDetails((current) => (current[item.id] ? current : { ...current, [item.id]: true }));
            return;
          }
          if (section !== item.id || phoneLevelRef.current !== "section") return;
          setDetailTitle(null);
          enterPhoneLevel("detail");
        },
        closeDetail: () => {
          if (!isPhone) setDesktopDetails((current) => (current[item.id] ? { ...current, [item.id]: false } : current));
          else if (section === item.id && phoneLevelRef.current === "detail") goUpPhoneLevel();
        },
        reportDetailTitle: isPhone && section === item.id ? setDetailTitle : () => {},
      };
    }
    return map;
  }, [desktopDetails, enterPhoneLevel, goUpPhoneLevel, isPhone, phone.level, phoneLevelRef, section, sections, t]);
  const detailNavigation = sectionDetailNavigations[section];

  // Only remember a section that actually opened, even if a pending switch was interrupted.
  useEffect(() => setLastSettingsSection(section), [section]);

  // Bubble phase, unless something nearer handled the key. The trust dialog,
  // which opens above Settings, takes Escape in the capture phase and stops it,
  // so one Escape closes that dialog and leaves Settings open.
  useEffect(() => listenForPanelEscape(document, editingSection ? detailNavigation.closeDetail : requestClose),
    [detailNavigation, editingSection, requestClose]);

  // Focus moves into Settings as it opens and back to what had it once it closes. Left
  // on the chat composer (a bare /mcp opens Settings from there), Escape would reach the
  // composer first and stop a running agent, which also kept Settings open. A layout
  // effect, so the opener is read before a section focuses its own search box.
  const dialogRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => focusModalPanel(document, dialogRef.current, {
    restoreTextEntry: !window.matchMedia?.("(pointer: coarse)").matches,
  }), []);

  useEffect(() => {
    if (cwd || !sectionRequiresProject) return;
    setSection("general");
    setMountedSections((current) => new Set(current).add("general"));
  }, [cwd, sectionRequiresProject]);

  const activateSection = (nextSection: SettingsSection) => {
    if (nextSection === section && editingSection) detailNavigation.closeDetail();
    setMountedSections((current) => current.has(nextSection) ? current : new Set(current).add(nextSection));
    setSection(nextSection);
  };

  const openSectionFromHome = (nextSection: SettingsSection) => {
    startTransition(() => {
      activateSection(nextSection);
      enterPhoneLevel("section");
    });
  };

  const sectionHost = (id: SettingsSection, content: ReactNode) => mountedSections.has(id) ? (
    <div
      key={id}
      hidden={section !== id || phone.level === "home"}
      data-phone-level={isPhone ? phone.level : undefined}
      className="settings-section-host"
    >
      <ConfigDetailNavigationContext.Provider value={sectionDetailNavigations[id]}>
        {content}
      </ConfigDetailNavigationContext.Provider>
    </div>
  ) : null;

  return (
    <div
      ref={dialogRef}
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : true}
      aria-label={t("settings.title")}
      tabIndex={-1}
      onPointerDown={(event) => {
        backdropPressRef.current = event.target === event.currentTarget;
      }}
      onPointerCancel={() => { backdropPressRef.current = false; }}
      onClick={(event) => {
        const pressedBackdrop = backdropPressRef.current;
        backdropPressRef.current = false;
        if (!embedded && pressedBackdrop && event.target === event.currentTarget) requestClose();
      }}
      className={`settings-dialog-backdrop${embedded ? " is-embedded" : " motion-open-backdrop"}`}
    >
      <div className={`settings-dialog-surface${embedded ? "" : " motion-open-dialog"}`}>
        <div ref={headerRef} className="settings-dialog-header">
          {embedded && !isPhone && (
            <div className="settings-workspace-row">
              <button type="button" className="settings-workspace-back" onClick={requestClose} title={returnSessionTitle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6-6 6 6 6M4 12h16" /></svg>
                <span>{returnSessionTitle ? t("settings.backToConversation") : t("settings.backTo", { name: t("navigation.home") })}</span>
              </button>
              {workspaceActions}
            </div>
          )}
          {isPhone && phone.level !== "home" && (() => {
            const backName = phone.level === "detail" ? sectionLabel : t("settings.title");
            return (
              <button
                type="button"
                className="settings-phone-back"
                onClick={goUpPhoneLevel}
                aria-label={t("settings.backTo", { name: backName })}
              >
                <UiIcon name="back" size={20} />
                <span>{backName}</span>
              </button>
            );
          })()}
          {/* A phone names the level it shows: Settings, the section, the detail's row. */}
          {(!embedded || isPhone) && <strong className="settings-dialog-title">
            {!isPhone || phone.level === "home"
              ? t("settings.title")
              : phone.level === "section" ? sectionLabel : detailTitle}
          </strong>}
          <nav ref={sectionNavRef} aria-label={t("settings.title")} className="settings-section-tabs">
            {sections.map((item) => {
              const selected = section === item.id;
              const disabled = item.requiresProject && !cwd;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="settings-section-tab"
                  data-section={item.id}
                  disabled={disabled}
                  title={disabled ? t("settings.projectRequired") : item.label}
                  aria-current={selected ? "page" : undefined}
                  onClick={() => startTransition(() => activateSection(item.id))}
                >
                  <SettingsSectionIcon section={item.id} size={18} strokeWidth={1.65} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          {(!embedded || isPhone) && (
            <button type="button" onClick={requestClose} title={t("i18n.close")} aria-label={t("i18n.close")} className="config-close-button settings-dialog-close"><UiIcon name="close" size={20} /></button>
          )}
        </div>

        <main ref={mainRef} className="settings-dialog-main">
          {isPhone && phone.level === "home" && (
            <nav aria-label={t("settings.title")} className="settings-phone-home">
              {sections.map((item) => {
                const disabled = item.requiresProject && !cwd;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="settings-phone-home-item"
                    disabled={disabled}
                    aria-describedby={disabled ? `settings-phone-home-${item.id}-note` : undefined}
                    onClick={() => openSectionFromHome(item.id)}
                  >
                    <SettingsSectionIcon section={item.id} size={20} />
                    <span className="settings-phone-home-label">
                      <span>{item.label}</span>
                      {disabled && (
                        <span id={`settings-phone-home-${item.id}-note`} className="settings-phone-home-note">
                          {t("settings.projectRequired")}
                        </span>
                      )}
                    </span>
                    <UiIcon name="next" size={16} className="settings-phone-home-chevron" />
                  </button>
                );
              })}
            </nav>
          )}
          {sectionHost("general", <GeneralSettings quoteSelectionEnabled={quoteSelectionEnabled} onQuoteSelectionChange={onQuoteSelectionChange}
            archivedCount={archivedCount} onOpenArchive={requestArchive} />)}
          {sectionHost("typography", <TypographySettings />)}
          {sectionHost("notifications", <NotificationSettings sessionId={sessionId} onSessionReloaded={onSessionReloaded} />)}
          {sectionHost("tools", <ToolSettings sessionId={sessionId} onSessionReloaded={onSessionReloaded} />)}
          {sectionHost("models", <ModelsConfig embedded cwd={cwd} initialTarget={initialSection === "models" ? modelsTarget : null}
            onDirtyChange={onModelsDirtyChange} pauseAutosave={!!(confirmClose || exitAfterSave)} onClose={requestClose} />)}
          {/* Visited sections stay mounted, so the ones whose answer depends on trust take the page's
              status and load again in place when trusting from Settings › MCP changes it. */}
          {cwd && sectionHost("skills", <SkillsConfig embedded key={cwd} cwd={cwd} trust={projectTrust} onTrustProject={onOpenTrustDialog} onProjectTrustChanged={onProjectTrustChanged} onClose={requestClose} />)}
          {cwd && sectionHost("agents", <AgentsConfig embedded key={cwd} cwd={cwd} sessionId={sessionId} trust={projectTrust} onDirtyChange={onAgentsDirtyChange} onClose={requestClose} onReloaded={onSessionReloaded} />)}
          {cwd && sectionHost("plugins", <PluginsConfig embedded key={cwd} cwd={cwd} sessionId={sessionId} trust={projectTrust} onTrustProject={onOpenTrustDialog} onClose={requestClose} onReloaded={onSessionReloaded} />)}
          {/* No project needed: the global mcp.json is listed alone, and a project adds its group. */}
          {sectionHost("mcp", <McpConfig embedded key={cwd ?? ""} cwd={cwd} trust={projectTrust} onTrustProject={onOpenTrustDialog} onProjectTrustChanged={onProjectTrustChanged} onDirtyChange={onMcpDirtyChange} onClose={requestClose} />)}
        </main>
      </div>
      {confirmClose && (
        <ConfigConfirmDialog
          heading={t("settings.unsavedTitle")}
          body={t("settings.unsavedHint")}
          cancelLabel={t("settings.keepEditing")}
          confirmLabel={t("settings.discardAndClose")}
          onCancel={() => setConfirmClose(null)}
          onConfirm={() => finishExit(confirmClose)}
        />
      )}
    </div>
  );
}
