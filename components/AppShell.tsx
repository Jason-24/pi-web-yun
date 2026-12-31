"use client";

import { ProjectBreadcrumb } from "./ProjectBreadcrumb";
import { UiIcon } from "./UiIcon";
import { startTransition, Suspense, useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { flushSync, preinit } from "react-dom";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useGlobalKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useSurfaceTransition } from "@/hooks/useSurfaceTransition";
import { useSidebarMotion } from "@/hooks/useSidebarMotion";
import { OpenSessionContext } from "./open-session-context";
import { SessionSidebar, type SelectSessionOptions, type SessionSidebarControl } from "./SessionSidebar";
import { ComposeIcon, FolderIcon, SidebarToggleIcon } from "./SidebarIcons";
import { useSidebarPeek } from "@/hooks/useSidebarPeek";
import { ChatWindow } from "./ChatWindow";
import type { ChatToolbarFeed, ChatToolbarState } from "@/lib/chat-toolbar-feed";
import { sameChatToolbarShell, selectChatToolbarShell, useChatToolbarSlice, useChatToolbarState } from "@/hooks/useChatToolbar";
import { ContextUsageIndicator } from "./ContextUsageIndicator";
import { HomeView } from "./HomeView";
import type { ArchiveSnapshot } from "@/lib/session-archive";
import { WorkspaceNavigation, WORKSPACE_VIEW_LABELS, type WorkspacePanel, type WorkspaceView } from "./WorkspaceNavigation";
import { sessionDisplayTitle } from "@/lib/session-fork-name";
import { createTopPanelEscapeListener, isPressOutside } from "@/lib/top-panel-dismiss";
import { NewSessionContextBar, type NewSessionContextControl, type NewSessionContextBarHandle } from "./NewSessionContextBar";
import { sessionRowTitle } from "./SessionTree";
import { GetStarted } from "./GetStarted";
import { useNoModelsAvailable } from "./ModelOnboarding";
import { showsProjectPlaceholder } from "@/lib/model-onboarding";
import type { ChatScrollPosition } from "@/lib/chat-scroll-position";
import { TabBar, type Tab } from "./TabBar";
import { movePanelTab, orderPanelTabs, panelTabAfterClosing } from "@/lib/panel-tab-order";
import { dropDeletedFileTabs, movedFilePath, updateKeptFileTabIds, openFileTab, retargetFileTabId, retargetFileTabs, saveFileViewerState, saveParkedFileViewerState, switchFileWorkspace, type ParkedFileWorkspace } from "./file-tab-state";
import { FILE_PANEL_LAYOUT_KEY, restoreFilePanelLayout, serializeFilePanelLayout } from "./file-panel-layout";
import { LongLivedUiTab } from "./LongLivedUiTab";
import { LONG_LIVED_UI_TAB_PREFIX, type LongLivedUiFeed, type LongLivedUiTab as LongLivedUiTabInfo } from "@/lib/long-lived-ui-feed";
import { isAudioPath, isVideoPath } from "@/lib/file-types";
import { dropFileDrafts, endFileDraft, hasUnsavedFileDraft, moveFileDrafts } from "@/lib/file-drafts";
import type { ProjectTrustFailure } from "./ProjectTrustDialog";
import { BranchNavigator } from "./BranchNavigator";
import { AgentMiniStrip } from "./AgentMiniStrip";
import { SubagentList } from "./SubagentList";
import { AgentSessionPanel } from "./AgentSessionPanel";
import { SessionInfoPanel, type SessionCopyField } from "./SessionInfoPanel";
import { AgentsButton, ProjectTrustWarningButton } from "./TopBarButtons";
import { DebugPanelBoundary } from "./DebugPanelBoundary";
import { SessionOverview } from "./SessionOverview";
import { PanelChanges, PanelFileEmpty, PanelTabSwitcher, PanelToolLauncher } from "./PanelTools";
import { PANEL_CHANGES_ID, PANEL_FILES_ID, PANEL_LAUNCHER_ID, isFileWorkspaceTab, panelToolShortcut, workspaceShortcut, type PanelTool } from "@/lib/panel-tools";
import { SessionChatPanel } from "./SessionChatPanel";
import { SessionExportButton } from "./SessionExportButton";
import { newTerminalTab, nextTerminalNumber, restoreTerminalTabs, terminalTabLabel, TERMINAL_TABS_KEY, type TerminalTab } from "./terminal-tab-state";
import { appendSideTab, restoreSideTabs, sideTabsKey } from "./side-tab-state";
import { useGlassEffect, useTheme } from "@/hooks/useTheme";
import { useFontPreferences } from "@/hooks/useFontPreferences";
import { useI18n } from "@/hooks/useI18n";
import { useBackToClose } from "@/hooks/useBackToClose";
import { useIsMobile, useIsNarrowMobile, useIsWorkbenchDesktop } from "@/hooks/useIsMobile";
import { useSessionSwipe } from "@/hooks/useSessionSwipe";
import { useViewportHeight } from "@/hooks/useViewportHeight";
import { useResizablePanel } from "@/hooks/useResizablePanel";
import { useAudio } from "@/hooks/useAudio";
import { SELECT_WAIT_MS, noteSessionNavigation, selectWhenSessionViewReady, whenSessionViewReady } from "@/lib/session-view-prefetch";
import { CLIPBOARD_FAILURE_EVENT, copyText } from "@/lib/clipboard";
import { getFileName, normalizeFilePathSlashes } from "@/lib/file-paths";
import { buildAtMentionText, buildAtMentionsText, buildFileLineMentionText } from "@/lib/file-fuzzy";
import {
  claimExtensionAttentionNotification,
  shouldShowBrowserNotification,
  showBrowserNotification,
} from "@/lib/browser-notifications";
import { removePushSubscription, setupPushSubscription } from "@/lib/push-client";
import { notificationAllowed, type NotificationKind } from "@/lib/notification-preferences";
import { sessionNotificationTitle } from "@/lib/session-fork-name";
import { getNotificationPreferences, useNotificationPreferences } from "@/hooks/useNotificationPreferences";
import { usePushStream } from "@/hooks/usePushStream";
import { isSessionInFront, useFrontSession } from "@/hooks/useFrontSession";
import { startPageVisibilityTracking } from "@/lib/page-debug";
import type { DebugClientSession } from "@/lib/debug-types";
import { getInitialNavigation, linkedSessionId, withTabOpen } from "@/lib/initial-navigation";
import { SIDEBAR_SETTLE_MS, sidebarOpenAtBreakpoint, sidebarSearchQuery, toggleSidebarOpen } from "@/lib/sidebar-open";
import { forgetRequestedCwd } from "@/lib/forget-requested-cwd";
import { clearTabOpenSession, getTabOpen, setTabOpenNewSession, setTabOpenSession } from "@/lib/tab-session";
import { mergeCatalogRow } from "./session-catalog-helpers";
import type { SessionUiState } from "@/lib/session-ui-state-shared";
import { clearDraft, getDraft, newSessionDraftKeyFor, parkedNewSessionDraftKey, rekeyDraft } from "@/lib/draft-store";
import {
  contextForCwd,
  type NewSessionContext,
  type NewSessionMove,
  type NewSessionOptions,
  type NewSessionTarget,
  type ProjectChoice,
} from "@/lib/new-session-context";
import {
  clearLastOpen,
  getLastOpenSession,
  setLastOpenSession,
  workspaceKeyOf,
} from "@/lib/workspace-memory";
import {
  getDefaultRightPanelWidth,
  getRightPanelMaxWidth,
  getSidebarMaxWidth,
  shouldCollapseFileTreeForReading,
  RIGHT_PANEL_FALLBACK_WIDTH,
  RIGHT_PANEL_MAX_WIDTH,
  RIGHT_PANEL_MIN_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from "@/lib/panel-layout";
import type { BlockingExtensionUiRequest, SessionInfo } from "@/lib/types";
import type { McpErrorResponse, ProjectTrustStatus } from "@/lib/api-types";
import type { ChatInputHandle } from "./ChatInput";
import type { AgentEndInfo, NewSessionChoices } from "@/hooks/useAgentSession";
import { formatCostShort } from "@/lib/session-stats-format";
import type { FileViewerState } from "@/lib/file-viewer-state";
import type { FileLinkTarget } from "@/lib/file-links";
import { PRESET_READ_ONLY } from "@/lib/tool-presets";
import { createSideChat, deleteFamilyMember } from "@/lib/side-chat-client";
import { sideChatHit } from "@/lib/session-search-hit";
import { getAgentStripMembers, getAgentsBadge, getSessionFamily, isHiddenRelation, sideChatTitle } from "@/lib/session-family";
import { getLastSettingsSection, type ModelsSettingsTarget, type SettingsSection } from "@/lib/settings-navigation";
import { focusIfLost } from "@/lib/stacked-dialog";
import { loadAgentStripLocked, saveAgentStripLocked } from "@/lib/agent-strip-lock";
import { claimDoneChime } from "@/lib/done-chime";
import { loadPagePart } from "@/lib/page-part";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import { missingCwdFromBody } from "@/lib/missing-cwd";

// Lazy-load default-closed heavy panels (xterm, FileViewer, Settings, Debug, etc.)
// so the initial `/` route avoids parsing and shipping their bundles until opened.
const FileViewer = dynamic(() => loadPagePart(() => import("./FileViewer").then((mod) => mod.FileViewer)), { ssr: false });
const LazySettingsPanel = dynamic(() => loadPagePart(() => import("./SettingsPanel").then((mod) => mod.SettingsPanel)));
let preparedSettings: typeof LazySettingsPanel | undefined;
function prepareSettings() {
  if (preparedSettings) return;
  void import("./SettingsPanel").then((mod) => {
    preparedSettings = mod.SettingsPanel;
  }).catch(() => {}); // Only an actual open may trigger loadPagePart's reload.
}

function SettingsPanel(props: React.ComponentProps<typeof LazySettingsPanel>) {
  // Snapshot the prepared component on mount. A late import must never replace
  // an open editor or discard its drafts.
  const [Panel] = useState(() => preparedSettings ?? LazySettingsPanel);
  return <Panel {...props} />;
}

const ProjectTrustDialog = dynamic(() => loadPagePart(() => import("./ProjectTrustDialog").then((mod) => mod.ProjectTrustDialog)), { ssr: false });
const SystemPromptPanel = dynamic(() => loadPagePart(() => import("./SystemPromptPanel").then((mod) => mod.SystemPromptPanel)), { ssr: false });
const ToolDefinitionsPanel = dynamic(() => loadPagePart(() => import("./ToolDefinitionsPanel").then((mod) => mod.ToolDefinitionsPanel)), { ssr: false });
const DebugPanel = dynamic(() => loadPagePart(() => import("./DebugPanel").then((mod) => mod.DebugPanel)), { ssr: false });
const TerminalPanel = dynamic(() => loadPagePart(() => import("./TerminalPanel").then((mod) => mod.TerminalPanel)), { ssr: false });
const ArchiveView = dynamic(() => loadPagePart(() => import("./ArchiveView").then((mod) => mod.ArchiveView)), { ssr: false });
const SessionHistoryViewer = dynamic(() => loadPagePart(() => import("./SessionHistoryViewer").then((mod) => mod.SessionHistoryViewer)), { ssr: false });

type AutoNameStatus =
  | { kind: "idle" }
  | { kind: "naming" }
  | { kind: "success" }
  | { kind: "error"; message: string };

// app/globals.css: 36px, 44px on a phone or touch screen.
const TOP_BAR_ICON_BUTTON_SIZE = "var(--top-bar-height)";
// pi's built-in tools that never change a file; any other tool may (#1144).
const READ_ONLY_TOOL_NAMES = new Set(PRESET_READ_ONLY);
const TOOL_END_REFRESH_MS = 1000;

/** Panel tab id of the last sub-agent tab, or null when there is none. */
const NO_LONG_LIVED_UI_TABS: readonly LongLivedUiTabInfo[] = [];
const noLongLivedUiTabs = () => NO_LONG_LIVED_UI_TABS;
const subscribeNowhere = () => () => {};

/** Renders from the main chat's toolbar state by itself: a message re-renders this, not the page. */
function ToolbarStateView({ feed, children }: { feed: ChatToolbarFeed | null; children: (state: ChatToolbarState) => ReactNode }) {
  const state = useChatToolbarState(feed);
  return <>{children(state)}</>;
}

export function AppShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [initialNavigation, setInitialNavigation] = useState(() => getInitialNavigation(searchParams));
  const [homeOpen, setHomeOpen] = useState(() => !initialNavigation.sessionId && !initialNavigation.requestedCwd);
  // Keep the system-theme subscription mounted for the lifetime of the app.
  const { theme } = useTheme();
  if (theme === "looseleaf") preinit("/themes/looseleaf.css", { as: "style", precedence: "theme" });
  const glass = useGlassEffect();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-glass", glass);
  }, [glass]);
  // Restore fonts even when Settings and the chat composer have not been opened.
  useFontPreferences();
  const { locale, t: translate } = useI18n();
  const [clipboardFailed, setClipboardFailed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFailure = () => {
      clearTimeout(timer);
      setClipboardFailed(true);
      timer = setTimeout(() => setClipboardFailed(false), 4000);
    };
    window.addEventListener(CLIPBOARD_FAILURE_EVENT, onFailure);
    return () => { window.removeEventListener(CLIPBOARD_FAILURE_EVENT, onFailure); clearTimeout(timer); };
  }, []);
  const isMobile = useIsMobile();
  const isNarrowMobile = useIsNarrowMobile();
  const isWorkbenchDesktop = useIsWorkbenchDesktop();
  const [fileExplorerDock, setFileExplorerDock] = useState<HTMLDivElement | null>(null);
  useViewportHeight();

  // Once the user has granted notification permission, register a Web Push
  // subscription so the server can notify backgrounded PWAs (notably iOS,
  // which suspends page JS and never receives the SSE completion event). The
  // notification switches (Settings › General, any tab) re-send it with the
  // kinds they want, and the master switch off removes it (#2165).
  const notificationPreferences = useNotificationPreferences();
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    // The stored switches, not the render's: after server rendering the first
    // render has all of them on, and a page with the master off must not
    // subscribe for that moment.
    const preferences = getNotificationPreferences();
    if (!preferences.enabled) {
      void removePushSubscription();
      return;
    }
    if (Notification.permission !== "granted") return;
    void setupPushSubscription(locale, preferences);
  }, [locale, notificationPreferences]);
  // Audio ownership lives here (not in ChatWindow) so the completion tone can
  // also fire for tasks finishing in a non-active workspace whose ChatWindow
  // is not mounted. ChatWindow receives the audio callbacks as props.
  const { soundEnabled, onSoundToggle, playDoneSound, unlockAudio, holdAudio, soundEnabledRef } = useAudio();
  const [quoteSelectionEnabled, setQuoteSelectionEnabled] = useState(false);
  useEffect(() => {
    try {
      setQuoteSelectionEnabled(localStorage.getItem("pi-quote-selection-enabled") === "true");
    } catch {
      // Browser storage is best-effort.
    }
  }, []);
  const handleQuoteSelectionChange = useCallback((enabled: boolean) => {
    setQuoteSelectionEnabled(enabled);
    try {
      localStorage.setItem("pi-quote-selection-enabled", String(enabled));
    } catch {
      // Keep the current page usable when storage is unavailable.
    }
  }, []);
  const notifiedAttentionRequestIdsRef = useRef(new Set<string>());
  // Sessions that finished while the tab was out of sight (#1484): the browser
  // Notification fires for the selected session, which the sidebar's unread
  // markers exclude ("already looking" — false while hidden). The favicon keeps
  // their badge until the tab is opened again; never persisted, never dotted.
  const [hiddenFinishedSessionIds, setHiddenFinishedSessionIds] = useState<Set<string>>(new Set());
  // The page showing that session, or another page's sidebar, may have chimed
  // for the same completion already (#1688).
  const handleBackgroundTaskDone = useCallback((sessionIds: string[], since: number) => {
    if (soundEnabledRef.current && claimDoneChime(sessionIds, since)) playDoneSound();
  }, [playDoneSound, soundEnabledRef]);
  const [selectedSession, setSelectedSession] = useState<SessionInfo | null>(null);
  // Latest selection readable from async callbacks whose captured state is
  // stale (e.g. a delete that completes after the user navigated away).
  const selectedSessionRef = useRef(selectedSession);
  selectedSessionRef.current = selectedSession;
  const [sessionCatalog, setSessionCatalog] = useState<SessionInfo[]>([]);
  // null until the sidebar loads visibility, so hidden sessions cannot flash on Home.
  const [removedProjects, setRemovedProjects] = useState<SessionUiState["removedProjects"] | null>(null);
  const [archiveSnapshot, setArchiveSnapshot] = useState<ArchiveSnapshot>({ entries: [], loaded: false, error: null });
  const [archiveProjectKey, setArchiveProjectKey] = useState<string | null>(null);
  const homeSessions = useMemo(() => {
    const archivedIds = new Set(archiveSnapshot.entries.map((entry) => entry.session.id));
    return sessionCatalog.filter((session) => !archivedIds.has(session.id));
  }, [archiveSnapshot.entries, sessionCatalog]);
  // For callbacks the sidebar holds: a new list must not hand it new callbacks (it is memo()).
  const sessionCatalogRef = useRef(sessionCatalog);
  sessionCatalogRef.current = sessionCatalog;
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const handleSessionsChange = useCallback((sessions: SessionInfo[]) => {
    setSessionCatalog(sessions);
    setCatalogLoaded(true);
    // The sidebar hydrates metadata after the selected session has already
    // mounted. Merge that update into the active session without changing the
    // ChatWindow key or restarting its history load.
    setSelectedSession((current) => {
      if (!current) return current;
      const refreshed = sessions.find((session) => session.id === current.id);
      return refreshed ? mergeCatalogRow(current, refreshed) : current;
    });
  }, []);
  const sessionsWithSelection = useMemo(() => {
    // Usually the list's own row: the list itself then, whose families are known (listSessionFamilies()).
    if (!selectedSession || sessionCatalog.includes(selectedSession)) return sessionCatalog;
    return [
      ...sessionCatalog.filter((session) => session.id !== selectedSession.id),
      selectedSession,
    ];
  }, [selectedSession, sessionCatalog]);
  const activeSessionFamily = useMemo(
    () => getSessionFamily(sessionsWithSelection, selectedSession?.id),
    [selectedSession?.id, sessionsWithSelection],
  );
  const [runningSessionIds, setRunningSessionIds] = useState<Set<string>>(() => new Set());
  const [sessionActivity, setSessionActivity] = useState<{
    awaiting: Set<string>;
    unread: Set<string>;
    subagentsActive: Set<string>;
  }>(() => ({ awaiting: new Set(), unread: new Set(), subagentsActive: new Set() }));
  const handleRunningSessionIdsChange = useCallback((ids: Set<string>) => {
    setRunningSessionIds((previous) => {
      if (previous.size === ids.size && [...ids].every((id) => previous.has(id))) return previous;
      return ids;
    });
  }, []);
  const agentsBadge = activeSessionFamily ? getAgentsBadge(activeSessionFamily.subagents, runningSessionIds) : null;
  const agentsButtonLabel = agentsBadge?.running
    ? translate("agentSwitcher.titleRunning", { count: agentsBadge.count })
    : translate("agentSwitcher.title");
  // A subagent or side chat in the main chat gets the Agents strip under the toolbar (#1658).
  // It shows whenever the full switcher is closed, so the Agents button swaps the two there.
  // On the main agent only while this browser has it locked (the strip's own padlock);
  // otherwise the button opens and closes the switcher there as before.
  const [agentStripLocked, setAgentStripLocked] = useState(loadAgentStripLocked);
  const agentStripMembers = useMemo(
    () => getAgentStripMembers(activeSessionFamily, selectedSession?.id, agentStripLocked),
    [activeSessionFamily, selectedSession?.id, agentStripLocked],
  );
  // The Agents button on screen (one of its places at a time): focus goes back to it when the
  // switcher closes on a pick or the strip leaves under the keyboard.
  const agentsButtonRef = useRef<HTMLButtonElement | null>(null);
  const handleToggleAgentStripLock = useCallback(() => {
    const next = !agentStripLocked;
    setAgentStripLocked(next);
    saveAgentStripLocked(next);
    // Unlocked on the main agent, the strip and its padlock leave the page.
    if (!next) requestAnimationFrame(() => focusIfLost(document, agentsButtonRef.current));
  }, [agentStripLocked]);
  // The temporary id distinguishes consecutive fresh composers in one cwd.
  const [newSessionCwd, setNewSessionCwd] = useState<string | null>(null);
  const [newSessionDraftId, setNewSessionDraftId] = useState("initial");
  const activeNewSessionDraftKeyRef = useRef<string | null>(null);
  // The bar above a fresh composer (NewSessionContextBar): the sidebar reports
  // what it shows and carries out its moves, which remount the composer. Its
  // model and reasoning picks, as it last reported them, go along with the
  // draft to the composer that replaces it, which takes them once.
  const sidebarControlRef = useRef<SessionSidebarControl | null>(null);
  const [sidebarNewSessionContext, setSidebarNewSessionContext] = useState<NewSessionContext | null>(null);
  // The bar's last move until the sidebar reports that cwd (a commit later),
  // so the bar of the new composer shows the target's project, and a worktree
  // it just created, from its first frame.
  const newSessionMoveRef = useRef<NewSessionMove | null>(null);
  const handleSidebarNewSessionContext = useCallback((context: NewSessionContext | null) => {
    if (context && context.cwd === newSessionMoveRef.current?.cwd) newSessionMoveRef.current = null;
    setSidebarNewSessionContext(context);
  }, []);
  const newSessionBarFocusRef = useRef<NewSessionContextControl | null>(null);
  const newSessionChoicesRef = useRef<NewSessionChoices | null>(null);
  const [carriedNewSessionChoices, setCarriedNewSessionChoices] = useState<NewSessionChoices | null>(null);
  const handleNewSessionChoicesChange = useCallback((choices: NewSessionChoices) => {
    newSessionChoicesRef.current = choices;
    setCarriedNewSessionChoices(null);
  }, []);
  const [initialCwdStatus, setInitialCwdStatus] = useState<"idle" | "validating" | "ready" | "error">(
    () => initialNavigation.requestedCwd ? "validating" : "idle",
  );
  const [initialCwdError, setInitialCwdError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sessionKey, setSessionKey] = useState(0);
  const sessionScrollPositionsRef = useRef(new Map<string, ChatScrollPosition>());
  const handleSessionScrollPositionChange = useCallback((sessionId: string, position: ChatScrollPosition) => {
    sessionScrollPositionsRef.current.set(sessionId, position);
  }, []);
  const [searchTarget, setSearchTarget] = useState<{ sessionId: string; entryId: string; blockIndex?: number } | null>(null);
  const handleSearchTargetHandled = useCallback((target: { sessionId: string; entryId: string }) => {
    setSearchTarget((current) => current === target ? null : current);
  }, []);
  const [explorerRefreshKey, setExplorerRefreshKey] = useState(0);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const settingsExitRef = useRef<((afterClose: () => void) => void) | null>(null);
  const runAfterSettingsClose = useCallback((navigate: () => void) => {
    if (settingsExitRef.current) settingsExitRef.current(navigate);
    else navigate();
  }, []);
  const [settingsModelsTarget, setSettingsModelsTarget] = useState<ModelsSettingsTarget | null>(null);
  // The plain Settings button opens a phone's Settings on its list of sections; shortcuts open theirs.
  const [settingsOpenAtHome, setSettingsOpenAtHome] = useState(false);
  const [modelsRefreshKey, setModelsRefreshKey] = useState(0);
  const closeSettings = useCallback(() => setSettingsSection(null), []);
  const handleSettingsReload = useCallback(() => setSessionKey((key) => key + 1), []);
  const settingsWasOpenRef = useRef(false);
  useEffect(() => {
    if (settingsWasOpenRef.current && !settingsSection) setModelsRefreshKey((key) => key + 1);
    settingsWasOpenRef.current = settingsSection !== null;
  }, [settingsSection]);
  const [projectTrust, setProjectTrust] = useState<ProjectTrustStatus | null>(null);
  const [projectTrustDialogOpen, setProjectTrustDialogOpen] = useState(false);
  const [projectTrustBusy, setProjectTrustBusy] = useState(false);
  /** Counts missing project folders linked to their new place: their trust status is read again. */
  const [linkedFolderKey, setLinkedFolderKey] = useState(0);
  const [projectTrustError, setProjectTrustError] = useState<ProjectTrustFailure | null>(null);
  const [projectTrustRefreshKey, setProjectTrustRefreshKey] = useState(0);
  const projectTrustRequestRef = useRef<{ cwd: string; revision: number; saving: boolean } | null>(null);
  // Right from the first render, which is the browser's own (the page waits for
  // its language, app/page.tsx), so the width is known: a phone's drawer starts
  // closed. An effect that closed it would come late: what a mount effect sets
  // has React's idle priority here, and the chat can show first (#2343).
  const [sidebarOpen, setSidebarOpen] = useState(() => sidebarOpenAtBreakpoint(isMobile, !initialNavigation.sidebarCollapsed));
  // Settings uses the project column for categories. Opening the project tree
  // here must not change the conversation's preference or the tab's URL.
  const [settingsSidebarOpen, setSettingsSidebarOpen] = useState(false);
  const desktopSettings = !isMobile && settingsSection !== null;
  const sidebarVisible = desktopSettings ? settingsSidebarOpen : sidebarOpen;
  const { phase: sidebarMotionPhase, start: startSidebarMotion, end: endSidebarMotion } = useSidebarMotion();
  const previousSidebar = useRef({ visible: sidebarVisible, desktopSettings });
  useLayoutEffect(() => {
    const previous = previousSidebar.current;
    previousSidebar.current = { visible: sidebarVisible, desktopSettings };
    // Entering Settings replaces the project column in one frame. Only an explicit
    // sidebar toggle should resize the conversation on every animation frame.
    if (previous.desktopSettings !== desktopSettings) {
      if (sidebarMotionPhase) endSidebarMotion();
    } else if (previous.visible !== sidebarVisible) startSidebarMotion(sidebarVisible ? "in" : "out");
  }, [desktopSettings, sidebarVisible, sidebarMotionPhase, startSidebarMotion, endSidebarMotion]);
  const desktopSidebarOpenRef = useRef(!initialNavigation.sidebarCollapsed);
  const sidebarRestoreRef = useRef<HTMLButtonElement>(null);
  const sidebarHomeRef = useRef<HTMLButtonElement>(null);
  // True once a closing sidebar has finished its slide: CSS stops rendering the
  // panel's contents from then on (`sidebar-settled`), which takes the tree, the
  // file explorer and the toolbar out of style, layout and paint. It is state, so
  // it must be cleared before the panel is drawn again — in the same commit, or
  // the reopening frame shows an empty panel.
  const [sidebarSettled, setSidebarSettled] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [activeFileTabId, setActiveFileTabId] = useState<string | null>(null);
  const filePickerActive = activeFileTabId === PANEL_FILES_ID;
  const panelLauncherActive = !activeFileTabId || activeFileTabId === PANEL_LAUNCHER_ID;
  const desktopLauncherActive = isWorkbenchDesktop && panelLauncherActive && rightPanelOpen;
  const fileWorkspaceOpen = rightPanelOpen;
  const inlineSettingsActions = desktopSettings && !fileWorkspaceOpen;
  const [rightPanelExpanded, setRightPanelExpanded] = useState(false);
  const [expandedPane, setExpandedPane] = useState<"conversation" | "file">("file");
  const rightPanelReadingExpanded = fileWorkspaceOpen && rightPanelExpanded && isWorkbenchDesktop;
  const expandedFileVisible = rightPanelReadingExpanded && expandedPane === "file";
  const expandedConversationVisible = rightPanelReadingExpanded && expandedPane === "conversation";
  const canFocusWorkspace = isWorkbenchDesktop && fileWorkspaceOpen;
  const [fileTreeCollapsed, setFileTreeCollapsed] = useState(false);
  // Opening the transient launcher must not change the saved reading layout.
  const [launcherTreeOpen, setLauncherTreeOpen] = useState(false);
  const fileTreeHidden = isWorkbenchDesktop && (panelLauncherActive ? !launcherTreeOpen : fileTreeCollapsed);
  const fileTreeToggleRef = useRef<HTMLButtonElement>(null);
  const restoringPickerRef = useRef(false);
  useEffect(() => {
    // Choosing Files reveals the tree. Reloading an existing Files tab
    // preserves a deliberate collapse, even if it was the only tab.
    if (!filePickerActive) return;
    if (!restoringPickerRef.current) setFileTreeCollapsed(false);
    restoringPickerRef.current = false;
  }, [filePickerActive]);
  const setDirectoryVisible = useCallback((visible: boolean) => {
    if (panelLauncherActive) setLauncherTreeOpen(visible);
    else setFileTreeCollapsed(!visible);
  }, [panelLauncherActive]);
  useEffect(() => {
    if (!fileWorkspaceOpen || !isWorkbenchDesktop) setRightPanelExpanded(false);
  }, [fileWorkspaceOpen, isWorkbenchDesktop]);
  const [mobileToolbarMoreOpen, setMobileToolbarMoreOpen] = useState(false);
  const [mobileMinimapOpen, setMobileMinimapOpen] = useState(false);
  const moreControlsLabel = mobileToolbarMoreOpen ? translate("chat.close") : translate("chat.moreControls");
  const [mobileSidebarReady, setMobileSidebarReady] = useState(false);
  const sidebarWidthRef = useRef(SIDEBAR_DEFAULT_WIDTH);
  const rightPanelWidthRef = useRef(RIGHT_PANEL_FALLBACK_WIDTH);
  const fileTreeWidthRef = useRef(320);
  const getResponsiveRightPanelWidth = useCallback(
    () => typeof window === "undefined"
      ? RIGHT_PANEL_FALLBACK_WIDTH
      : window.innerWidth >= 1200 ? Math.round(window.innerWidth * 0.48) : getDefaultRightPanelWidth(window.innerWidth),
    [],
  );
  const getResponsiveSidebarMaxWidth = useCallback(
    () => typeof window === "undefined"
      ? SIDEBAR_MAX_WIDTH
      : getSidebarMaxWidth({
        viewportWidth: window.innerWidth - (window.innerWidth > 640 ? 62 : 0),
        rightPanelOpen: fileWorkspaceOpen,
        rightPanelWidth: rightPanelWidthRef.current,
      }),
    [fileWorkspaceOpen],
  );
  const getResponsiveRightPanelMaxWidth = useCallback(
    () => typeof window === "undefined"
      ? RIGHT_PANEL_MAX_WIDTH
      : getRightPanelMaxWidth({
        viewportWidth: window.innerWidth - (window.innerWidth > 640 ? 62 : 0),
        sidebarOpen: sidebarVisible,
        sidebarWidth: sidebarWidthRef.current,
      }),
    [sidebarVisible],
  );
  const sidebarResizer = useResizablePanel({
    ariaLabel: translate("layout.resizeSidebar"),
    cssVariable: "--sidebar-width",
    defaultWidth: SIDEBAR_DEFAULT_WIDTH,
    getMaxWidth: getResponsiveSidebarMaxWidth,
    growthDirection: "right",
    maxWidth: SIDEBAR_MAX_WIDTH,
    minWidth: SIDEBAR_MIN_WIDTH,
    collapseAt: 120,
    onCollapse: useCallback(() => {
      if (desktopSettings) return setSettingsSidebarOpen(false);
      desktopSidebarOpenRef.current = false;
      setSidebarOpen(false);
    }, [desktopSettings]),
    storageKey: "pi-sidebar-width",
    widthRef: sidebarWidthRef,
  });
  const rightPanelResizer = useResizablePanel({
    ariaLabel: translate("layout.resizeFilePanel"),
    cssVariable: "--right-panel-width",
    defaultWidth: RIGHT_PANEL_FALLBACK_WIDTH,
    getDefaultWidth: getResponsiveRightPanelWidth,
    getMaxWidth: getResponsiveRightPanelMaxWidth,
    growthDirection: "left",
    maxWidth: RIGHT_PANEL_MAX_WIDTH,
    minWidth: isWorkbenchDesktop ? 520 : RIGHT_PANEL_MIN_WIDTH,
    storageKey: "pi-right-panel-width",
    widthRef: rightPanelWidthRef,
  });
  const fileTreeResizer = useResizablePanel({
    ariaLabel: translate("layout.resizeFileTree"),
    cssVariable: "--workbench-tree-width",
    defaultWidth: 320,
    minWidth: 200,
    maxWidth: 640,
    getMaxWidth: useCallback(() => Math.max(200, Math.min(640, rightPanelWidthRef.current - 280)), []),
    growthDirection: "left",
    persistClamp: false,
    collapseAt: 120,
    onCollapse: useCallback(() => {
      setDirectoryVisible(false);
      fileTreeToggleRef.current?.focus({ preventScroll: true });
    }, [setDirectoryVisible]),
    storageKey: "pi-workbench-file-tree-width",
    widthRef: fileTreeWidthRef,
  });
  const fileTreePanelRef = fileTreeResizer.panelRef;
  const sidebarPeek = useSidebarPeek(!isMobile && !sidebarVisible, sidebarResizer.panelRef, sidebarHomeRef);
  const dismissSidebarPeek = sidebarPeek.dismiss;
  const filePanelRef = rightPanelResizer.panelRef;
  const attachFilePanel = useCallback((node: HTMLDivElement | null) => {
    // The shared shelf and content divider consume the same live width.
    filePanelRef.current = node?.parentElement as HTMLDivElement | null;
    fileTreePanelRef.current = node;
  }, [filePanelRef, fileTreePanelRef]);
  const attachFileExplorerDock = useCallback((node: HTMLDivElement | null) => { setFileExplorerDock(node); }, []);
  const reclampFileTreeWidth = fileTreeResizer.reclampWidth;
  useEffect(() => { reclampFileTreeWidth(); }, [rightPanelResizer.width, reclampFileTreeWidth]);
  const reclampSidebarWidth = sidebarResizer.reclampWidth;
  const reclampRightPanelWidth = rightPanelResizer.reclampWidth;
  // Crossing the breakpoint: on mobile the sidebar is an overlay drawer, closed
  // so the chat is visible; a desktop gets its own choice back. Mobile drawer
  // actions must not change that remembered desktop preference.
  useEffect(() => {
    setSidebarOpen(sidebarOpenAtBreakpoint(isMobile, desktopSidebarOpenRef.current));
  }, [isMobile]);
  // The breakpoint resolves after hydration: until it does, the mobile drawer
  // stays visually parked (`sidebar-mobile-pending`) so it never flashes open.
  useEffect(() => {
    setMobileSidebarReady(true);
  }, []);
  // A closing sidebar keeps drawing until its slide is over (200 ms on a desktop,
  // 250 ms on a phone), then CSS stops rendering its contents — the tree, the file
  // explorer and the toolbar leave style, layout and paint until it is opened
  // again, while their state and scroll positions stay. Cleared in a layout effect
  // so the reopening commit already paints the panel.
  useLayoutEffect(() => {
    if (sidebarVisible) setSidebarSettled(false);
  }, [sidebarVisible]);
  useEffect(() => {
    if (sidebarVisible || desktopSettings) return;
    const timer = setTimeout(() => setSidebarSettled(true), SIDEBAR_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [sidebarVisible, desktopSettings]);
  const sidebarHidden = !sidebarVisible && !sidebarPeek.open;
  const sidebarAtRest = desktopSettings ? !sidebarMotionPhase : sidebarSettled;
  // The address carries this tab's choice (`?sidebar=collapsed`), which is what a
  // reload reads (`getInitialNavigation()`): one tab's toggle never reaches
  // another's, and nothing has to be restored after the first paint. Keyed on the
  // query too — a session pick rebuilds it and would otherwise drop the parameter —
  // and the desktop only: a phone's drawer closes on every pick, and that is not a
  // choice to write into its address.
  useEffect(() => {
    if (isMobile) return;
    const query = sidebarSearchQuery(searchParams.toString(), sidebarOpen);
    if (query === null) return;
    const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [isMobile, router, searchParams, sidebarOpen]);
  useEffect(() => {
    if (!fileWorkspaceOpen) return;
    reclampSidebarWidth();
    reclampRightPanelWidth();
  }, [reclampRightPanelWidth, reclampSidebarWidth, fileWorkspaceOpen, fileTreeResizer.width]);
  const chatInputRef = useRef<ChatInputHandle | null>(null);
  // `/side <prompt>`: the text that seeds the side chat's composer, until its panel consumes it.
  const [sideChatPrompts, setSideChatPrompts] = useState<Record<string, string>>({});
  const topBarRef = useRef<HTMLDivElement>(null);
  const mobileToolbarRef = useRef<HTMLDivElement>(null);
  // The main chat's side of the toolbar (lib/chat-toolbar-feed.ts): branches, system prompt and
  // tools, session stats and context usage, and the chat's actions. Read only while it belongs
  // to the chat now shown: a session switch (a new sessionKey) shows an empty toolbar in the same
  // render, before the old chat's unmount withdraws its feed and the new one hands in its own.
  const [toolbarFeedEntry, setToolbarFeedEntry] = useState<{ sessionKey: number; feed: ChatToolbarFeed } | null>(null);
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;
  const handleToolbarFeed = useCallback((feed: ChatToolbarFeed | null) => {
    setToolbarFeedEntry(feed ? { sessionKey: sessionKeyRef.current, feed } : null);
  }, []);
  const toolbarFeed = toolbarFeedEntry?.sessionKey === sessionKey ? toolbarFeedEntry.feed : null;
  const toolbarFeedRef = useRef(toolbarFeed);
  toolbarFeedRef.current = toolbarFeed;
  // Only what changes per session or run, never per message: the figures that do (the branch
  // tree, stats, context use) render in ToolbarStateView, so a message re-renders those alone.
  const {
    hasBranchTree, hasBranches: sessionHasBranches, hasUserMessages, hasTurns,
    systemPrompt, systemTools, systemInfoLoading,
  } = useChatToolbarSlice(toolbarFeed, selectChatToolbarShell, sameChatToolbarShell);

  const handleBranchLeafChange = useCallback((leafId: string | null) => {
    if (toolbarFeedRef.current?.getState().branchSwitchLocked) return;
    toolbarFeedRef.current?.changeLeaf(leafId);
    setActiveTopPanel(null);
  }, []);

  const systemBtnRef = useRef<HTMLButtonElement>(null);

  // The debug panel's reader of the chat's own state, read only by the open panel (DebugPanel),
  // never on AppShell's renders.
  const debugSnapshotReaderRef = useMemo<RefObject<(() => DebugClientSession) | null>>(() => ({
    get current() { return toolbarFeedRef.current?.debugSnapshotReader ?? null; },
  }), []);
  // The panel reports the page's visibility history from the first mount on, opened or not.
  useEffect(() => {
    startPageVisibilityTracking();
  }, []);

  const [autoNameStatus, setAutoNameStatus] = useState<AutoNameStatus>({ kind: "idle" });
  const autoNameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSessionIdRef = useRef<string | null>(selectedSession?.id ?? null);
  activeSessionIdRef.current = selectedSession?.id ?? null;
  const [copiedSessionField, setCopiedSessionField] = useState<SessionCopyField | null>(null);
  const sessionCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCopySessionField = useCallback((field: SessionCopyField, value: string) => {
    setCopiedSessionField(null);
    void copyText(value).then(() => {
      if (sessionCopyTimerRef.current) clearTimeout(sessionCopyTimerRef.current);
      setCopiedSessionField(field);
      sessionCopyTimerRef.current = setTimeout(() => setCopiedSessionField(null), 1400);
    }, () => {});
  }, []);

  useEffect(() => {
    return () => {
      if (sessionCopyTimerRef.current) clearTimeout(sessionCopyTimerRef.current);
      if (autoNameTimerRef.current) clearTimeout(autoNameTimerRef.current);
    };
  }, []);

  // One embedded workspace view; the conversation stays mounted behind it.
  const [activeTopPanel, setActiveTopPanel] = useState<WorkspacePanel | null>(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const sessionStatsButtonRef = useRef<HTMLButtonElement>(null);
  const workspacePanelRef = useRef<HTMLElement>(null);
  const workspaceContentRef = useRef<HTMLDivElement>(null);
  const filePreviewRef = useRef<HTMLDivElement>(null);
  useSurfaceTransition(workspaceContentRef, settingsSection ? "settings" : activeTopPanel ?? (homeOpen ? "home" : "chat"));
  useSurfaceTransition(filePreviewRef, activeFileTabId || null);

  useLayoutEffect(() => {
    if (activeTopPanel && !settingsSection) workspacePanelRef.current?.focus({ preventScroll: true });
  }, [activeTopPanel, settingsSection]);

  useEffect(() => {
    if (!activeTopPanel || settingsSection) return;
    const close = () => setActiveTopPanel((panel) => panel === activeTopPanel ? null : panel);
    const handleKeyDown = createTopPanelEscapeListener(document, () => workspacePanelRef.current, (restoreFocus) => {
      close();
      if (!restoreFocus) return;
      requestAnimationFrame(() => focusIfLost(
        document,
        topBarRef.current?.querySelector<HTMLElement>(`[data-top-panel-button="${activeTopPanel}"]`) ??
          document.querySelector<HTMLElement>(`[data-workspace-view="${activeTopPanel}"]`),
      ));
    });
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [activeTopPanel, settingsSection]);

  useEffect(() => {
    if (!settingsSection || isMobile) setSettingsSidebarOpen(false);
    if (!settingsSection) return;
    setActiveTopPanel(null);
    setMobileToolbarMoreOpen(false);
    if (isMobile) setSidebarOpen(false);
  }, [settingsSection, isMobile]);

  // The full-screen minimap and the other phone panels never stack.
  useEffect(() => {
    if (sidebarOpen || rightPanelOpen || activeTopPanel || mobileToolbarMoreOpen) {
      setMobileMinimapOpen(false);
    }
  }, [sidebarOpen, rightPanelOpen, activeTopPanel, mobileToolbarMoreOpen]);

  const toggleTopPanel = useCallback((
    panel: WorkspacePanel,
    keepMobileToolbarOpen = false,
  ) => {
    setExpandedPane("conversation");
    if (isMobile) setSidebarOpen(false);
    setSettingsSection(null);
    setActiveTopPanel((cur) => cur === panel ? null : panel);
    if (!keepMobileToolbarOpen) setMobileToolbarMoreOpen(false);
  }, [isMobile]);

  const handleSystemInfoToggle = useCallback((
    panel: "system" | "tools",
  ) => {
    const opening = activeTopPanel !== panel;
    toggleTopPanel(panel);
    if (!opening) return;
    toolbarFeedRef.current?.loadSystemInfo();
  }, [activeTopPanel, toggleTopPanel]);

  const openSessionStatsPanel = useCallback(() => {
    setExpandedPane("conversation");
    if (isMobile) setSidebarOpen(false);
    setMobileToolbarMoreOpen(false);
    setActiveTopPanel("session");
  }, [isMobile]);

  // The composer opens Settings too: a bare /mcp opens Settings › MCP (useAgentSession), and the
  // empty new-session page a provider's pane in Settings › Models.
  const openSettingsSection = useCallback((section: SettingsSection, modelsTarget?: ModelsSettingsTarget) => {
    prepareSettings();
    startTransition(() => {
      if (isMobile) setMobileMinimapOpen(false);
      setExpandedPane("conversation");
      dismissSidebarPeek();
      setSettingsOpenAtHome(false);
      setSettingsModelsTarget(section === "models" ? modelsTarget ?? null : null);
      setSettingsSection(section);
    });
  }, [dismissSidebarPeek, isMobile]);

  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent));
  }, []);

  const handleSidebarToggle = useCallback(() => {
    dismissSidebarPeek();
    if (isMobile) {
      setMobileToolbarMoreOpen(false);
    }
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const focusInSidebar = Boolean(
      active && typeof (active as Element).closest === "function"
        && ((active as Element).closest("#session-sidebar") || (active as Element).closest('[data-resize-handle="sidebar"]')),
    );
    const focusOnRestore = Boolean(active && active === sidebarRestoreRef.current);
    const toggle = desktopSettings ? setSettingsSidebarOpen : setSidebarOpen;
    toggle((open) => {
      const next = toggleSidebarOpen({ open, desktopOpen: desktopSidebarOpenRef.current }, isMobile);
      if (!desktopSettings) desktopSidebarOpenRef.current = next.desktopOpen;
      if (!isMobile && !next.open && focusInSidebar) requestAnimationFrame(() => (sidebarRestoreRef.current ?? document.querySelector<HTMLElement>(".workspace-sidebar-toggle"))?.focus({ preventScroll: true }));
      if (!isMobile && next.open && focusOnRestore) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-resize-handle="sidebar"]')?.focus({ preventScroll: true }));
      return next.open;
    });
  }, [desktopSettings, dismissSidebarPeek, isMobile]);

  const handleMobileToolbarMoreToggle = useCallback(() => {
    setSidebarOpen(false);
    setActiveTopPanel(null);
    setMobileToolbarMoreOpen((open) => !open);
  }, []);

  const handleRightPanelClose = useCallback(() => {
    setRightPanelOpen(false);
    topBarRef.current?.querySelector<HTMLButtonElement>(".workspace-files-toggle:not([aria-hidden='true'])")
      ?.focus({ preventScroll: true });
  }, []);
  // On a phone the drawer and the right panel cover the page. Settings, over
  // them, has its own Back.
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  useBackToClose(isMobile && sidebarOpen && !settingsSection, closeSidebar);
  useBackToClose(isMobile && rightPanelOpen && !settingsSection, handleRightPanelClose);

  const handleRightPanelExpandToggle = useCallback(() => {
    setActiveTopPanel(null);
    setExpandedPane("file");
    setRightPanelExpanded((expanded) => !expanded);
  }, []);

  const closeMobileMinimap = useCallback(() => {
    setMobileMinimapOpen(false);
  }, []);

  const handleMinimapToggle = useCallback(() => {
    setMobileMinimapOpen((open) => !open);
    setMobileToolbarMoreOpen(false);
    setActiveTopPanel(null);
    if (isMobile) setSidebarOpen(false);
  }, [isMobile]);

  useEffect(() => {
    if (!mobileToolbarMoreOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (isPressOutside(event, mobileToolbarRef.current)) setMobileToolbarMoreOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMobileToolbarMoreOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [mobileToolbarMoreOpen]);

  useEffect(() => {
    setMobileToolbarMoreOpen(false);
    setMobileMinimapOpen(false);
  }, [isMobile, isNarrowMobile, selectedSession?.id, newSessionDraftId]);

  // Keep up to MAX_KEPT_FILE_TABS file viewers mounted (hidden when inactive)
  // for instant switching; an evicted tab remounts from its viewerState.
  // Audio and video unmount when left, as before: a hidden player would keep
  // playing with no control in sight.
  const [fileTabs, setFileTabs] = useState<Tab[]>([]);
  const [pendingFileLayout, setPendingFileLayout] = useState<string | null>(null);
  const [keptFileTabIds, setKeptFileTabIds] = useState<string[]>([]);
  const effectiveKeptFileTabIds = useMemo(
    () => updateKeptFileTabIds(
      keptFileTabIds,
      fileTabs.filter((tab) => tab.id === activeFileTabId
        || !tab.filePath
        || (!isAudioPath(tab.filePath) && !isVideoPath(tab.filePath))),
      // A closed panel can have a restored selection. Defer the first
      // viewer mount until it opens, keeping already mounted viewers warm.
      fileWorkspaceOpen ? activeFileTabId : null,
    ),
    [activeFileTabId, fileTabs, fileWorkspaceOpen, keptFileTabIds],
  );
  useEffect(() => {
    if (effectiveKeptFileTabIds !== keptFileTabIds) {
      setKeptFileTabIds(effectiveKeptFileTabIds);
    }
  }, [effectiveKeptFileTabIds, keptFileTabIds]);
  const mountedFileTabs = useMemo(() => {
    const keptSet = new Set(effectiveKeptFileTabIds);
    // Render in stable `fileTabs` order so toggling tabs never reorders DOM
    // nodes (which would reload embedded HTML/PDF iframes).
    return fileTabs.filter((tab) => Boolean(tab.filePath) && keptSet.has(tab.id));
  }, [effectiveKeptFileTabIds, fileTabs]);
  const fileWorkspaceStatesRef = useRef(new Map<string, ParkedFileWorkspace>());
  // Bumped on every workspace switch. The active viewer reports its state as
  // it unmounts, tagged with the generation it rendered in, so the report of a
  // tab just parked goes to its workspace, not to a same-path tab restored.
  const [fileWorkspaceGeneration, setFileWorkspaceGeneration] = useState(0);
  const fileWorkspaceGenerationRef = useRef(0);
  const [terminalTabs, setTerminalTabs] = useState<TerminalTab[]>([]);
  const [terminalsRestored, setTerminalsRestored] = useState(false);
  // Subagent tabs remain open within a project; side tabs follow their main session.
  const [agentTabs, setAgentTabs] = useState<{ sessionId: string; label: string; side?: boolean }[]>([]);
  const sideTabOwnerRef = useRef<string | null>(null);
  const sideTabsReadyRef = useRef(false);
  const sideTabsSavedOnWorkspaceSwitchRef = useRef(false);
  const [activeCwd, setActiveCwd] = useState<string | null>(null);
  const activeProjectKeyRef = useRef<string | null>(null);
  const [panelTabOrder, setPanelTabOrder] = useState<string[]>([]);
  // The main chat's long-lived extension UIs, one tab each while they are open (LongLivedUiTab).
  const [longLivedUiFeed, setLongLivedUiFeed] = useState<LongLivedUiFeed | null>(null);
  const longLivedTabs = useSyncExternalStore(
    longLivedUiFeed?.subscribe ?? subscribeNowhere,
    longLivedUiFeed?.getTabs ?? noLongLivedUiTabs,
    noLongLivedUiTabs,
  );
  const panelTabs: Tab[] = orderPanelTabs([
    ...fileTabs.map(tab => tab.kind === "files" ? { ...tab, label: translate("workbench.openFile") }
      : tab.kind === "changes" ? { ...tab, label: translate("panel.changes") }
      : tab.kind === "subagents" ? { ...tab, label: translate("agentSummary.title") } : tab),
    ...terminalTabs.map((tab) => ({
      id: tab.id,
      label: terminalTabLabel(tab, getFileName(tab.cwd) || tab.cwd),
      filePath: tab.cwd,
      kind: "terminal" as const,
      closing: Boolean(tab.closing),
    })),
    ...agentTabs.map((tab) => {
      const session = tab.side ? sessionCatalog.find((item) => item.id === tab.sessionId) : undefined;
      const label = session ? sideChatTitle(session, translate("agentSwitcher.sideChat"), activeSessionFamily?.subagents ?? []) : tab.label;
      return {
        id: `agent:${tab.sessionId}`,
        label,
        filePath: label,
        kind: (tab.side ? "side" : "agent") as "agent" | "side",
      };
    }),
    ...longLivedTabs.map((tab) => ({
      id: tab.id,
      label: tab.label || translate("chat.extensionPanel"),
      filePath: tab.label || translate("chat.extensionPanel"),
      kind: "extension" as const,
    })),
  ], panelTabOrder);
  // A closed tab leaves the saved order, so reopening it appends it like any new tab.
  // A restored side tab can remain open on desktop while a workspace page is
  // shown. On phones that dock covers the page, so hand the viewport to it.
  useEffect(() => {
    if (isMobile && activeTopPanel) setRightPanelOpen(false);
  }, [isMobile, activeTopPanel]);
  // A key that changes only with the ids, in JSON: a file tab's id holds its path, and a
  // path may hold any character a separator could be.
  const panelTabIdsKey = JSON.stringify(panelTabs.map((tab) => tab.id));
  // The strip's tabs in the order it shows them: a closed shown tab gives way to the last one left.
  const panelStripIds = useMemo(() => JSON.parse(panelTabIdsKey) as string[], [panelTabIdsKey]);
  useEffect(() => {
    const open = new Set(panelStripIds);
    setPanelTabOrder((order) => order.every((id) => open.has(id)) ? order : order.filter((id) => open.has(id)));
  }, [panelStripIds]);

  // Before the first paint: a plain effect's update has React's idle priority
  // on load, and the panel came after the chat. Not the states' own start: the
  // sidebar's width is restored first, with the panel closed, or it would be cut
  // to what a panel of the default width leaves, and saved so.
  useLayoutEffect(() => {
    try {
      const saved = restoreTerminalTabs(window.sessionStorage.getItem(TERMINAL_TABS_KEY));
      setPendingFileLayout(window.sessionStorage.getItem(FILE_PANEL_LAYOUT_KEY));
      setTerminalTabs(saved.tabs);
      if (saved.activeId) {
        setActiveFileTabId(saved.activeId);
        setRightPanelOpen(saved.open);
      }
    } catch { /* storage is optional */ }
    setTerminalsRestored(true);
  }, []);

  useEffect(() => {
    if (!terminalsRestored) return;
    try {
      window.sessionStorage.setItem(TERMINAL_TABS_KEY, JSON.stringify({
        tabs: terminalTabs.map(({ id, cwd, n }) => ({ id, cwd, n })),
        activeId: activeFileTabId,
        open: rightPanelOpen,
      }));
    } catch { /* storage is optional */ }
  }, [terminalTabs, activeFileTabId, rightPanelOpen, terminalsRestored]);

  const rememberSideTabs = useCallback((key: string) => {
    try {
      const tabs = agentTabs.filter((tab) => tab.side);
      // A session without side tabs keeps no entry: one per visited session otherwise.
      if (!tabs.length) {
        window.sessionStorage.removeItem(sideTabsKey(key));
        return;
      }
      window.sessionStorage.setItem(sideTabsKey(key), JSON.stringify({
        tabs,
        activeId: tabs.some((tab) => `agent:${tab.sessionId}` === activeFileTabId) ? activeFileTabId : null,
        open: rightPanelOpen,
      }));
    } catch { /* storage is optional */ }
  }, [agentTabs, activeFileTabId, rightPanelOpen]);

  const handleFileViewerStateChange = useCallback((
    generation: number,
    tabId: string,
    viewerRevision: number,
    viewerState: FileViewerState,
  ) => {
    if (generation !== fileWorkspaceGenerationRef.current) {
      saveParkedFileViewerState(fileWorkspaceStatesRef.current, generation, tabId, viewerRevision, viewerState);
      return;
    }
    setFileTabs((prev) => saveFileViewerState(prev, tabId, viewerRevision, viewerState));
  }, []);

  const changeFileWorkspace = useCallback((currentKey: string | null, nextKey: string) => {
    if (currentKey === nextKey) return;
    const activeFileId = isFileWorkspaceTab(activeFileTabId) ? activeFileTabId : null;
    const next = switchFileWorkspace(fileWorkspaceStatesRef.current, currentKey, nextKey, {
      tabs: fileTabs,
      activeTabId: activeFileId,
      open: rightPanelOpen && Boolean(activeFileId),
    }, fileWorkspaceGenerationRef.current);
    fileWorkspaceGenerationRef.current += 1;
    setFileWorkspaceGeneration(fileWorkspaceGenerationRef.current);
    setFileTabs(next.tabs);
    setKeptFileTabIds(next.activeTabId ? [next.activeTabId] : []);
    // Subagent tabs are project-scoped; side tabs are saved under their main session.
    setAgentTabs((tabs) => tabs.filter((tab) => tab.side));
    if (sideTabsReadyRef.current && sideTabOwnerRef.current) {
      rememberSideTabs(sideTabOwnerRef.current);
      sideTabsSavedOnWorkspaceSwitchRef.current = true;
    }
    // Terminal tabs span workspaces and keep control of the panel while active.
    if (!activeFileTabId || activeFileId || activeFileTabId === PANEL_LAUNCHER_ID || activeFileTabId.startsWith("agent:")) {
      setActiveFileTabId(next.activeTabId);
      // The page's first project parks nothing: a panel opened before it was known stays open.
      if (currentKey) setRightPanelOpen(next.open);
    }
  }, [activeFileTabId, fileTabs, rememberSideTabs, rightPanelOpen]);

  // Same path format as the chat input's @ autocomplete.
  const handleAtMention = useCallback((relativePath: string, isDir: boolean) => {
    chatInputRef.current?.insertText(buildAtMentionText(relativePath, isDir));
    if (isMobile) { setRightPanelOpen(false); setSidebarOpen(false); }
  }, [isMobile]);

  // The row menu's "Insert into chat": the session becomes a chip in the open
  // composer and its token is written when that message is sent (#1716).
  const handleInsertSessionReference = useCallback((session: SessionInfo) => {
    chatInputRef.current?.addSessionReference({
      id: session.id,
      title: session.name || session.firstMessage || session.id,
      cwd: session.cwd,
      modified: session.modified,
    });
    if (isMobile) setSidebarOpen(false);
  }, [isMobile]);

  // A quoted session's title in the transcript opens it here, as its sidebar
  // row does: the sidebar holds the list and the pick rules (side chats).
  const openSessionInPage = useCallback(
    (sessionId: string) => sidebarControlRef.current?.openSession(sessionId) ?? false,
    [],
  );

  // What the server pushes also comes straight to this page: for every session, not only the one
  // it shows, and where the browser has no push or cannot reach its vendor's service.
  useFrontSession(selectedSession?.id ?? null);
  usePushStream(locale, notificationPreferences, useCallback(async (notice) => {
    if (!notificationAllowed(getNotificationPreferences(), notice.kind) || !shouldShowBrowserNotification()) return;
    const sessionId = new URL(notice.url, window.location.origin).searchParams.get("session");
    if (sessionId && await isSessionInFront(sessionId)) return;
    void showBrowserNotification({
      title: notice.title,
      body: notice.body,
      sessionUrl: notice.url,
      tag: notice.tag,
      once: notice.renotify === false,
      onClick: () => {
        window.focus();
        if (!sessionId || !openSessionInPage(sessionId)) window.location.assign(notice.url);
      },
    });
  }, [openSessionInPage]));

  const handleAtMentions = useCallback((entries: Array<{ path: string; isDir: boolean }>) => {
    const mentions = buildAtMentionsText(entries);
    if (mentions) chatInputRef.current?.insertText(mentions);
    if (isMobile) { setRightPanelOpen(false); setSidebarOpen(false); }
  }, [isMobile]);

  const handleFileLineMention = useCallback((relativePath: string, startLine: number, endLine: number) => {
    chatInputRef.current?.insertText(buildFileLineMentionText(relativePath, startLine, endLine));
    if (isMobile) { setRightPanelOpen(false); setSidebarOpen(false); }
  }, [isMobile]);

  const initialSessionId = initialNavigation.sessionId;
  const initialLinkedSessionId = linkedSessionId(initialNavigation);
  // True once the initial ?session= URL param has been resolved (or confirmed absent)
  const [initialSessionRestored, setInitialSessionRestored] = useState<boolean>(() => !initialSessionId);
  const sideTabOwner = activeSessionFamily?.root.id ?? null;
  useEffect(() => {
    if (!catalogLoaded || !initialSessionRestored || pendingFileLayout) return;
    const previous = sideTabOwnerRef.current;
    if (!sideTabsReadyRef.current || previous !== sideTabOwner) {
      if (sideTabsReadyRef.current && previous && !sideTabsSavedOnWorkspaceSwitchRef.current) rememberSideTabs(previous);
      sideTabsSavedOnWorkspaceSwitchRef.current = false;
      sideTabsReadyRef.current = true;
      sideTabOwnerRef.current = sideTabOwner;
      let restored = { tabs: [] as { sessionId: string; label: string; side: true }[], activeId: null as string | null, open: false };
      if (sideTabOwner) {
        try { restored = restoreSideTabs(window.sessionStorage.getItem(sideTabsKey(sideTabOwner)), sideTabOwner, sessionCatalog); }
        catch { /* storage is optional */ }
      }
      setAgentTabs((tabs) => [...tabs.filter((tab) => !tab.side), ...restored.tabs]);
      const nextId = restored.activeId === `agent:${selectedSession?.id}` ? null : restored.activeId;
      if (nextId || activeFileTabId?.startsWith("agent:") || !activeFileTabId) {
        // With no session before (the page's load, a new chat) an empty panel lost no tab.
        const staysOpen = !previous && !activeFileTabId && rightPanelOpen;
        setActiveFileTabId(nextId ?? fileTabs.at(-1)?.id ?? terminalTabs.at(-1)?.id ?? null);
        setRightPanelOpen(staysOpen || (nextId ? restored.open : Boolean(fileTabs.length || terminalTabs.length) && rightPanelOpen));
      }
      return;
    }
    if (sideTabOwner) rememberSideTabs(sideTabOwner);
    sideTabsSavedOnWorkspaceSwitchRef.current = false;
  }, [activeFileTabId, catalogLoaded, fileTabs, initialSessionRestored, pendingFileLayout, rememberSideTabs, rightPanelOpen, selectedSession?.id, sessionCatalog, sideTabOwner, terminalTabs]);
  // sessionStorage is empty during SSR. Applying the tab's remembered session
  // in the useState initializer made the first client tree differ from the
  // server HTML (sidebar "select project" vs ""). Restore after mount instead.
  useLayoutEffect(() => {
    const next = withTabOpen(initialNavigation, getTabOpen());
    if (next === initialNavigation) return;
    setInitialNavigation(next);
    if (next.sessionId) setInitialSessionRestored(false);
  }, [initialNavigation]);
  // Suppresses sessionKey bump in handleCwdChange during the initial URL restore
  const suppressCwdBumpRef = useRef(false);
  // Set when the session the URL linked to is gone: the project the sidebar
  // adopts next keeps a fresh composer instead of restoring its last session.
  const skipWorkspaceRestoreRef = useRef(false);
  // Guards the async workspace restore so a slow response from an earlier
  // switch cannot resurrect a session into a project the user already left.
  const workspaceRestoreTokenRef = useRef(0);

  const invalidateWorkspaceRestore = useCallback(() => {
    workspaceRestoreTokenRef.current += 1;
  }, []);

  // Persist every active-session transition, including new and forked sessions
  // that bypass the sidebar selection handler. Transient sessions do not yet
  // carry projectKey, so use the active project identity until hydration.
  // The workspace memory is shared by every tab; the tab memory keeps this
  // tab's own session so a reload does not follow another tab's last pick.
  // New session is a selection too: remember the composer cwd so reload stays
  // on that UI instead of resurrecting the previous chat.
  useEffect(() => {
    if (selectedSession) {
      const projectKey = selectedSession.projectKey
        ?? activeProjectKeyRef.current
        ?? workspaceKeyOf(selectedSession);
      setLastOpenSession(projectKey, selectedSession.id);
      setTabOpenSession(selectedSession.id);
      return;
    }
    if (newSessionCwd) {
      setTabOpenNewSession(newSessionCwd);
    } else if (!homeOpen && initialSessionRestored && activeCwd) {
      setTabOpenNewSession(activeCwd);
    }
  }, [activeCwd, homeOpen, initialSessionRestored, newSessionCwd, selectedSession]);

  useEffect(() => {
    const requestedCwd = initialNavigation.requestedCwd;
    if (!requestedCwd) return;

    const controller = new AbortController();
    const restoreToken = workspaceRestoreTokenRef.current;
    setInitialCwdStatus("validating");
    setInitialCwdError(null);

    // Only a definite "does not exist" forgets the folder: a server that is
    // restarting or a folder it could not read keeps it for the next reload.
    let missing = false;
    void fetch("/api/cwd/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: requestedCwd }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { cwd?: string; error?: string };
        if (!response.ok || !data.cwd) {
          missing = missingCwdFromBody(data) !== null;
          throw new Error(data.error ?? `HTTP ${response.status}`);
        }
        if (controller.signal.aborted || restoreToken !== workspaceRestoreTokenRef.current) return;

        // The sidebar will notify us when it adopts this cwd. Avoid remounting
        // the just-created empty chat during that initial synchronization.
        suppressCwdBumpRef.current = true;
        const draftId = `initial:${requestedCwd}`;
        const draftKey = newSessionDraftKeyFor(draftId, data.cwd);
        // The draft this cwd's fresh composer had before a reload comes back.
        rekeyDraft(parkedNewSessionDraftKey(data.cwd), draftKey);
        setNewSessionDraftId(draftId);
        activeNewSessionDraftKeyRef.current = draftKey;
        setNewSessionCwd(data.cwd);
        setHomeOpen(false);
        setInitialCwdStatus("ready");
        if (!new URLSearchParams(window.location.search).get("cwd")) {
          router.replace(`?cwd=${encodeURIComponent(data.cwd)}`, { scroll: false });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || restoreToken !== workspaceRestoreTokenRef.current) return;
        if (missing) forgetRequestedCwd(requestedCwd, router);
        setInitialCwdError(errorMessage(error));
        setInitialCwdStatus("error");
      });

    return () => controller.abort();
  }, [initialNavigation, router]);

  // Restore the workspace's last open session after switching to it. Called
  // from handleCwdChange once the outgoing context has been reset. The session
  // is looked up against the live list so a deleted or drifted session falls
  // back to the default welcome page instead of erroring.
  const restoreWorkspaceContext = useCallback((projectKey: string, cwd: string) => {
    const token = ++workspaceRestoreTokenRef.current;
    const lastOpenSessionId = getLastOpenSession(projectKey);
    if (!lastOpenSessionId) return;
    const adopt = (d: { sessions: SessionInfo[] } | null) => {
      if (token !== workspaceRestoreTokenRef.current) return; // stale switch
      const s = d?.sessions.find((x) => x.id === lastOpenSessionId);
      if (!s) {
        // The list loaded but the remembered session is gone — forget it.
        // When the list itself failed (d === null) keep the memory so a
        // later switch retries the restore.
        if (d) clearLastOpen(projectKey);
        return;
      }
      if (workspaceKeyOf(s) !== projectKey) {
        // Defensive: the remembered session drifted out of this workspace.
        clearLastOpen(projectKey);
        return;
      }
      // Keep the temporary composer's draft in its cwd, even when the
      // remembered session belongs to another worktree of this project.
      const activeDraftKey = activeNewSessionDraftKeyRef.current;
      if (activeDraftKey) {
        rekeyDraft(activeDraftKey, parkedNewSessionDraftKey(cwd));
      }
      activeNewSessionDraftKeyRef.current = null;
      // Selecting the session must remount the chat with the session
      // present: useAgentSession loads content in a mount-only effect, so
      // the null-session welcome mount from the switch would never load
      // the restored session's messages.
      setSelectedSession(s);
      setSessionKey((k) => k + 1);
      if (new URLSearchParams(window.location.search).get("session") !== s.id) {
        router.replace(`?session=${encodeURIComponent(s.id)}`, { scroll: false });
      }
    };
    // Fast path: the sidebar already delivered the catalogue — restore
    // without waiting on a fresh /api/sessions round trip.
    if (sessionCatalogRef.current.length > 0) {
      adopt({ sessions: sessionCatalogRef.current });
      return;
    }
    void fetch("/api/sessions")
      .then((r) => (r.ok ? (r.json() as Promise<{ sessions: SessionInfo[] }>) : null))
      .then(adopt)
      .catch(() => {
        // Network hiccup: keep the remembered session for a later retry.
      });
  }, [router]);

  const handleCwdChange = useCallback((
    cwd: string | null,
    projectRoot?: string | null,
    projectKey?: string | null,
  ) => {
    invalidateWorkspaceRestore();
    // A selected copy can reach its cwd before the sidebar's catalogue does.
    // Its first report may still use the path as its temporary project key.
    const currentFreshCwd = newSessionCwd ?? selectedSession?.cwd ?? activeCwd;
    setActiveCwd(cwd);
    // Skip if cwd is null (initial mount).
    if (!cwd) return;
    const skipWorkspaceRestore = skipWorkspaceRestoreRef.current;
    skipWorkspaceRestoreRef.current = false;
    const newProject = projectKey ?? projectRoot ?? cwd;
    const currentProject = activeProjectKeyRef.current
      ?? (selectedSession ? workspaceKeyOf(selectedSession) : null);
    activeProjectKeyRef.current = newProject;

    // Keep the project identity in sync during the initial URL restore without
    // remounting the just-created or restored chat.
    if (suppressCwdBumpRef.current) {
      suppressCwdBumpRef.current = false;
      return;
    }
    // The server may hydrate a normalized key after a custom cwd is already
    // active. Updating identity for the exact same cwd is not a user switch.
    if (currentFreshCwd === cwd && currentProject !== newProject) return;
    // Existing sessions stay open when the worktree selector moves within the
    // same project. A fresh composer must remount when its effective cwd moves,
    // otherwise its already-created runtime would keep sending to the old cwd.
    if (
      currentProject === newProject
      && (selectedSession !== null || currentFreshCwd === cwd)
    ) {
      return;
    }
    // Close any session that belongs to a different project — it no longer
    // matches the selected project directory.
    const previousDraftKey = activeNewSessionDraftKeyRef.current;
    if (previousDraftKey && currentFreshCwd) {
      rekeyDraft(previousDraftKey, parkedNewSessionDraftKey(currentFreshCwd));
    }
    const draftId = typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const draftKey = newSessionDraftKeyFor(draftId, cwd);
    rekeyDraft(parkedNewSessionDraftKey(cwd), draftKey);
    setNewSessionDraftId(draftId);
    activeNewSessionDraftKeyRef.current = draftKey;
    setSelectedSession(null);
    setNewSessionCwd((prev) => {
      if (prev && prev !== cwd) return null;
      return prev;
    });
    setSessionKey((k) => k + 1);
    // The debug panel stays open across the switch: it follows whichever session is shown.
    setActiveTopPanel((panel) => panel === "debug" ? panel : null);
    // Keep the URL pinned to this folder for empty projects before workspace
    // restore runs, so a synchronous restore can supersede it with ?session=.
    if (!homeOpen) {
      const currentParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      if (!currentParams || currentParams.get("cwd") !== cwd || currentParams.has("session") || currentParams.has("home")) {
        router.replace(`?cwd=${encodeURIComponent(cwd)}`, { scroll: false });
      }
    }
    if (currentProject !== newProject) {
      // Keep #281's project isolation, but park each workspace's file tabs
      // instead of discarding them so they return when the user switches back.
      changeFileWorkspace(currentProject, newProject);
      // Restore the workspace we switched to: its last open session, or keep
      // the default welcome page when none is remembered.
      if (!homeOpen && !skipWorkspaceRestore) restoreWorkspaceContext(newProject, cwd);
    }
  }, [activeCwd, changeFileWorkspace, homeOpen, invalidateWorkspaceRestore, newSessionCwd, router, selectedSession, restoreWorkspaceContext]);

  const handleSelectSession = useCallback((session: SessionInfo, isRestore = false, entryId?: string, blockIndex?: number, options?: SelectSessionOptions) => {
    if (!isRestore) setExpandedPane("conversation");
    if (!isRestore) dismissSidebarPeek();
    setHomeOpen(false);
    setActiveTopPanel((panel) => panel === "debug" ? panel : null);
    setSettingsSection(null);
    // A sidebar pick still waiting for its view yields to this one.
    noteSessionNavigation();
    setSearchTarget(entryId ? { sessionId: session.id, entryId, blockIndex } : null);
    invalidateWorkspaceRestore();
    const activeDraftKey = activeNewSessionDraftKeyRef.current;
    const activeDraftCwd = newSessionCwd ?? (selectedSession === null ? activeCwd : null);
    if (activeDraftKey && activeDraftCwd) {
      rekeyDraft(activeDraftKey, parkedNewSessionDraftKey(activeDraftCwd));
    }
    activeNewSessionDraftKeyRef.current = null;
    // Adopt an explicitly selected session before the sidebar reports its cwd.
    const projectKey = workspaceKeyOf(session);
    if (activeProjectKeyRef.current !== projectKey) {
      changeFileWorkspace(activeProjectKeyRef.current, projectKey);
      setActiveTopPanel((panel) => panel === "debug" ? panel : null);
    }
    activeProjectKeyRef.current = projectKey;
    // Re-clicking the already-open session must not remount the chat and
    // re-run the full load/positioning cycle. Only skip when the effective
    // cwd context already matches — otherwise a pending cwd move still needs
    // the full re-select flow.
    if (!isRestore && !homeOpen && selectedSession) {
      const sameProject =
        workspaceKeyOf(selectedSession) === workspaceKeyOf(session);
      if (selectedSession.id === session.id && sameProject) {
        if (isMobile) setSidebarOpen(false);
        return;
      }
    }
    setNewSessionCwd(null);
    setSelectedSession(session);
    setSessionKey((k) => k + 1);
    setInitialSessionRestored(true);
    // On mobile, collapse the overlay drawer so the chat is revealed after pick
    // (unless the sidebar still has something to show: a fork's row and toast).
    if (isMobile && !isRestore && !options?.keepSidebarOpen) setSidebarOpen(false);
    if (isRestore) {
      // Suppress the redundant sessionKey bump that would come from the
      // onCwdChange effect firing after setSelectedCwd in the sidebar
      suppressCwdBumpRef.current = true;
    }
    // Skip router.replace when the URL already has this session — calling
    // replace in production Next.js triggers a Suspense remount loop.
    // Tab-memory restore lands on `/` and must write `?session=` so reload
    // and copy-link keep this session.
    if (!isRestore || new URLSearchParams(window.location.search).get("session") !== session.id) {
      router.replace(`?session=${encodeURIComponent(session.id)}`, { scroll: false });
    }
  }, [activeCwd, changeFileWorkspace, dismissSidebarPeek, homeOpen, invalidateWorkspaceRestore, router, isMobile, newSessionCwd, selectedSession]);

  const handleNewSession = useCallback((sessionId: string, cwd: string, projectKey?: string | null, options?: NewSessionOptions) => {
    setExpandedPane("conversation");
    dismissSidebarPeek();
    setHomeOpen(false);
    setSettingsSection(null);
    noteSessionNavigation();
    invalidateWorkspaceRestore();
    const draftKey = newSessionDraftKeyFor(sessionId, cwd);
    // Leaving a fresh composer for another cwd parks its draft there, as a
    // workspace switch does; New in the same cwd still starts empty. The bar
    // above the composer moves the composer instead: its draft (the live
    // text, as promoteNewSession takes it) and its model picks go along.
    const activeDraftKey = activeNewSessionDraftKeyRef.current;
    const activeDraftCwd = newSessionCwd ?? (selectedSession === null ? activeCwd : null);
    if (options?.carryComposer && selectedSession === null && activeDraftKey) {
      const input = chatInputRef.current;
      if (input) input.rekeyDraft(activeDraftKey, draftKey);
      else rekeyDraft(activeDraftKey, draftKey);
      setCarriedNewSessionChoices(newSessionChoicesRef.current);
    } else if (activeDraftKey && activeDraftCwd && activeDraftCwd !== cwd) {
      rekeyDraft(activeDraftKey, parkedNewSessionDraftKey(activeDraftCwd));
    }
    // Adopt the target project before the sidebar reports its cwd, as an
    // explicit session pick does. Without a key (Ctrl+Alt+N) the current cwd
    // keeps its project.
    const targetProject = projectKey ?? (cwd === activeCwd ? activeProjectKeyRef.current : null) ?? cwd;
    if (activeProjectKeyRef.current !== targetProject) {
      changeFileWorkspace(activeProjectKeyRef.current, targetProject);
    }
    activeProjectKeyRef.current = targetProject;
    // A draft parked in this cwd comes back, unless one was carried here: it
    // stays parked for the next time, never merged into what was carried.
    if (!getDraft(draftKey)) rekeyDraft(parkedNewSessionDraftKey(cwd), draftKey);
    activeNewSessionDraftKeyRef.current = draftKey;
    setNewSessionDraftId(sessionId);
    setSelectedSession(null);
    setNewSessionCwd(cwd);
    setSessionKey((k) => k + 1);
    setActiveTopPanel((panel) => panel === "debug" ? panel : null);
    if (isMobile) setSidebarOpen(false);
    router.replace(`?cwd=${encodeURIComponent(cwd)}`, { scroll: false });
    // The fresh composer takes the caret once it renders (#1313), unless the
    // move came from the new-session bar, whose control keeps focus instead
    // (newSessionBarFocusRef), or a phone would raise the keyboard for it.
    // A dialog still open over the page (Ctrl+Alt+N under Settings) keeps it.
    if (!isMobile && !newSessionBarFocusRef.current) {
      requestAnimationFrame(() => {
        if (document.activeElement?.closest("[aria-modal='true']")) return;
        chatInputRef.current?.focus();
      });
    }
  }, [activeCwd, changeFileWorkspace, dismissSidebarPeek, invalidateWorkspaceRestore, isMobile, newSessionCwd, router, selectedSession]);

  // Global keyboard shortcuts (handles Esc, Ctrl+Alt+N etc.)
  // Ctrl+Alt+N is the sidebar's "+": it starts where that button would, the
  // project's root in place of a removed worktree's folder (#1875).
  useGlobalKeyboardShortcuts({
    onNewSession: (cwd: string) => {
      if (!sidebarControlRef.current?.startNewSession()) handleNewSession(`kb-${Date.now()}`, cwd);
    },
    activeCwd,
  });

  // Called by ChatWindow when a new session gets its real id from pi. The
  // client-built row lacks the server's projectKey, which handleCwdChange's
  // same-project check reads: the sidebar's reload brings it in
  // (handleSessionsChange), as it does after a fork and at a run's end.
  const handleSessionCreated = useCallback((session: SessionInfo, sourceDraftKey: string) => {
    setRefreshKey((k) => k + 1);
    if (activeNewSessionDraftKeyRef.current !== sourceDraftKey) return;
    invalidateWorkspaceRestore();
    activeNewSessionDraftKeyRef.current = null;
    setNewSessionCwd(null);
    setSelectedSession(session);
    router.replace(`?session=${encodeURIComponent(session.id)}`, { scroll: false });
  }, [invalidateWorkspaceRestore, router]);

  const deliverSessionNotification = useCallback(({
    kind,
    targetSession,
    title,
    body,
    tag,
    once,
  }: {
    kind: NotificationKind;
    targetSession: SessionInfo | null;
    title: string;
    body: string;
    tag?: string;
    once?: boolean;
  }) => {
    if (!("Notification" in window)) return;
    // Switched off: no notification, and no permission prompt for one.
    if (!notificationAllowed(notificationPreferences, kind)) return;

    const fire = async () => {
      // This page is behind, but another one may have the same session in front.
      if (targetSession && await isSessionInFront(targetSession.id)) return;
      const sessionUrl = targetSession ? `/?session=${encodeURIComponent(targetSession.id)}` : "/";
      void showBrowserNotification({
        title,
        body,
        sessionUrl,
        tag,
        once,
        onClick: () => {
          window.focus();
          if (targetSession) runAfterSettingsClose(() => handleSelectSession(targetSession));
        },
      });
    };

    if (Notification.permission === "granted") {
      void fire();
      void setupPushSubscription(locale, notificationPreferences);
    } else if (Notification.permission === "default") {
      void Notification.requestPermission().then((p) => {
        if (p === "granted") {
          void fire();
          void setupPushSubscription(locale, notificationPreferences);
        }
      });
    }
  }, [handleSelectSession, locale, notificationPreferences, runAfterSettingsClose]);

  const handleAgentEnd = useCallback((end: AgentEndInfo) => {
    // The sidebar's reload merges the selected session's new row into it
    // (handleSessionsChange), so no list fetch of its own here.
    setRefreshKey((k) => k + 1);
    setExplorerRefreshKey((k) => k + 1);

    if (end.aborted || end.subagentsActive || isHiddenRelation(selectedSession?.relation)) return;
    if (!shouldShowBrowserNotification()) return;
    const targetSession = selectedSession;
    if (targetSession) {
      setHiddenFinishedSessionIds((prev) => {
        if (prev.has(targetSession.id)) return prev;
        const next = new Set(prev);
        next.add(targetSession.id);
        return next;
      });
    }
    deliverSessionNotification({
      kind: "turnComplete",
      targetSession,
      title: (targetSession && sessionNotificationTitle(targetSession)) || translate("i18n.sessionComplete"),
      body: end.failed ? translate("i18n.taskFailed") : end.reply || translate("i18n.taskFinished"),
      tag: targetSession ? `pi-session-complete:${targetSession.id}` : "pi-session-complete",
    });
  }, [deliverSessionNotification, selectedSession, translate]);

  // The badge is for an unseen tab: opening it puts the finished chat on screen.
  useEffect(() => {
    const clearIfSeen = () => {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return;
      setHiddenFinishedSessionIds((prev) => (prev.size === 0 ? prev : new Set()));
    };
    clearIfSeen();
    document.addEventListener("visibilitychange", clearIfSeen);
    window.addEventListener("focus", clearIfSeen);
    return () => {
      document.removeEventListener("visibilitychange", clearIfSeen);
      window.removeEventListener("focus", clearIfSeen);
    };
  }, []);

  const handleAttentionNeeded = useCallback((request: BlockingExtensionUiRequest) => {
    if (isHiddenRelation(selectedSession?.relation)) return;
    if (!shouldShowBrowserNotification()) return;
    if (!claimExtensionAttentionNotification(request, notifiedAttentionRequestIdsRef.current)) return;

    deliverSessionNotification({
      kind: "needsInput",
      targetSession: selectedSession,
      title: translate("i18n.attentionNeeded"),
      body: request.method === "custom"
        ? translate("i18n.extensionInputNeeded")
        : request.title,
      tag: `pi-extension-ui:${request.id}`,
      once: true,
    });
  }, [deliverSessionNotification, selectedSession, translate]);

  const handleAutoName = useCallback(async () => {
    const sessionId = selectedSession?.id;
    if (!sessionId || autoNameStatus.kind === "naming") return;
    if (autoNameTimerRef.current) clearTimeout(autoNameTimerRef.current);
    setActiveTopPanel(null);
    setAutoNameStatus({ kind: "naming" });

    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/auto-name`, {
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as { title?: string; error?: string };
      if (!response.ok || !body.title) {
        throw new Error(body.error || `HTTP ${response.status}`);
      }

      const title = body.title.trim();
      setRefreshKey((key) => key + 1);
      if (activeSessionIdRef.current !== sessionId) return;
      setSelectedSession((current) => current?.id === sessionId ? { ...current, name: title } : current);
      toolbarFeedRef.current?.renameSession(sessionId, title);
      setAutoNameStatus({ kind: "success" });
      autoNameTimerRef.current = setTimeout(() => setAutoNameStatus({ kind: "idle" }), 1800);
    } catch (error) {
      if (activeSessionIdRef.current !== sessionId) return;
      const message = errorMessage(error);
      setAutoNameStatus({ kind: "error", message });
      autoNameTimerRef.current = setTimeout(() => setAutoNameStatus({ kind: "idle" }), 5000);
    }
  }, [autoNameStatus.kind, selectedSession?.id]);

  useEffect(() => {
    if (autoNameTimerRef.current) clearTimeout(autoNameTimerRef.current);
    setAutoNameStatus({ kind: "idle" });
  }, [selectedSession?.id]);

  const handleExplorerRefresh = useCallback(() => {
    setExplorerRefreshKey((k) => k + 1);
  }, []);

  // A run's writes show in the file tree as they happen, not only when it ends
  // (#1144): at most one refresh a second, after any tool but the read-only ones.
  const toolEndRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleToolEnd = useCallback((toolName: string) => {
    if (READ_ONLY_TOOL_NAMES.has(toolName) || toolEndRefreshTimerRef.current) return;
    toolEndRefreshTimerRef.current = setTimeout(() => {
      toolEndRefreshTimerRef.current = null;
      setExplorerRefreshKey((k) => k + 1);
    }, TOOL_END_REFRESH_MS);
  }, []);
  useEffect(() => () => {
    if (toolEndRefreshTimerRef.current) clearTimeout(toolEndRefreshTimerRef.current);
  }, []);

  const handleSessionForked = useCallback((newSessionId: string, session?: SessionInfo) => {
    if (session) {
      // A fork into another folder is another project's session: opened as a
      // pick from the list, so the shell adopts its project before the sidebar
      // reports the new cwd (which would otherwise close it as stale).
      setRefreshKey((k) => k + 1);
      handleSelectSession(session);
      return;
    }
    invalidateWorkspaceRestore();
    activeNewSessionDraftKeyRef.current = null;
    setRefreshKey((k) => k + 1);
    setSessionKey((k) => k + 1);
    setNewSessionCwd(null);
    setSelectedSession((prev) => ({
      ...(prev ?? { path: "", cwd: "", created: "", modified: "", messageCount: 0, firstMessage: "" }),
      id: newSessionId,
      transient: false,
    }));
    router.replace(`?session=${encodeURIComponent(newSessionId)}`, { scroll: false });
  }, [handleSelectSession, invalidateWorkspaceRestore, router]);

  // The chat, its models, the sidebar, the files and the trust status were all
  // read without the folder. Remounted, as after trusting a project; the draft stays.
  const handleMissingFolderLinked = useCallback(() => {
    setLinkedFolderKey((key) => key + 1);
    setRefreshKey((key) => key + 1);
    setExplorerRefreshKey((key) => key + 1);
    setSessionKey((key) => key + 1);
  }, []);

  // The sidebar calls this when the initial session is not in its list.
  const handleInitialRestoreDone = useCallback(() => {
    setInitialSessionRestored(true);
    if (initialLinkedSessionId) skipWorkspaceRestoreRef.current = true;
  }, [initialLinkedSessionId]);

  const handleSessionDeleted = useCallback((sessionId: string) => {
    invalidateWorkspaceRestore();
    setRefreshKey((k) => k + 1);
    // The DELETE can outlive a session switch: this callback's captured
    // selectedSession is from the delete click. Read the latest selection
    // and only fall back to the empty composer when the user is still on
    // the deleted session at the moment removal completes.
    const active = selectedSessionRef.current;
    if (active?.id === sessionId) {
      clearTabOpenSession(sessionId);
      const cwd = active.cwd;
      const draftId = typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const draftKey = cwd ? newSessionDraftKeyFor(draftId, cwd) : null;
      // What was left unsent in this cwd, as for New.
      if (cwd && draftKey) rekeyDraft(parkedNewSessionDraftKey(cwd), draftKey);
      setNewSessionDraftId(draftId);
      activeNewSessionDraftKeyRef.current = draftKey;
      setSelectedSession(null);
      setNewSessionCwd(cwd ?? null);
      setSessionKey((k) => k + 1);
      setActiveTopPanel((panel) => panel === "archive" || panel === "debug" ? panel : null);
      router.replace(cwd ? `?cwd=${encodeURIComponent(cwd)}` : (typeof window !== "undefined" ? window.location.pathname : "/"), { scroll: false });
    }
  }, [invalidateWorkspaceRestore, router]);

  const handleOpenFile = useCallback((
    openedPath: string,
    fileName: string,
    options?: { sourceSessionId?: string | null; modeHint?: "diff"; target?: FileLinkTarget },
  ) => {
    setExpandedPane("file");
    // When a first file replaces the chooser, avoid leaving a sliver of text
    // beside the directory. An explicit later directory choice is preserved.
    if ((filePickerActive || (desktopLauncherActive && launcherTreeOpen)) && !rightPanelReadingExpanded &&
        shouldCollapseFileTreeForReading(rightPanelWidthRef.current, fileTreeWidthRef.current)) {
      setFileTreeCollapsed(true);
    }
    // One form per file, so every list opens the same tab and a tree move or
    // delete finds it: a Windows path with `/`, as the tree and chat links write
    // it. The changed files carry the server's `C:\p\a.ts` (path.join).
    const filePath = normalizeFilePathSlashes(openedPath);
    const sourceSessionId = options?.sourceSessionId;
    const modeHint = options?.modeHint;
    const tabId = `file:${filePath}`;
    setFileTabs((prev) => openFileTab(prev, {
      fileName,
      filePath,
      modeHint,
      page: options?.target?.page,
      lines: options?.target?.lines,
      sourceSessionId,
      tabId,
    }));
    setActiveFileTabId(tabId);
    setRightPanelOpen(true);
    // On mobile the file panel is full-screen; close the drawer so it shows.
    if (isMobile) setSidebarOpen(false);
  }, [filePickerActive, desktopLauncherActive, launcherTreeOpen, isMobile, rightPanelReadingExpanded]);

  // The explorer moved, renamed or deleted an entry: open tabs of it (or of
  // anything below a folder) follow it or close, parked workspaces included.
  const handleFileEntryMoved = useCallback((from: string, to: string) => {
    moveFileDrafts((filePath) => movedFilePath(filePath, from, to));
    setFileTabs((prev) => retargetFileTabs(prev, from, to));
    setKeptFileTabIds((ids) => ids.map((id) => retargetFileTabId(id, from, to)));
    setActiveFileTabId((id) => (id ? retargetFileTabId(id, from, to) : id));
    setPanelTabOrder((order) => order.map((id) => retargetFileTabId(id, from, to)));
    for (const [key, workspace] of fileWorkspaceStatesRef.current) {
      fileWorkspaceStatesRef.current.set(key, {
        ...workspace,
        tabs: retargetFileTabs(workspace.tabs, from, to),
        activeTabId: workspace.activeTabId ? retargetFileTabId(workspace.activeTabId, from, to) : null,
      });
    }
  }, []);

  const handleFileEntryDeleted = useCallback((deleted: string) => {
    dropFileDrafts((filePath) => movedFilePath(filePath, deleted, deleted) !== null);
    const remaining = dropDeletedFileTabs(fileTabs, deleted);
    if (remaining !== fileTabs) {
      const closing = fileTabs.filter((tab) => !remaining.includes(tab)).map((tab) => tab.id);
      const next = panelTabAfterClosing(panelStripIds, closing);
      setFileTabs(remaining);
      setActiveFileTabId((id) => (id && closing.includes(id) ? next : id));
      if (!next) setRightPanelOpen(false);
    }
    for (const [key, workspace] of fileWorkspaceStatesRef.current) {
      const tabs = dropDeletedFileTabs(workspace.tabs, deleted);
      if (tabs === workspace.tabs) continue;
      const activeTabId = tabs.some((tab) => tab.id === workspace.activeTabId) ? workspace.activeTabId : tabs.at(-1)?.id ?? null;
      fileWorkspaceStatesRef.current.set(key, { ...workspace, tabs, activeTabId, open: workspace.open && activeTabId !== null });
    }
  }, [fileTabs, panelStripIds]);

  const handleOpenLinkedFile = useCallback((filePath: string, target?: FileLinkTarget) => {
    handleOpenFile(filePath, getFileName(filePath), { sourceSessionId: selectedSession?.id ?? null, target });
  }, [handleOpenFile, selectedSession?.id]);

  const handleOpenTerminal = useCallback((cwd: string) => {
    setExpandedPane("file");
    const existing = terminalTabs.find((tab) => tab.cwd === cwd);
    const tab = existing ?? newTerminalTab(cwd);
    if (!existing) setTerminalTabs((tabs) => [...tabs, tab]);
    setActiveFileTabId(tab.id);
    setRightPanelOpen(true);
    if (isMobile) setSidebarOpen(false);
  }, [terminalTabs, isMobile]);

  // A terminal's + button: another shell in the same folder, in a tab of its own.
  const handleNewTerminal = useCallback((cwd: string) => {
    const tab = newTerminalTab(cwd);
    // Numbered from the tabs as the update finds them, so two quick clicks get different numbers.
    setTerminalTabs((tabs) => [...tabs, { ...tab, n: nextTerminalNumber(tabs, cwd) }]);
    setActiveFileTabId(tab.id);
  }, []);

  // The switcher and strip make the same main-chat pick as a sidebar row.
  const handleSelectAgent = (session: SessionInfo) => {
    const select = () => handleSelectSession(session);
    if (session.id === selectedSession?.id) select();
    else selectWhenSessionViewReady(session.id, select, SELECT_WAIT_MS, Date.parse(session.modified));
  };

  // Subagent work opens in a right-panel tab instead of hijacking the main chat.
  const handleOpenSubagentTab = useCallback((sessionId: string, label: string, side?: boolean) => {
    setExpandedPane("file");
    setAgentTabs((prev) => prev.some((tab) => tab.sessionId === sessionId)
      ? prev
      : [...prev, { sessionId, label, ...(side ? { side: true } : {}) }]);
    setActiveFileTabId(`agent:${sessionId}`);
    setRightPanelOpen(true);
    if (isMobile) setSidebarOpen(false);
  }, [isMobile]);

  // The agent switcher's side-panel button: opens a subagent's tab, or closes
  // it when the open panel already has it (desktop keeps the directory open).
  // The switcher stays open beside the panel, except on phones, where the
  // panel covers the chat.
  const openSubagentTabIds = useMemo(
    () => new Set(rightPanelOpen ? agentTabs.map((tab) => tab.sessionId) : []),
    [agentTabs, rightPanelOpen],
  );
  const handleToggleSubagentTab = (sessionId: string, label: string, side?: boolean) => {
    if (openSubagentTabIds.has(sessionId)) {
      handleCloseFileTab(`agent:${sessionId}`);
      return;
    }
    if (isMobile) setActiveTopPanel(null);
    if (side) handleOpenSubagentTab(sessionId, label, true);
    else handleViewSubagent(sessionId, label);
  };

  // Leave the current panel in place during the read. A newer pick, closing
  // the panel or leaving the family must not let a late read reopen it.
  const pendingAgentTab = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => { pendingAgentTab.current = null; }, [activeFileTabId, rightPanelOpen, sideTabOwner, fileWorkspaceGeneration]);
  const panelRef = rightPanelResizer.panelRef;
  const agentButton = useRef<{ button: HTMLButtonElement; top: number } | null>(null);
  const handleViewSubagent = useCallback((sessionId: string, label: string, button?: HTMLButtonElement) => {
    const open = () => {
      if (pendingAgentTab.current !== open) return;
      pendingAgentTab.current = null;
      if (sessionId === selectedSessionRef.current?.id) return;
      if (button?.isConnected && panelRef.current?.classList.contains("right-panel-closed")) {
        agentButton.current = { button, top: button.getBoundingClientRect().top };
      }
      handleOpenSubagentTab(sessionId, label);
    };
    pendingAgentTab.current = open;
    whenSessionViewReady(sessionId, open);
  }, [handleOpenSubagentTab, panelRef]);

  // The split panel narrows the chat as it opens. Keep the pressed card in
  // place as text above it wraps, unless the reader has scrolled meanwhile.
  useLayoutEffect(() => {
    const anchor = agentButton.current;
    agentButton.current = null;
    const panel = panelRef.current;
    const chat = anchor?.button.closest<HTMLElement>("[data-chat-scroll]");
    if (!anchor || !panel || !chat) return;
    let scrollTop = chat.scrollTop;
    const hold = () => {
      if (!anchor.button.isConnected || chat.scrollTop !== scrollTop) return;
      chat.scrollTop += anchor.button.getBoundingClientRect().top - anchor.top;
      scrollTop = chat.scrollTop;
    };
    hold();
    const transitions = panel.getAnimations();
    if (!transitions.length || typeof ResizeObserver === "undefined") return;
    // Chromium's own scroll anchoring moves the chat too, which hold() would take for the reader.
    chat.style.overflowAnchor = "none";
    const observer = new ResizeObserver(hold);
    observer.observe(chat);
    const stop = () => {
      observer.disconnect();
      chat.style.overflowAnchor = "";
    };
    void Promise.allSettled(transitions.map((t) => t.finished)).then(stop);
    return stop;
  }, [panelRef, rightPanelOpen]);

  // A side chat's tab belongs to its parent's panel: opened here while the main
  // chat shows that family, else saved with the parent, where the restore effect
  // above finds it as the parent arrives. False when it waits there.
  const openSideChatTab = useCallback((session: SessionInfo, label: string) => {
    const parentId = session.relation?.kind === "side" ? session.relation.parentSessionId : null;
    if (!parentId || parentId === sideTabOwnerRef.current) {
      handleOpenSubagentTab(session.id, label, true);
      return true;
    }
    try {
      const key = sideTabsKey(parentId);
      window.sessionStorage.setItem(key, appendSideTab(window.sessionStorage.getItem(key), session.id, label));
    } catch { /* storage is optional */ }
    return false;
  }, [handleOpenSubagentTab]);

  // A search hit in a side chat never picks it as the main chat (ADR 0007): its
  // parent opens with the side chat's tab, as the Agents switcher's tab button
  // shows it.
  const handleSelectSideChat = useCallback((session: SessionInfo) => {
    const sessionCatalog = sessionCatalogRef.current;
    const target = sideChatHit(session, sessionCatalog, translate("agentSwitcher.sideChat"));
    const parent = target ? sessionCatalog.find((item) => item.id === target.parentSessionId) : undefined;
    // The search can read a list newer than this page's, which the running poll
    // brings up to date: until then a parent it lacks cannot be opened.
    if (!target || !parent) return;
    // The side chat is listed at once: a tab restore keeps only listed sessions.
    setSessionCatalog((prev) => (prev.some((item) => item.id === session.id) ? prev : [session, ...prev]));
    if (!openSideChatTab(session, target.label)) handleSelectSession(parent);
  }, [handleSelectSession, openSideChatTab, translate]);

  // `/side` landed (hooks/useAgentSession): open the forked chat's tab, seed
  // its composer when the command carried a prompt, and refresh the list so
  // the family's badge folds the new member in. A fork that landed after the
  // main chat moved on leaves its tab with its own session.
  const handleSideSession = useCallback((session: SessionInfo, prompt: string | null) => {
    if (prompt) setSideChatPrompts((prev) => ({ ...prev, [session.id]: prompt }));
    setSessionCatalog((prev) => [session, ...prev.filter((item) => item.id !== session.id)]);
    openSideChatTab(session, translate("agentSwitcher.sideChat"));
    setRefreshKey((key) => key + 1);
  }, [openSideChatTab, translate]);

  // The switcher's New side chat, on the main agent's row, whichever family member the main chat
  // shows, and with a prompt and a name the file preview's Ask in side chat. One in-flight request
  // per source session de-duplicates concurrent creations (a double-clicked New side chat).
  const sideChatCreationRef = useRef(new Map<string, Promise<string | null>>());
  const handleNewSideChat = useCallback((sourceSessionId: string, prompt: string | null = null, name?: string): Promise<string | null> => {
    const existing = sideChatCreationRef.current.get(sourceSessionId);
    if (existing) return existing;
    const request = (async () => {
      const result = await createSideChat(sourceSessionId, translate, name);
      if ("error" in result) return result.error;
      if (isMobile) setActiveTopPanel(null);
      handleSideSession(result.session, prompt);
      return null;
    })();
    sideChatCreationRef.current.set(sourceSessionId, request);
    void request.finally(() => {
      if (sideChatCreationRef.current.get(sourceSessionId) === request) sideChatCreationRef.current.delete(sourceSessionId);
    }).catch(() => {});
    return request;
  }, [handleSideSession, isMobile, translate]);

  // Text selected in a file's Markdown preview goes to the chat on screen, not to the session
  // whose link opened the file: its composer takes the quote, and a side chat forks from it.
  const quoteSourceSessionId = isHiddenRelation(selectedSession?.relation) ? undefined : selectedSession?.id;
  const fileQuoteActions = useMemo(() => quoteSelectionEnabled ? {
    chatInputRef,
    revealComposer: () => {
      // Now, not after this event: the composer takes no focus while the panel covers it.
      flushSync(() => {
        setRightPanelExpanded(false);
        if (isMobile) { setRightPanelOpen(false); setSidebarOpen(false); }
      });
    },
    startSideChat: quoteSourceSessionId
      ? (prompt: string, quote: string) => handleNewSideChat(quoteSourceSessionId, prompt, quote)
      : undefined,
  } : undefined, [handleNewSideChat, isMobile, quoteSelectionEnabled, quoteSourceSessionId]);

  // A side chat's first prompt names it: read the name when a run in an open tab starts or ends.
  const runningSideTabs = agentTabs.filter((tab) => tab.side && runningSessionIds.has(tab.sessionId)).map((tab) => tab.sessionId).join();
  useEffect(() => {
    if (runningSideTabs) setRefreshKey((key) => key + 1);
  }, [runningSideTabs]);

  const handleTerminalClosed = (tab: TerminalTab) => {
    const replacement = tab.closing === "restart" ? newTerminalTab(tab.cwd, tab.n) : null;
    const next = panelTabAfterClosing(panelStripIds, [tab.id], replacement?.id);
    setTerminalTabs((tabs) => tabs.flatMap((item) => item.id !== tab.id ? [item] : replacement ? [replacement] : []));
    setActiveFileTabId((current) => current !== tab.id ? current : next);
    if (!next && activeFileTabId !== PANEL_LAUNCHER_ID) setRightPanelOpen(false);
  };

  // A long-lived UI opening shows its tab at once, as pi's TUI shows the component (a phone
  // swaps the chat for the panel, as opening a file does). One the page saw before, replayed
  // when the chat comes back to its session, only returns as a tab. A closed one's tab goes,
  // and the panel closes with its last tab.
  const seenLongLivedTabsRef = useRef(new Set<string>());
  const longLivedTabIds = longLivedTabs.map((tab) => tab.id).join("\n");
  const previousLongLivedTabIdsRef = useRef<readonly string[]>([]);
  useEffect(() => {
    const ids = longLivedTabIds ? longLivedTabIds.split("\n") : [];
    const previous = previousLongLivedTabIdsRef.current;
    previousLongLivedTabIdsRef.current = ids;
    const opened = ids.filter((id) => !seenLongLivedTabsRef.current.has(id));
    for (const id of opened) seenLongLivedTabsRef.current.add(id);
    const newest = opened.at(-1);
    if (newest) {
      setActiveFileTabId(newest);
      setRightPanelOpen(true);
      if (isMobile) {
        setSidebarOpen(false);
        setActiveTopPanel(null);
        setMobileToolbarMoreOpen(false);
      }
      return;
    }
    const closed = previous.filter((id) => !ids.includes(id));
    if (closed.length === 0) return;
    // The strip no longer has the closed UIs' tabs.
    const next = panelTabAfterClosing(panelStripIds, closed);
    setActiveFileTabId((current) => current && closed.includes(current) ? next : current);
    if (!next && activeFileTabId !== PANEL_LAUNCHER_ID) setRightPanelOpen(false);
  }, [activeFileTabId, longLivedTabIds, isMobile, panelStripIds]);

  const closePanelTabs = useCallback((action: { tabId: string } | { keepId: string | null }) => {
    const bulk = "keepId" in action;
    const ids = bulk ? panelStripIds.filter(id => id !== action.keepId) : [action.tabId];
    const closing = new Set(ids);
    const files = fileTabs.filter(tab => closing.has(tab.id));
    const terminals = terminalTabs.filter(tab => closing.has(tab.id) && !tab.closing);
    const extensions = ids.filter(id => id.startsWith(LONG_LIVED_UI_TAB_PREFIX));

    // Collect every warning before ending any edit or sending any close request.
    const dirty = files.filter(tab => tab.filePath && hasUnsavedFileDraft(tab.filePath));
    const warnings: string[] = [];
    if (dirty.length) warnings.push(translate("files.discardEdit", {
      file: dirty.length === 1 ? dirty[0].label : dirty.map(tab => tab.filePath).join(", "),
    }));
    if (bulk && terminals.length) warnings.push(translate("panel.confirmCloseTerminals", { count: terminals.length }));
    if (bulk && extensions.length) warnings.push(translate("panel.confirmCloseExtensions", { count: extensions.length }));
    if (warnings.length && !window.confirm(warnings.join("\n\n"))) return;

    for (const tab of files) if (tab.filePath) endFileDraft(tab.filePath);
    if (files.length) setFileTabs(tabs => tabs.filter(tab => !closing.has(tab.id)));
    if (ids.some(id => id.startsWith("agent:"))) {
      setAgentTabs(tabs => tabs.filter(tab => !closing.has(`agent:${tab.sessionId}`)));
    }
    // Terminals and extension panels remove their own tabs when closing completes.
    if (terminals.length) setTerminalTabs(tabs => tabs.map(tab =>
      closing.has(tab.id) && !tab.closing ? { ...tab, closing: "close" } : tab));
    for (const id of extensions) longLivedUiFeed?.close(id.slice(LONG_LIVED_UI_TAB_PREFIX.length));

    if (bulk) {
      setActiveFileTabId(action.keepId);
      if (action.keepId) setExpandedPane("file");
      else handleRightPanelClose();
    } else if (!extensions.length && !terminalTabs.some(tab => tab.id === action.tabId)) {
      const next = panelTabAfterClosing(panelStripIds, ids);
      setActiveFileTabId(current => current === action.tabId ? next : current);
      if (!next) setRightPanelOpen(false);
    }
  }, [terminalTabs, longLivedUiFeed, panelStripIds, fileTabs, translate, handleRightPanelClose]);
  const handleCloseFileTab = useCallback((tabId: string) => closePanelTabs({ tabId }), [closePanelTabs]);
  const handleCloseTabs = (keepId: string | null) => closePanelTabs({ keepId });

  // An extension's ctx.shutdown() ended the session's runtime, as pi quits: leave it the
  // way a deleted session is left (the refreshed list shows whether its file remains).
  const handleSessionEnded = useCallback((sessionId: string) => {
    const shown = selectedSessionRef.current?.id === sessionId;
    handleSessionDeleted(sessionId);
    // Ended or deleted elsewhere: what was typed there goes to the fresh composer in its place.
    const draftKey = activeNewSessionDraftKeyRef.current;
    if (shown && draftKey) {
      const input = chatInputRef.current;
      if (input) input.rekeyDraft(sessionId, draftKey);
      else rekeyDraft(sessionId, draftKey);
    }
    handleCloseFileTab(`agent:${sessionId}`);
  }, [handleSessionDeleted, handleCloseFileTab]);

  // The Agents switcher's Delete on a side chat or a settled subagent: its tab
  // goes with it, and the main chat showing it goes back to the parent, as the
  // Main agent row does (`handleSessionDeleted` would leave the family for a
  // fresh composer).
  const handleDeleteFamilyMember = useCallback(async (sessionId: string, root: SessionInfo): Promise<string | null> => {
    const result = await deleteFamilyMember(sessionId);
    if (result) return result.error;
    clearDraft(sessionId);
    handleCloseFileTab(`agent:${sessionId}`);
    if (selectedSessionRef.current?.id === sessionId) {
      handleSelectSession(root);
      setRefreshKey((key) => key + 1);
    } else {
      handleSessionDeleted(sessionId);
    }
    return null;
  }, [handleCloseFileTab, handleSelectSession, handleSessionDeleted]);

  // One session, one chat: opening a subagent or side chat in the main chat closes its tab.
  const selectedSessionId = selectedSession?.id;
  useEffect(() => {
    if (agentTabs.some((tab) => tab.sessionId === selectedSessionId)) handleCloseFileTab(`agent:${selectedSessionId}`);
  }, [agentTabs, handleCloseFileTab, selectedSessionId]);

  const handleViewFullHistory = useCallback(() => {
    if (!selectedSession) return;
    setSettingsSection(null);
    setActiveTopPanel("history");
    setMobileToolbarMoreOpen(false);
    if (isMobile) setSidebarOpen(false);
  }, [selectedSession, isMobile]);

  // Show chat area if a session is selected, or if we have a cwd to start a new session in
  const effectiveNewSessionCwd = newSessionCwd ?? (selectedSession === null && activeCwd ? activeCwd : null);
  const newSessionDraftKey = selectedSession === null && effectiveNewSessionCwd
    ? newSessionDraftKeyFor(newSessionDraftId, effectiveNewSessionCwd)
    : null;
  useLayoutEffect(() => {
    activeNewSessionDraftKeyRef.current = homeOpen ? null : newSessionDraftKey;
  }, [homeOpen, newSessionDraftKey]);

  // The bar above a fresh composer. Only a fresh composer moves, and only
  // somewhere else: the folder in use would remount it for nothing. The
  // control the move came from takes focus in the bar of the new composer.
  const handlePickNewSessionContext = useCallback((target: NewSessionTarget, from: NewSessionContextControl) => {
    if (selectedSession !== null || !effectiveNewSessionCwd) return;
    if (target.cwd === effectiveNewSessionCwd) {
      if (target.projectKey && target.projectRoot) sidebarControlRef.current?.restoreProject(target.projectKey, target.projectRoot);
      return;
    }
    newSessionBarFocusRef.current = from;
    // A worktree just created already left its move, with the branch.
    if (target.projectKey && target.projectRoot && newSessionMoveRef.current?.cwd !== target.cwd) {
      newSessionMoveRef.current = { cwd: target.cwd, project: { key: target.projectKey, root: target.projectRoot }, branch: null };
    }
    sidebarControlRef.current?.startNewSessionIn({ ...target, carryComposer: true });
  }, [effectiveNewSessionCwd, selectedSession]);
  // The folder picker answers later: its pick runs the newest closure, guard included.
  const pickNewSessionContextRef = useRef(handlePickNewSessionContext);
  pickNewSessionContextRef.current = handlePickNewSessionContext;
  const handleOpenFolderForNewSession = useCallback((opener: HTMLElement | null) => {
    sidebarControlRef.current?.openFolderForNewSession((target) => pickNewSessionContextRef.current(target, "project"), opener);
  }, []);
  const handleDefaultDirectoryForNewSession = useCallback(() => {
    sidebarControlRef.current?.openDefaultDirectoryForNewSession((target) => pickNewSessionContextRef.current(target, "project"));
  }, []);
  // The page shown before a project is picked: each choice starts a new
  // session in its folder, as a group's "+" does.
  const startNewSessionHere = useCallback((target: NewSessionTarget) => {
    sidebarControlRef.current?.startNewSessionIn(target);
  }, []);
  const handleStarterProject = useCallback(() => {
    sidebarControlRef.current?.openStarterProjectForNewSession(startNewSessionHere);
  }, [startNewSessionHere]);
  const handleEmptyProject = useCallback(() => {
    sidebarControlRef.current?.openDefaultDirectoryForNewSession(startNewSessionHere);
  }, [startNewSessionHere]);
  const handleOpenFolderProject = useCallback((opener: HTMLElement) => {
    sidebarControlRef.current?.openFolderForNewSession(startNewSessionHere, opener);
  }, [startNewSessionHere]);
  const handleRefreshNewSessionWorktrees = useCallback(() => {
    sidebarControlRef.current?.refreshWorktrees();
  }, []);
  const handleCreateNewSessionWorktree = useCallback(async (project: ProjectChoice, branch: string) => {
    const control = sidebarControlRef.current;
    if (!control) throw new Error("The session sidebar is not mounted");
    const result = await control.createWorktree(project, branch);
    // The bar moves there next, before any report lists it.
    if ("path" in result) newSessionMoveRef.current = { cwd: result.path, project, branch };
    return result;
  }, []);
  const handleNewSessionBarFocusDone = useCallback(() => {
    newSessionBarFocusRef.current = null;
  }, []);
  const chatCwd = selectedSession?.cwd ?? effectiveNewSessionCwd;
  const newSessionMove = newSessionMoveRef.current;
  const chatContext = useMemo(
    () => (chatCwd ? contextForCwd(sidebarNewSessionContext, chatCwd, newSessionMove) : null),
    [chatCwd, sidebarNewSessionContext, newSessionMove],
  );
  // A session just created has no projectKey until the session list answers.
  const chatProjectKey = selectedSession?.projectKey ?? chatContext?.project.key ?? null;
  const newSessionContextBarRef = useRef<NewSessionContextBarHandle>(null);
  const freshContext = selectedSession === null ? chatContext : null;
  const newSessionProjectName = freshContext ? freshContext.project.alias || getFileName(freshContext.project.root) || freshContext.project.root : undefined;
  const homeProjectAliases = useMemo(() => {
    const map = new Map<string, string>();
    const current = sidebarNewSessionContext?.project;
    if (current?.alias) {
      map.set(current.key, current.alias);
      map.set(current.root, current.alias);
    }
    for (const project of sidebarNewSessionContext?.projects ?? []) {
      if (!project.alias) continue;
      map.set(project.key, project.alias);
      map.set(project.root, project.alias);
    }
    return map;
  }, [sidebarNewSessionContext]);
  const homeProject = sidebarNewSessionContext?.cwd === activeCwd ? sidebarNewSessionContext.project : undefined;
  // One element while its inputs hold: ChatWindow is memo() and takes it as a prop.
  const newSessionBarFocus = newSessionBarFocusRef.current;
  const newSessionContextBar = useMemo(() => freshContext ? (
    <NewSessionContextBar
      handleRef={newSessionContextBarRef}
      context={freshContext}
      mobile={isMobile}
      initialFocus={newSessionBarFocus}
      onInitialFocusDone={handleNewSessionBarFocusDone}
      onPick={handlePickNewSessionContext}
      onUseDefaultDirectory={handleDefaultDirectoryForNewSession}
      onOpenFolder={handleOpenFolderForNewSession}
      onRefreshWorktrees={handleRefreshNewSessionWorktrees}
      onCreateWorktree={handleCreateNewSessionWorktree}
    />
  ) : null, [freshContext, isMobile, newSessionBarFocus, handleNewSessionBarFocusDone, handlePickNewSessionContext, handleDefaultDirectoryForNewSession, handleOpenFolderForNewSession, handleRefreshNewSessionWorktrees, handleCreateNewSessionWorktree]);
  const showChat = !homeOpen && (selectedSession !== null || effectiveNewSessionCwd !== null);
  // Wait for the first workspace switch and URL validation. Restoring sooner
  // would let that switch replace the saved tabs with an empty workspace.
  const layoutCwd = showChat && initialSessionRestored
    && (selectedSession || initialCwdStatus === "idle" || initialCwdStatus === "ready") ? chatCwd : null;
  useLayoutEffect(() => {
    if (!pendingFileLayout || !layoutCwd) return;
    setPendingFileLayout(null);
    if (isMobile || fileTabs.length) return;
    const saved = restoreFilePanelLayout(pendingFileLayout, layoutCwd);
    if (!saved) return;
    setFileTabs(saved.tabs);
    setFileTreeCollapsed(saved.treeCollapsed);
    if (!activeFileTabId && !rightPanelOpen && saved.activeId) {
      restoringPickerRef.current = saved.activeId === PANEL_FILES_ID;
      setActiveFileTabId(saved.activeId);
      setRightPanelOpen(saved.open);
      if (saved.open && isWorkbenchDesktop && saved.expandedPane) {
        setExpandedPane(saved.expandedPane);
        setRightPanelExpanded(true);
      }
    }
  }, [activeFileTabId, fileTabs.length, isMobile, isWorkbenchDesktop, layoutCwd, pendingFileLayout, rightPanelOpen]);

  useEffect(() => {
    if (!terminalsRestored || pendingFileLayout || !layoutCwd || isMobile) return;
    try {
      const layout = serializeFilePanelLayout(layoutCwd, panelStripIds, activeFileTabId, rightPanelOpen,
        fileTreeCollapsed, rightPanelReadingExpanded ? expandedPane : null);
      if (layout) window.sessionStorage.setItem(FILE_PANEL_LAYOUT_KEY, layout);
      else window.sessionStorage.removeItem(FILE_PANEL_LAYOUT_KEY);
    } catch { /* storage is optional */ }
  }, [activeFileTabId, expandedPane, fileTreeCollapsed, isMobile, layoutCwd, panelStripIds,
    pendingFileLayout, rightPanelOpen, rightPanelReadingExpanded, terminalsRestored]);
  // Read where the chat mounts: positions saved while it scrolls must not re-render it (memo()).
  const initialScrollPosition = useMemo(
    () => (selectedSessionId ? sessionScrollPositionsRef.current.get(selectedSessionId) ?? null : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sessionKey: a remount reads it again
    [selectedSessionId, sessionKey],
  );
  const sessionSwipe = useSessionSwipe(
    isMobile && showChat && !sidebarOpen && !rightPanelOpen && !activeTopPanel && !mobileToolbarMoreOpen && !mobileMinimapOpen && !settingsSection,
    () => {
      sidebarControlRef.current?.showSessions();
      setSidebarOpen(true);
    },
  );
  const projectTrustCwd = selectedSession?.cwd ?? effectiveNewSessionCwd;
  const hasRecentProjects = useMemo(
    () => sessionCatalog.some((session) => Boolean(session.projectRoot ?? session.cwd)),
    [sessionCatalog],
  );
  // While restoring initial session or waiting for the first session list to pick a project,
  // hold off on the no-project onboarding cards so returning users do not see them flash.
  const showPlaceholder = showsProjectPlaceholder({
    initialSessionRestored,
    showChat,
    catalogLoaded,
    activeCwd,
    requestedCwd: initialNavigation.requestedCwd,
    hasRecentProjects,
  });
  // "Get started" before a project is picked: the model step's grey title while none is available.
  const noModelsAvailable = useNoModelsAvailable(showPlaceholder && !activeCwd, modelsRefreshKey);

  // The Debug button shows with a chat only: without one, its panel would have nothing to close it.
  useEffect(() => {
    if (!showChat) setActiveTopPanel((panel) => panel === "debug" ? null : panel);
  }, [showChat]);

  useEffect(() => {
    setProjectTrust(null);
    setProjectTrustDialogOpen(false);
    setProjectTrustError(null);
    setProjectTrustBusy(false);
    if (!projectTrustCwd) return;

    const request = { cwd: projectTrustCwd, revision: 0, saving: false };
    projectTrustRequestRef.current = request;
    const controller = new AbortController();
    // The answer also lists the project's MCP servers (`mcpFile`, `mcpServers`), unused here: the
    // trust dialog fetches the listing again when it opens, since the file can change in between.
    fetch(`/api/project-trust?cwd=${encodeURIComponent(projectTrustCwd)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await readJsonOrThrow<ProjectTrustStatus>(response);
        // A dialog read or a save supersedes this initial snapshot, even if it arrives later.
        if (projectTrustRequestRef.current === request && request.revision === 0) setProjectTrust(data);
      })
      .catch((error) => {
        if (projectTrustRequestRef.current !== request || request.revision !== 0) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Failed to load project trust:", error);
      });
    return () => {
      if (projectTrustRequestRef.current === request) projectTrustRequestRef.current = null;
      controller.abort();
    };
  }, [projectTrustCwd, projectTrustRefreshKey, linkedFolderKey]);

  const handleTrustProject = useCallback(async () => {
    const request = projectTrustRequestRef.current;
    if (!request || request.cwd !== projectTrustCwd || request.saving) return;
    request.saving = true;
    request.revision++;
    setProjectTrustBusy(true);
    setProjectTrustError(null);
    try {
      const response = await fetch("/api/project-trust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: projectTrustCwd }),
      });
      const data = await response.json() as ProjectTrustStatus & Partial<McpErrorResponse>;
      const current = projectTrustRequestRef.current;
      if (!current || current.cwd !== request.cwd) return;
      if (!response.ok || data.error) {
        // The dialog translates the reason; the English error is only its diagnostic.
        if (current === request) {
          setProjectTrustError({ error: data.error ?? `HTTP ${response.status}`, ...(data.reason ? { reason: data.reason } : {}) });
        }
        return;
      }
      if (current === request) {
        setProjectTrust(data);
        setProjectTrustDialogOpen(false);
      } else {
        // The user left and returned while the save was pending. Revalidate the
        // current visit and invalidate its pre-save GET, rather than replaying an old decision.
        setProjectTrustRefreshKey((key) => key + 1);
      }
      setModelsRefreshKey((key) => key + 1);
      setSessionKey((key) => key + 1);
    } catch (error) {
      if (projectTrustRequestRef.current === request) setProjectTrustError({ error: errorMessage(error) });
    } finally {
      request.saving = false;
      if (projectTrustRequestRef.current === request) setProjectTrustBusy(false);
    }
  }, [projectTrustCwd]);

  // The restricted-mode banner and Settings › MCP's trust notice open the same dialog.
  const openProjectTrustDialog = useCallback(() => {
    setProjectTrustError(null);
    setProjectTrustDialogOpen(true);
  }, []);

  const handleProjectTrustStatus = useCallback((status: ProjectTrustStatus) => {
    const request = projectTrustRequestRef.current;
    if (!request || request.cwd !== projectTrustCwd || request.saving) return;
    request.revision++;
    setProjectTrust(status);
  }, [projectTrustCwd]);

  // Settings › MCP added a project server: `.pi/mcp.json` alone makes a folder require trust, and a
  // fresh folder was trusted in the same step. Every mounted section reloads in place on the new
  // status (projectTrustReloadKey); nothing was rebuilt, so the chat needs no new session key.
  const handleProjectTrustChanged = useCallback((cwd: string, status: ProjectTrustStatus) => {
    if (cwd === projectTrustCwd) handleProjectTrustStatus(status);
  }, [projectTrustCwd, handleProjectTrustStatus]);

  const activeFileTab = fileTabs.find((tab) => tab.id === activeFileTabId) ?? null;
  const subagentListFamily = activeFileTab?.kind === "subagents"
    ? getSessionFamily(sessionsWithSelection, activeFileTab.sourceSessionId) : null;
  const fileTreeApplicable = desktopLauncherActive || filePickerActive || activeFileTab?.kind === "changes" || Boolean(activeFileTab?.filePath);
  const effectiveFileTreeHidden = fileTreeHidden || !fileTreeApplicable;
  // Subagent work tabs: like files, only the active one is mounted.
  const activeAgentTab = agentTabs.find((tab) => `agent:${tab.sessionId}` === activeFileTabId) ?? null;
  const activeLongLivedTab = longLivedTabs.find((tab) => tab.id === activeFileTabId) ?? null;
  const activeCwdName = activeCwd ? getFileName(activeCwd) || activeCwd : null;
  const windowTitle = activeCwdName ? `${activeCwdName} - PI-YUN` : "PI-YUN";

  const openPanelLauncher = useCallback(() => {
    setLauncherTreeOpen(false);
    setExpandedPane("file"); setActiveFileTabId(PANEL_LAUNCHER_ID); setRightPanelOpen(true);
    if (isMobile) { setSidebarOpen(false); setMobileToolbarMoreOpen(false); }
  }, [isMobile]);
  const selectPanelTab = useCallback((id: string) => {
    setExpandedPane("file"); setActiveFileTabId(id); setRightPanelOpen(true);
    if (isMobile) { setSidebarOpen(false); setMobileToolbarMoreOpen(false); }
  }, [isMobile]);
  const sideToolDisabled = !selectedSession || selectedSession.transient ? translate("panel.sideNeedsSession")
    : homeOpen || isHiddenRelation(selectedSession.relation) ? translate("panel.sideNeedsMain") : null;
  const handleRevealFiles = useCallback(() => {
    setFileTabs(tabs => tabs.some(tab => tab.id === PANEL_FILES_ID) ? tabs : [...tabs, {
      id: PANEL_FILES_ID, label: translate("workbench.openFile"), filePath: "", kind: "files",
    }]);
    setFileTreeCollapsed(false);
    selectPanelTab(PANEL_FILES_ID);
  }, [selectPanelTab, translate]);
  const openFileSearch = useCallback(() => {
    handleRevealFiles();
    // Let the existing explorer move into the panel and leave its inert state.
    requestAnimationFrame(() => {
      const input = fileExplorerDock?.querySelector<HTMLInputElement>("#file-search-input");
      input?.focus({ preventScroll: true });
      input?.select();
    });
  }, [fileExplorerDock, handleRevealFiles]);
  const openPanelTool = useCallback((tool: PanelTool): void | Promise<string | null> => {
    const cwd = selectedSession?.cwd ?? effectiveNewSessionCwd ?? activeCwd;
    if (!cwd) return;
    if (tool === "side") {
      if (!selectedSession || selectedSession.transient || homeOpen || isHiddenRelation(selectedSession.relation)) return;
      const input = chatInputRef.current;
      if (!input) return Promise.resolve(translate("panel.openFailed"));
      // Use the main composer's actual /side handler, including its refusal,
      // naming and onSideSession behavior. Leave the user's draft untouched.
      setSettingsSection(null);
      setActiveTopPanel(null);
      setMobileToolbarMoreOpen(false);
      if (isMobile) setSidebarOpen(false);
      return input.openSideChat().then(result => result.handled ? result.error ?? null : translate("panel.openFailed"));
    }
    if (tool === "terminal") { handleOpenTerminal(cwd); return; }
    if (tool === "files") { handleRevealFiles(); return; }
    setFileTabs(tabs => tabs.some(tab => tab.id === PANEL_CHANGES_ID) ? tabs : [...tabs, {
      id: PANEL_CHANGES_ID, label: translate("panel.changes"), filePath: "", kind: tool,
    }]);
    selectPanelTab(PANEL_CHANGES_ID);
  }, [selectedSession, effectiveNewSessionCwd, activeCwd, homeOpen, isMobile, handleOpenTerminal, handleRevealFiles, selectPanelTab, translate]);

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const shortcutInput = {
        key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
        altKey: event.altKey, shiftKey: event.shiftKey, isComposing: event.isComposing, keyCode: event.keyCode,
        altGraph: event.getModifierState("AltGraph"),
      };
      const workspaceAction = workspaceShortcut(shortcutInput);
      const tool = workspaceAction ? null : panelToolShortcut(shortcutInput);
      // Look for an open dialog or menu only for a shortcut key: the query walks
      // the whole page, which in a long transcript cost every keystroke ~3 ms.
      if (!workspaceAction && !tool) return;
      if (Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [role="menu"]')).some(node => node.getClientRects().length > 0)) return;
      if (workspaceAction) {
        const inTerminal = event.target instanceof Element && Boolean(event.target.closest(".xterm"));
        // Keep Ctrl+B (tmux) and Ctrl+K (kill line) working inside the terminal.
        if (event.ctrlKey && !event.metaKey && inTerminal) return;
        event.preventDefault();
        if (workspaceAction === "toggle-sidebar") {
          handleSidebarToggle();
        } else {
          dismissSidebarPeek();
          if (desktopSettings) setSettingsSidebarOpen(true);
          else {
            setSidebarOpen(true);
            if (!isMobile) desktopSidebarOpenRef.current = true;
          }
          sidebarControlRef.current?.focusSessionSearch();
        }
        return;
      }
      if (!tool || !(selectedSession?.cwd ?? effectiveNewSessionCwd ?? activeCwd) || (tool === "side" && sideToolDisabled)) return;
      event.preventDefault();
      if (tool === "files") openFileSearch();
      else void openPanelTool(tool);
    };
    // Run before xterm's input handler so its Ctrl+P / Ctrl+` do not consume
    // workspace shortcuts. Open menus and dialogs keep their own keys.
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [desktopSettings, dismissSidebarPeek, handleSidebarToggle, isMobile, openFileSearch, openPanelTool, selectedSession?.cwd, effectiveNewSessionCwd, activeCwd, sideToolDisabled]);

  useEffect(() => {
    const syncWindowTitle = () => {
      if (document.title !== windowTitle) document.title = windowTitle;
    };

    syncWindowTitle();
    const observer = new MutationObserver(syncWindowTitle);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [windowTitle]);

  const currentView: WorkspaceView = settingsSection ? "settings" : activeTopPanel ?? (homeOpen ? "home" : "chat");
  // Debug owns the live status and session title. Keep project context in the outer bar.
  const workspaceLocation = currentView === "debug" ? activeCwdName ?? translate("navigation.chat") : translate(WORKSPACE_VIEW_LABELS[currentView]);
  const headerSession = currentView !== "debug" && currentView !== "home" ? selectedSession : null;
  const headerTitle = headerSession ? sessionRowTitle(headerSession) : "";
  const fullHeaderTitle = headerSession ? sessionDisplayTitle(headerSession) : "";
  const headerProjectRoot = selectedSession?.projectRoot || chatContext?.project.root || chatCwd;
  const headerProject = currentView === "chat" && headerProjectRoot ? (
    <ProjectBreadcrumb key={headerProjectRoot} root={headerProjectRoot}
      alias={homeProjectAliases.get(chatProjectKey ?? headerProjectRoot) ?? homeProjectAliases.get(headerProjectRoot)} />
  ) : null;
  const workspaceBackButton = (
    <button type="button" className="workspace-page-back" onClick={() => setActiveTopPanel(null)}>
      {translate(homeOpen ? "navigation.backHome" : "navigation.backChat")}
    </button>
  );
  const openArchiveWorkspace = useCallback((projectKey?: string) => {
    setExpandedPane("conversation");
    dismissSidebarPeek();
    setSettingsSection(null);
    setActiveTopPanel("archive");
    setArchiveProjectKey(projectKey ?? null);
    setMobileToolbarMoreOpen(false);
    if (isMobile) setSidebarOpen(false);
  }, [dismissSidebarPeek, isMobile]);
  const showSettings = () => {
    prepareSettings();
    startTransition(() => {
      setExpandedPane("conversation");
      dismissSidebarPeek();
      setSettingsOpenAtHome(isMobile);
      setSettingsModelsTarget(null);
      setSettingsSection(getLastSettingsSection(projectTrustCwd));
    });
  };
  const openWorkspaceView = (view: Exclude<WorkspaceView, "settings">) => {
    setExpandedPane("conversation");
    dismissSidebarPeek();
    if (view === "home") {
      invalidateWorkspaceRestore();
      const draftKey = activeNewSessionDraftKeyRef.current;
      if (draftKey && effectiveNewSessionCwd) {
        const parkedKey = parkedNewSessionDraftKey(effectiveNewSessionCwd);
        if (chatInputRef.current) chatInputRef.current.rekeyDraft(draftKey, parkedKey);
        else rekeyDraft(draftKey, parkedKey);
      }
      activeNewSessionDraftKeyRef.current = null;
      setHomeOpen(true);
      setSettingsSection(null);
      setActiveTopPanel(null);
      setRightPanelOpen(false);
      if (isMobile) setSidebarOpen(false);
      router.replace("?home=1", { scroll: false });
      return;
    }
    setSettingsSection(null);
    if (view === "chat") {
      if (!selectedSession && newSessionDraftKey && effectiveNewSessionCwd && !getDraft(newSessionDraftKey)) {
        rekeyDraft(parkedNewSessionDraftKey(effectiveNewSessionCwd), newSessionDraftKey);
      }
      setHomeOpen(false);
      setActiveTopPanel(null);
      if (selectedSession) router.replace(`?session=${encodeURIComponent(selectedSession.id)}`, { scroll: false });
      else if (effectiveNewSessionCwd) router.replace(`?cwd=${encodeURIComponent(effectiveNewSessionCwd)}`, { scroll: false });
    } else if (view === "system" || view === "tools") {
      if (activeTopPanel !== view) handleSystemInfoToggle(view);
    } else {
      if (view !== "archive") {
        setHomeOpen(false);
        if (homeOpen && selectedSession) router.replace(`?session=${encodeURIComponent(selectedSession.id)}`, { scroll: false });
      }
      setActiveTopPanel(view);
    }
    setMobileToolbarMoreOpen(false);
    if (isMobile) setSidebarOpen(false);
  };

  const navigateWorkspace = (view: WorkspaceView) => {
    if (view === "settings") return showSettings();
    runAfterSettingsClose(() => openWorkspaceView(view));
  };

  const settingsNavigation = <WorkspaceNavigation activeView={currentView}
    conversationAvailable={Boolean(selectedSession || effectiveNewSessionCwd)} inspectionAvailable={showChat} sessionAvailable={Boolean(selectedSession)} mobile={isMobile}
    homeButtonRef={sidebarHomeRef} onHomeHover={sidebarPeek.show} onHomeLeave={sidebarPeek.scheduleHide} onPrepareSettings={prepareSettings} onNavigate={navigateWorkspace} />;

  const sidebarContent = (
    <>
      <SessionSidebar
        requestNavigation={runAfterSettingsClose}
        onOpenArchive={openArchiveWorkspace}
        onArchiveStateChange={setArchiveSnapshot}
        fileExplorerTarget={isWorkbenchDesktop || (filePickerActive && fileWorkspaceOpen) ? fileExplorerDock : null}
        fileDockVisible={fileWorkspaceOpen && !expandedConversationVisible && !effectiveFileTreeHidden}
        selectedSessionId={homeOpen ? null : selectedSession?.id ?? null}
        onSelectSession={handleSelectSession}
        onSelectSideChat={handleSelectSideChat}
        onNewSession={handleNewSession}
        onOpenSettings={showSettings}
        controlRef={sidebarControlRef}
        onNewSessionContextChange={handleSidebarNewSessionContext}
        visible={sidebarVisible || sidebarPeek.open}
        initialSessionId={initialSessionId}
        initialSessionLinked={initialLinkedSessionId !== null}
        skipInitialProjectSelection={initialNavigation.requestedCwd !== null}
        onInitialRestoreDone={handleInitialRestoreDone}
        refreshKey={refreshKey}
        onSessionDeleted={handleSessionDeleted}
        selectedCwd={selectedSession?.cwd ?? newSessionCwd ?? null}
        onCwdChange={handleCwdChange}
        onOpenFile={handleOpenFile}
        onRevealFiles={handleRevealFiles}
        onFileEntryMoved={handleFileEntryMoved}
        onFileEntryDeleted={handleFileEntryDeleted}
        onOpenTerminal={handleOpenTerminal}
        explorerRefreshKey={explorerRefreshKey}
        onExplorerRefresh={handleExplorerRefresh}
        onAtMention={handleAtMention}
        onAtMentions={handleAtMentions}
        onInsertSessionReference={handleInsertSessionReference}
        onBackgroundTaskDone={handleBackgroundTaskDone}
        hiddenFinishedSessionIds={hiddenFinishedSessionIds}
        onRunningSessionIdsChange={handleRunningSessionIdsChange}
        onSessionActivityChange={setSessionActivity}
        onSessionsChange={handleSessionsChange}
        onRemovedProjectsChange={setRemovedProjects}
      />
      {isMobile && settingsNavigation}

    </>
  );

  const renderProjectTrustWarning = (mobileBanner: boolean) => {
    if (!showChat || !projectTrust?.requiresTrust || projectTrust.trusted) return null;
    return <ProjectTrustWarningButton mobileBanner={mobileBanner} onOpen={openProjectTrustDialog} translate={translate} />;
  };

  // The Agents switcher's button. A narrow phone shows it left of the More button instead of
  // folding it into that menu: the bar has the room, and the badge stays in sight.
  const renderAgentsButton = (mobile: boolean, rail = false) => (
    <AgentsButton
      mobile={mobile}
      rail={rail}
      buttonRef={agentsButtonRef}
      // On a narrow phone it sits outside the More menu, so it leaves that menu as it is.
      onClick={() => toggleTopPanel("agents", mobile && !isNarrowMobile)}
      disabled={!activeSessionFamily}
      label={agentsButtonLabel}
      active={activeTopPanel === "agents"}
      badge={agentsBadge}
      translate={translate}
    />
  );

  function renderChatToolbarActions(mobile: boolean, rail = false) {
    if (!mobile && !showChat) return null;
    const iconOnly = mobile || rail;
    return (
      <div
        className={rail ? "workbench-session-actions" : mobile ? undefined : "workspace-toolbar-actions"}
        role={rail ? "group" : undefined}
        aria-label={rail ? translate("chat.moreControls") : undefined}
        style={{ display: "flex", alignItems: rail ? "center" : "stretch", flexDirection: rail ? "column" : "row", height: rail ? "auto" : "100%" }}
      >
        <button
          type="button"
          onClick={() => {
            handleViewFullHistory();
          }}
          disabled={!selectedSession}
          title={selectedSession ? translate("history.full") : translate("history.unsaved")}
          aria-label={translate("history.full")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            width: iconOnly ? TOP_BAR_ICON_BUTTON_SIZE : undefined,
            height: "100%",
            padding: iconOnly ? 0 : "0 12px",
            background: "none",
            border: "none",
            borderTop: "2px solid transparent",
            borderRight: "1px solid var(--border)",
            color: selectedSession ? "var(--text-muted)" : "var(--text-dim)",
            cursor: selectedSession ? "pointer" : "not-allowed",
            opacity: selectedSession ? 1 : 0.45,
            flexShrink: 0,
            fontSize: 11,
            whiteSpace: "nowrap",
          }}
          onMouseEnter={(event) => {
            if (!selectedSession) return;
            event.currentTarget.style.color = "var(--text)";
            event.currentTarget.style.background = "var(--bg-hover)";
          }}
          onMouseLeave={(event) => {
            event.currentTarget.style.color = selectedSession ? "var(--text-muted)" : "var(--text-dim)";
            event.currentTarget.style.background = "none";
          }}
          data-mobile-toolbar-action={mobile ? "history" : undefined}
        >
          <UiIcon name="history" size={mobile ? 16 : 14} style={{ color: selectedSession ? "var(--text-muted)" : "var(--text-dim)", flexShrink: 0 }} />
          {!iconOnly && <span>{translate("history.label")}</span>}
        </button>
        {(() => {
          // 上下文压缩后当前消息可能不再包含 user 消息，需同时参考会话文件的消息总数。
          const hasMessages = Boolean(
            selectedSession
            && (hasUserMessages || selectedSession.messageCount > 0),
          );
          const disabled = !selectedSession || selectedSession.transient || !hasMessages || autoNameStatus.kind === "naming";
          const isSuccess = autoNameStatus.kind === "success";
          const isError = autoNameStatus.kind === "error";
          const label = autoNameStatus.kind === "naming"
            ? translate("title.generating")
            : isSuccess
              ? translate("title.updated")
              : isError
                ? translate("title.failed")
                : translate("title.generate");
          const title = !selectedSession || selectedSession.transient
            ? translate("title.unsaved")
            : !hasMessages
              ? translate("title.noMessages")
              : isError
                ? autoNameStatus.message
                : translate("title.generateSession");

          return (
            <button
              type="button"
              onClick={() => {
                void handleAutoName();
                if (mobile && isNarrowMobile) setMobileToolbarMoreOpen(true);
              }}
              disabled={disabled}
              title={title}
              aria-label={label}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                width: iconOnly ? TOP_BAR_ICON_BUTTON_SIZE : undefined,
                height: "100%", padding: iconOnly ? 0 : "0 12px",
                background: "none", border: "none",
                borderTop: "2px solid transparent",
                borderRight: "1px solid var(--border)",
                color: isError ? "var(--danger)" : isSuccess ? "var(--accent)" : disabled ? "var(--text-dim)" : "var(--text-muted)",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled && autoNameStatus.kind !== "naming" ? 0.45 : 1,
                flexShrink: 0, fontSize: 11, whiteSpace: "nowrap",
              }}
              onMouseEnter={(event) => {
                if (disabled) return;
                event.currentTarget.style.color = isError ? "var(--danger)" : "var(--text)";
                event.currentTarget.style.background = "var(--bg-hover)";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.color = isError ? "var(--danger)" : isSuccess ? "var(--accent)" : disabled ? "var(--text-dim)" : "var(--text-muted)";
                event.currentTarget.style.background = "none";
              }}
              data-mobile-toolbar-action={mobile ? "name" : undefined}
            >
              {autoNameStatus.kind === "naming" ? (
                <svg className="animate-spin motion-reduce:animate-none" width={mobile ? 16 : 13} height={mobile ? 16 : 13} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity="0.25" />
                  <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              ) : isSuccess ? (
                <UiIcon name="check" size={mobile ? 16 : 14} />
              ) : (
                <UiIcon name="spark" size={mobile ? 16 : 14} />
              )}
              {!iconOnly && <span>{label}</span>}
            </button>
          );
        })()}
        {!(mobile && isNarrowMobile) && renderAgentsButton(mobile, rail)}
        {sessionHasBranches && (
          <button
            type="button"
            data-top-panel-button="branches"
            onClick={() => toggleTopPanel("branches")}
            title={translate("i18n.branches")}
            aria-label={translate("i18n.branches")}
            aria-pressed={activeTopPanel === "branches"}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: TOP_BAR_ICON_BUTTON_SIZE, height: "100%", padding: 0,
              background: activeTopPanel === "branches" ? "var(--bg-selected)" : "none",
              border: "none",
              borderTop: activeTopPanel === "branches" ? "2px solid var(--accent)" : "2px solid transparent",
              borderRight: "1px solid var(--border)",
              color: activeTopPanel === "branches" ? "var(--text)" : "var(--text-muted)",
              cursor: "pointer", flexShrink: 0,
            }}
            data-mobile-toolbar-action={mobile ? "branches" : undefined}
          >
            <UiIcon name="branch" size={mobile ? 16 : 14} style={{ color: hasBranchTree ? "var(--accent)" : "var(--text-dim)" }} />
          </button>
        )}
        <button
          ref={systemBtnRef}
          type="button"
          data-top-panel-button="system"
          onClick={() => handleSystemInfoToggle("system")}
          disabled={mobile && !showChat}
          title={translate("system.prompt")}
          aria-label={translate("system.prompt")}
          aria-pressed={activeTopPanel === "system"}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            width: iconOnly ? TOP_BAR_ICON_BUTTON_SIZE : undefined,
            height: "100%", padding: iconOnly ? 0 : "0 12px",
            background: activeTopPanel === "system" ? "var(--bg-selected)" : "none",
            border: "none",
            borderTop: activeTopPanel === "system" ? "2px solid var(--accent)" : "2px solid transparent",
            borderRight: "1px solid var(--border)",
            cursor: mobile && !showChat ? "not-allowed" : "pointer",
            color: activeTopPanel === "system" ? "var(--text)" : "var(--text-muted)",
            opacity: mobile && !showChat ? 0.45 : 1,
            fontSize: 11, whiteSpace: "nowrap",
          }}
          onMouseEnter={(event) => {
            if (mobile && !showChat) return;
            event.currentTarget.style.color = "var(--text)";
          }}
          onMouseLeave={(event) => {
            event.currentTarget.style.color = activeTopPanel === "system" ? "var(--text)" : "var(--text-muted)";
          }}
          data-mobile-toolbar-action={mobile ? "system" : undefined}
        >
          <UiIcon name="system" size={mobile ? 16 : 14} style={{ color: systemPrompt ? "var(--accent)" : "var(--text-dim)", flexShrink: 0 }} />
          {!iconOnly && <span>{translate("system.label")}</span>}
        </button>
        <button
          type="button"
          data-top-panel-button="tools"
          onClick={() => handleSystemInfoToggle("tools")}
          disabled={mobile && !showChat}
          title={translate("tools.title")}
          aria-label={translate("tools.title")}
          aria-pressed={activeTopPanel === "tools"}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            width: iconOnly ? TOP_BAR_ICON_BUTTON_SIZE : undefined,
            height: "100%", padding: iconOnly ? 0 : "0 12px",
            background: activeTopPanel === "tools" ? "var(--bg-selected)" : "none",
            border: "none",
            borderTop: activeTopPanel === "tools" ? "2px solid var(--accent)" : "2px solid transparent",
            borderRight: "1px solid var(--border)",
            cursor: mobile && !showChat ? "not-allowed" : "pointer",
            color: activeTopPanel === "tools" ? "var(--text)" : "var(--text-muted)",
            opacity: mobile && !showChat ? 0.45 : 1,
            fontSize: 11, whiteSpace: "nowrap",
          }}
          onMouseEnter={(event) => {
            if (mobile && !showChat) return;
            event.currentTarget.style.color = "var(--text)";
          }}
          onMouseLeave={(event) => {
            event.currentTarget.style.color = activeTopPanel === "tools" ? "var(--text)" : "var(--text-muted)";
          }}
          data-mobile-toolbar-action={mobile ? "tools" : undefined}
        >
          <UiIcon name="tools" size={mobile ? 16 : 14} style={{ color: systemTools?.some((tool) => tool.active) ? "var(--accent)" : "var(--text-dim)", flexShrink: 0 }} />
          {!iconOnly && <span>{translate("tools.label")}</span>}
        </button>
      </div>
    );
  }

  const renderSessionStatsButton = (mobile: boolean, { sessionStats, contextUsage }: ChatToolbarState) => {
    if (!mobile && (!showChat || (!sessionStats && !contextUsage))) return null;

    const tokens = sessionStats?.tokens;
    const cost = sessionStats?.cost ?? 0;
    const costText = formatCostShort(cost);

    let contextColor = "var(--text-muted)";
    let mobileContextText: string | null = null;
    if (contextUsage?.contextWindow) {
      const percent = contextUsage.percent;
      if (percent !== null && percent > 90) contextColor = "var(--danger)";
      else if (percent !== null && percent > 70) contextColor = "var(--warning)";
      mobileContextText = percent !== null ? `${percent.toFixed(0)}%` : null;
    }

    const tooltipParts: string[] = [];
    if (tokens) {
      tooltipParts.push(`${translate("session.input")}: ${tokens.input.toLocaleString(locale)}`);
      tooltipParts.push(`${translate("session.output")}: ${tokens.output.toLocaleString(locale)}`);
      tooltipParts.push(`${translate("session.cacheRead")}: ${tokens.cacheRead.toLocaleString(locale)}`);
      tooltipParts.push(`${translate("session.cacheWrite")}: ${tokens.cacheWrite.toLocaleString(locale)}`);
      if (cost > 0) tooltipParts.push(`${translate("session.cost")}: $${cost.toFixed(4)}`);
    }
    if (contextUsage?.contextWindow) {
      const percent = contextUsage.percent;
      tooltipParts.push(`${translate("session.context")}: ${percent !== null ? `${percent.toFixed(1)}%` : "?"} / ${contextUsage.contextWindow.toLocaleString(locale)}`);
    }
    const tooltip = tooltipParts.join("  |  ");
    const covered = mobile && isNarrowMobile && mobileToolbarMoreOpen;
    const hasMobileValues = Boolean(costText || mobileContextText);

    return (
      <div style={{ display: mobile ? "contents" : "flex", alignItems: "center", minWidth: 0 }}>
      <button
        type="button"
        data-top-panel-button="session"
        onClick={() => toggleTopPanel("session")}
        ref={sessionStatsButtonRef}
        disabled={!showChat || covered}
        tabIndex={covered ? -1 : undefined}
        title={tooltip || translate("session.title")}
        aria-label={translate("session.title")}
        aria-pressed={activeTopPanel === "session"}
        aria-hidden={covered ? true : undefined}
        className={mobile ? "mobile-session-stats" : "composer-session-stats"}
        aria-controls="workspace-usage-page"
        aria-expanded={activeTopPanel === "session"}
        data-mobile-toolbar-stats={mobile ? "true" : undefined}
        style={{
          marginLeft: 0,
          display: "flex", alignItems: "center", justifyContent: "flex-end",
          flex: mobile ? 1 : undefined,
          minWidth: 0,
          gap: mobile ? 5 : 8,
          paddingInline: mobile ? 3 : 6,
          height: mobile ? "100%" : 30,
          overflow: "hidden",
          visibility: covered ? "hidden" : "visible",
          pointerEvents: covered ? "none" : "auto",
          background: activeTopPanel === "session" ? "var(--bg-selected)" : "none",
          border: "none",
          borderTop: mobile ? (activeTopPanel === "session" ? "2px solid var(--accent)" : "2px solid transparent") : undefined,
          borderRadius: mobile ? undefined : 7,
          fontSize: mobile ? 11 : "var(--ui-caption)", color: "var(--text-muted)",
          whiteSpace: "nowrap", cursor: showChat ? "pointer" : "default",
          fontVariantNumeric: "tabular-nums",
        }}
        onMouseEnter={(event) => {
          if (showChat && !covered) event.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.color = activeTopPanel === "session" ? "var(--text)" : "var(--text-muted)";
        }}
      >
        {mobile ? (
          <>
            {costText && (
              <span className="mobile-session-stat-cost" style={{ color: "var(--text)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>
                {costText}
              </span>
            )}
            {mobileContextText && (
              <span style={{ color: contextColor, flexShrink: 0 }}>
                {mobileContextText}
              </span>
            )}
            {!hasMobileValues && showChat && (
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-dim)" }}>
                {translate("session.title")}
              </span>
            )}
          </>
        ) : (
          <>
            {costText && (
              <span className="composer-session-stat-cost" style={{ color: "var(--text)", fontWeight: 500, flexShrink: 0 }}>
                {costText}
              </span>
            )}

          </>
        )}
      </button>
      {!mobile && contextUsage && contextUsage.contextWindow > 0 && <ContextUsageIndicator usage={contextUsage}
        onClick={() => toggleTopPanel("session")} expanded={activeTopPanel === "session"} />}
      </div>
    );
  };

  // The desktop Debug action shares the group with the overview and panel launcher.
  const renderDebugButton = (mobile: boolean) => {
    if (!showChat) return null;
    const open = activeTopPanel === "debug";
    return (
      <button
        type="button"
        data-top-panel-button="debug"
        onClick={() => toggleTopPanel("debug", mobile)}
        title={translate("debug.title")}
        aria-label={translate("debug.title")}
        aria-pressed={open}
        style={mobile ? {
          display: "flex", alignItems: "center", justifyContent: "center",
          width: TOP_BAR_ICON_BUTTON_SIZE, height: "100%", padding: 0,
          background: open ? "var(--bg-selected)" : "none",
          border: "none",
          borderTop: open ? "2px solid var(--accent)" : "2px solid transparent",
          borderRight: "1px solid var(--border)",
          color: open ? "var(--accent)" : "var(--text-dim)",
          cursor: "pointer", flexShrink: 0,
        } : undefined}
        data-mobile-toolbar-action={mobile ? "debug" : undefined}
      >
        <UiIcon name="debug" size={18} />
      </button>
    );
  };

  const renderSessionOverview = (mobile: boolean) => <ToolbarStateView feed={toolbarFeed}>{({ branchActiveLeafId }) => <SessionOverview
    key={`${selectedSession?.id ?? "new"}:${selectedSession?.cwd ?? effectiveNewSessionCwd ?? ""}`}
    cwd={selectedSession?.cwd ?? effectiveNewSessionCwd}
    sessionId={selectedSession?.id ?? null} leafId={branchActiveLeafId}
    subagents={activeSessionFamily?.subagents ?? []} runningSessionIds={runningSessionIds}
    mobile={mobile} covered={mobile && isNarrowMobile && mobileToolbarMoreOpen} refreshKey={`${refreshKey}:${explorerRefreshKey}`} terminals={terminalTabs}
    onOpenView={view => {
      navigateWorkspace(view);
      requestAnimationFrame(() => focusIfLost(document, workspacePanelRef.current));
    }}
    onOpenFile={(path, diff) => handleOpenFile(path, getFileName(path), { sourceSessionId: selectedSession?.id ?? null, modeHint: diff ? "diff" : undefined })}
    onOpenTerminal={id => { setExpandedPane("file"); setActiveFileTabId(id); setRightPanelOpen(true); if (isMobile) setSidebarOpen(false); }}
    onOpenSubagents={() => {
      if (!activeSessionFamily) return;
      const id = `subagents:${activeSessionFamily.root.id}`;
      setFileTabs(tabs => tabs.some(tab => tab.id === id) ? tabs : [...tabs, {
        id, label: translate("agentSummary.title"), filePath: "", kind: "subagents", sourceSessionId: activeSessionFamily.root.id,
      }]);
      selectPanelTab(id);
      requestAnimationFrame(() => filePanelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true }));
    }}
  />}</ToolbarStateView>;

  const workspaceNavigationControls = (
    <>
      {!isMobile && !desktopSettings && !sidebarOpen && <button type="button" className="workspace-new-session" data-collapsed-new-chat=""
        title={`${translate("sidebar.newChat")} (${isMac ? "⌃⌥N" : "Ctrl+Alt+N"})`} aria-label={translate("sidebar.newChat")}
        onClick={(event) => {
          dismissSidebarPeek();
          if (activeCwd) sidebarControlRef.current?.startNewSessionIn({ cwd: activeCwd });
          else sidebarControlRef.current?.openFolderForNewSession((target) => sidebarControlRef.current?.startNewSessionIn(target), event.currentTarget);
        }}><ComposeIcon size={16} /></button>}
      {isMobile || desktopSettings ? <button
        type="button"
        onClick={handleSidebarToggle}
        className="workspace-sidebar-toggle"
        aria-controls="session-sidebar"
        aria-expanded={sidebarVisible}
        title={sidebarVisible ? translate("sidebar.hide") : translate("sidebar.show")}
        aria-label={sidebarVisible ? translate("sidebar.hide") : translate("sidebar.show")}
        style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          width: TOP_BAR_ICON_BUTTON_SIZE, height: TOP_BAR_ICON_BUTTON_SIZE, padding: 0,
          background: "none", border: "none", borderRight: "1px solid var(--border)",
          color: "var(--text-muted)", cursor: "pointer", flexShrink: 0,
        }}
        onMouseEnter={(e) => { e.currentTarget.style.color = "var(--text)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-muted)"; }}
      >
        <SidebarToggleIcon size={18} open={sidebarVisible} />
      </button> : <span className="workspace-title-folder" aria-hidden="true"><UiIcon name="folder" size={18} /></span>}
    </>
  );

  const renderMainFileToggle = (mobile: boolean) => {
    const covered = mobile && isNarrowMobile && mobileToolbarMoreOpen;
    return <PanelTabSwitcher tabs={panelTabs} activeId={activeFileTabId} mobile={mobile} covered={covered}
      onSelect={selectPanelTab} onNew={openPanelLauncher} onClose={handleCloseFileTab} onCloseTabs={handleCloseTabs} />;
  };

  // On a phone the minimap opens a full-screen list, next to the file panel toggle.
  const renderMinimapToggle = (mobile: boolean) => {
    if (!mobile) return null;
    const covered = isNarrowMobile && mobileToolbarMoreOpen;
    const unavailable = !showChat || !hasTurns;
    const disabled = covered || unavailable;
    return (
      <button
        type="button"
        onClick={handleMinimapToggle}
        disabled={disabled}
        tabIndex={covered ? -1 : undefined}
        aria-controls="chat-minimap-panel"
        aria-expanded={mobileMinimapOpen}
        aria-hidden={covered ? true : undefined}
        title={translate("chatMinimap.open")}
        aria-label={translate("chatMinimap.open")}
        data-mobile-toolbar-minimap="true"
        style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          width: TOP_BAR_ICON_BUTTON_SIZE, height: TOP_BAR_ICON_BUTTON_SIZE, padding: 0,
          visibility: covered ? "hidden" : "visible",
          pointerEvents: covered ? "none" : "auto",
          background: mobileMinimapOpen ? "var(--bg-selected)" : "none",
          border: "none", borderLeft: "1px solid var(--border)",
          color: unavailable ? "var(--text-dim)" : mobileMinimapOpen ? "var(--text)" : "var(--text-muted)",
          opacity: unavailable ? 0.45 : 1,
          cursor: disabled ? "not-allowed" : "pointer", flexShrink: 0,
        }}
        onMouseEnter={(event) => {
          if (!disabled) event.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.color = unavailable ? "var(--text-dim)" : mobileMinimapOpen ? "var(--text)" : "var(--text-muted)";
        }}
      >
        <UiIcon name="list" size={16} />
      </button>
    );
  };

  return (
    <OpenSessionContext.Provider value={openSessionInPage}>
    {!expandedFileVisible && !(isMobile && fileWorkspaceOpen) && (
      <a className="workspace-skip-link" href="#workspace-conversation-content" onClick={(event) => {
        event.preventDefault();
        if (isMobile && sidebarVisible) closeSidebar();
        workspaceContentRef.current?.focus({ preventScroll: true });
      }}>
        {translate("navigation.skipToContent")}
      </a>
    )}
    <div className="clipboard-notice-region" role="status" aria-live="polite">
      {clipboardFailed && <div className="clipboard-notice">{translate("i18n.copyFailed")}</div>}
    </div>
    <style>{`
      @media (max-width: 640px) {
        .sidebar-overlay-backdrop.sidebar-mobile-pending {
          opacity: 0 !important;
          pointer-events: none !important;
        }
        .sidebar-container.sidebar-mobile-pending.sidebar-open {
          transform: translateX(calc(-100% - env(safe-area-inset-left)));
          box-shadow: none;
        }
      }
    `}</style>
    <div className={`workspace-shell${isWorkbenchDesktop ? " is-files-docked" : ""}`} style={{
      display: "flex",
      width: "100%",
      height: "var(--app-viewport-height, 100dvh)",
      paddingLeft: "env(safe-area-inset-left)",
      paddingRight: "env(safe-area-inset-right)",
      overflow: "hidden",
      background: "var(--bg)",
    }}>
      {!isMobile && settingsNavigation}
      <div className="workspace-frame">
      {/* Mobile overlay backdrop */}
      <div
        className={`sidebar-overlay-backdrop${mobileSidebarReady ? "" : " sidebar-mobile-pending"}`}
        onClick={closeSidebar}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 199,
          background: "rgba(0,0,0,0.4)",
          opacity: sidebarOpen ? 1 : 0,
          pointerEvents: sidebarOpen ? "auto" : "none",
          transition: "opacity 0.25s ease",
        }}
      />

      {/* Left sidebar */}
      <div
        ref={sidebarResizer.panelRef}
        id="session-sidebar"
        inert={!isMobile && sidebarHidden}
        data-sidebar-peek={sidebarPeek.open ? "" : undefined}
        onPointerEnter={sidebarPeek.cancel}
        onPointerLeave={sidebarPeek.scheduleHide}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) sidebarPeek.scheduleHide(); }}
        className={`sidebar-container${sidebarVisible ? " sidebar-open" : " sidebar-closed"}${sidebarAtRest && sidebarHidden ? " sidebar-settled" : ""}${sidebarMotionPhase ? " is-sidebar-toggling" : ""}${sidebarPeek.open ? " is-peeking" : ""}${mobileSidebarReady ? "" : " sidebar-mobile-pending"}${sidebarResizer.isResizing ? " sidebar-resizing" : ""}`}
        style={{
          "--sidebar-width": `${sidebarResizer.width}px`,
          background: "var(--bg-panel)",
          borderRight: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          flexShrink: 0,
          paddingTop: "env(safe-area-inset-top)",
          paddingBottom: "env(safe-area-inset-bottom)",
          zIndex: sidebarPeek.open ? 230 : 200,
        } as React.CSSProperties}
      >
        {sidebarContent}
      </div>
      {!isMobile && sidebarVisible && (
        <div
          {...sidebarResizer.separatorProps}
          onDoubleClick={handleSidebarToggle}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault(); handleSidebarToggle();
            } else sidebarResizer.separatorProps.onKeyDown(event);
          }}
          aria-controls="session-sidebar"
          className={`panel-resize-handle sidebar-resize-handle${sidebarResizer.isResizing ? " is-resizing" : ""}`}
          data-resize-handle="sidebar"
          title={`${translate("sidebar.resizeAndCollapseHint")} (${isMac ? "⌘B" : "Ctrl+B"})`}
        />
      )}
      {/* Settings has its own sidebar toggle beside the category navigation. */}
      {!isMobile && !desktopSettings && !sidebarVisible && <button ref={sidebarRestoreRef} type="button" className="sidebar-edge-restore"
        data-sidebar-restore="" aria-label={translate("sidebar.show")}
        title={`${translate("sidebar.show")} (${isMac ? "⌘B" : "Ctrl+B"})`} aria-controls="session-sidebar" aria-expanded={false}
        onClick={handleSidebarToggle} />}

      <div className={`workspace-main${inlineSettingsActions ? " has-settings-navigation" : ""}${isWorkbenchDesktop ? " has-unified-header" : ""}${fileWorkspaceOpen ? " is-files-open" : ""}${rightPanelReadingExpanded ? " is-focused-workspace" : ""}${expandedFileVisible ? " is-file-focused" : ""}${expandedConversationVisible ? " is-conversation-focused" : ""}${rightPanelResizer.isResizing ? " is-panel-resizing" : ""}`}
        style={{ "--right-panel-width": `${rightPanelResizer.width}px` } as React.CSSProperties}>
      {isWorkbenchDesktop && !inlineSettingsActions && <div className="workspace-unified-bar" aria-hidden="true" />}

      {/* Center: chat */}
      <div className="workspace-conversation" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}>
        {/* Conversation title and mobile drawer toggle */}
        {!inlineSettingsActions && <div ref={topBarRef} className="workspace-chat-header top-bar-actions" style={{ flexShrink: 0, background: "var(--bg-panel)" }}>
        <div style={{ display: "flex", alignItems: "center", position: "relative", borderBottom: "1px solid var(--border)", height: "calc(var(--top-bar-height) + env(safe-area-inset-top))", paddingTop: "env(safe-area-inset-top)" }}>
          {workspaceNavigationControls}
          {!isMobile && headerProject}
          {currentView === "settings" ? <div className="workspace-location workspace-settings-location" data-view="settings">
            <button type="button" className="workspace-context-tab workspace-settings-heading"
              disabled={!canFocusWorkspace}
              aria-label={translate("files.showWorkspace", { view: translate("common.settings") })}
              aria-controls="workspace-conversation-content"
              aria-pressed={canFocusWorkspace ? expandedConversationVisible : undefined}
              onClick={() => { setRightPanelExpanded(true); setExpandedPane("conversation"); }}>
              {translate("common.settings")}
            </button>
          </div> : <button type="button" className="workspace-location workspace-context-tab" data-view={currentView}
            disabled={!canFocusWorkspace}
            aria-label={translate("files.showWorkspace", { view: translate(WORKSPACE_VIEW_LABELS[currentView]) })}
            aria-controls="workspace-conversation-content"
            aria-pressed={canFocusWorkspace ? expandedConversationVisible : undefined}
            onClick={() => { setRightPanelExpanded(true); setExpandedPane("conversation"); }}>
            <span>{workspaceLocation}</span>
            {headerSession && <strong dir="auto" title={fullHeaderTitle}>{headerTitle}{headerTitle !== fullHeaderTitle && "…"}</strong>}
            {!selectedSession && currentView === "chat" && <strong>{translate("navigation.chat")}</strong>}
          </button>}
          {currentView === "chat" && selectedSession?.relation?.kind === "side" && activeSessionFamily && <button type="button"
            className="workspace-return-session workspace-return-main" onClick={() => handleSelectSession(activeSessionFamily.root)}
            title={translate("sideChat.backToMain")} aria-label={translate("sideChat.backToMain")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6-6 6 6 6M4 12h16" /></svg>
            <span>{translate("sideChat.backToMain")}</span>
          </button>}
          {isMobile && (
            <div
              ref={mobileToolbarRef}
              data-mobile-toolbar="true"
              style={{
                position: "relative",
                display: "flex",
                alignItems: "stretch",
                flex: 1,
                minWidth: 0,
                height: "100%",
              }}
            >
              {currentView !== "chat" && <span className="workspace-mobile-location"><span>{workspaceLocation}</span></span>}
              {isNarrowMobile && currentView === "chat" && renderAgentsButton(true)}
              {isNarrowMobile && currentView === "chat" && (
                <button
                  type="button"
                  onClick={handleMobileToolbarMoreToggle}
                  title={moreControlsLabel}
                  aria-label={moreControlsLabel}
                  aria-controls="mobile-toolbar-actions"
                  aria-expanded={mobileToolbarMoreOpen}
                  data-mobile-toolbar-more="true"
                  style={{
                    position: "relative",
                    zIndex: mobileToolbarMoreOpen ? 21 : undefined,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    width: TOP_BAR_ICON_BUTTON_SIZE, height: TOP_BAR_ICON_BUTTON_SIZE, padding: 0,
                    background: mobileToolbarMoreOpen ? "var(--bg-selected)" : "none",
                    border: "none", borderRight: "1px solid var(--border)",
                    color: mobileToolbarMoreOpen ? "var(--text)" : "var(--text-muted)",
                    cursor: "pointer", flexShrink: 0,
                  }}
                >
                  {mobileToolbarMoreOpen ? (
                    <UiIcon name="close" size={16} />
                  ) : (
                    <UiIcon name="more" size={17} />
                  )}
                </button>
              )}
              {!isNarrowMobile && currentView === "chat" && renderChatToolbarActions(true)}
              {!isNarrowMobile && currentView === "chat" && renderDebugButton(true)}
              {(!isNarrowMobile || !mobileToolbarMoreOpen) && headerProject}
              {currentView === "chat" && <ToolbarStateView feed={toolbarFeed}>{(state) => renderSessionStatsButton(true, state)}</ToolbarStateView>}
              {currentView === "chat" && renderSessionOverview(true)}
              {currentView === "chat" && renderMinimapToggle(true)}
              {renderMainFileToggle(true)}
              {isNarrowMobile && currentView === "chat" && mobileToolbarMoreOpen && (
                <div
                  id="mobile-toolbar-actions"
                  role="toolbar"
                  aria-label={translate("chat.moreControls")}
                  data-mobile-toolbar-actions="true"
                  style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    bottom: 0,
                    // Right of the Agents and More buttons, which stay in place.
                    left: `calc(2 * ${TOP_BAR_ICON_BUTTON_SIZE})`,
                    zIndex: 20,
                    display: "flex",
                    alignItems: "stretch",
                    // More buttons than a 320px phone fits (the Debug button made seven): scroll, never clip.
                    overflowX: "auto",
                    overflowY: "hidden",
                    scrollbarWidth: "none",
                    background: "color-mix(in srgb, var(--bg-panel) 94%, var(--bg))",
                    boxShadow: "4px 0 18px rgba(0,0,0,0.12)",
                    backdropFilter: "blur(10px)",
                  }}
                >
                  {renderChatToolbarActions(true)}
                  {renderDebugButton(true)}
                </div>
              )}
            </div>
          )}
          {!isMobile && (
            <>
              {renderProjectTrustWarning(false)}
              <div className="workspace-header-actions">
                {currentView === "chat" && selectedSession && <button type="button" className="workspace-title-action"
                  data-state={autoNameStatus.kind} aria-busy={autoNameStatus.kind === "naming"}
                  onClick={() => void handleAutoName()} disabled={selectedSession.transient || autoNameStatus.kind === "naming" || !(hasUserMessages || selectedSession.messageCount > 0)}
                  title={autoNameStatus.kind === "error" ? autoNameStatus.message : translate("title.generateSession")}>
                  <UiIcon size={18}
                    name={autoNameStatus.kind === "naming" ? "spinner" : autoNameStatus.kind === "success" ? "check" : autoNameStatus.kind === "error" ? "error" : "spark"}
                    className={autoNameStatus.kind === "naming" ? "animate-spin motion-reduce:animate-none" : undefined} />
                  <span>{translate(autoNameStatus.kind === "naming" ? "title.generating" : autoNameStatus.kind === "success" ? "title.updated" : autoNameStatus.kind === "error" ? "title.failed" : "title.generate")}</span>
                </button>}
                {currentView === "chat" && renderDebugButton(false)}
                {(currentView === "chat" || selectedSession) && renderSessionOverview(false)}
                {renderMainFileToggle(false)}
              </div>
            </>
          )}
        </div>
        {isMobile && renderProjectTrustWarning(true)}
        </div>}

        {currentView === "chat" && agentStripMembers && activeSessionFamily && selectedSession && activeTopPanel !== "agents" && (
          <AgentMiniStrip
            rootSession={activeSessionFamily.root}
            members={agentStripMembers}
            selectedSessionId={selectedSession.id}
            runningSessionIds={runningSessionIds}
            onSelectSession={handleSelectSession}
            locked={agentStripLocked}
            onToggleLock={handleToggleAgentStripLock}
          />
        )}

        {/* Embedded views share the conversation workspace. */}
        <div ref={workspaceContentRef} id="workspace-conversation-content" role="main" tabIndex={-1} className="workspace-content" inert={expandedFileVisible} aria-hidden={expandedFileVisible || undefined} style={{ flex: 1, overflow: "hidden", position: "relative" }}>
          {/* Keep the current view visible while the first settings chunk loads. */}
          <Suspense fallback={null}>
            {settingsSection && (
              <SettingsPanel embedded
                workspaceExitRef={settingsExitRef}
                returnSessionTitle={showChat ? (selectedSession ? sessionDisplayTitle(selectedSession) : translate("navigation.chat")) : undefined}
                workspaceActions={inlineSettingsActions && (
                  <div ref={topBarRef} className="settings-workspace-actions">
                    {workspaceNavigationControls}
                    {renderProjectTrustWarning(false)}
                    {selectedSession && renderSessionOverview(false)}
                    {renderMainFileToggle(false)}
                  </div>
                )}
                cwd={projectTrustCwd}
                sessionId={selectedSession?.id ?? null}
                initialSection={settingsSection}
                modelsTarget={settingsModelsTarget}
                openAtHome={settingsOpenAtHome}
                archivedCount={archiveSnapshot.loaded && !archiveSnapshot.error ? archiveSnapshot.entries.length : null}
                onOpenArchive={openArchiveWorkspace}
                quoteSelectionEnabled={quoteSelectionEnabled}
                onQuoteSelectionChange={handleQuoteSelectionChange}
                onClose={closeSettings}
                onSessionReloaded={handleSettingsReload}
                projectTrust={projectTrust}
                onOpenTrustDialog={openProjectTrustDialog}
                onProjectTrustChanged={handleProjectTrustChanged}
              />
            )}
          </Suspense>
          {activeTopPanel && !settingsSection && <section className="workspace-page" ref={workspacePanelRef} tabIndex={-1}
            id={activeTopPanel === "session" ? "workspace-usage-page" : undefined}
            data-theme={activeTopPanel === "history" ? "dark" : undefined}
            data-workspace-page={activeTopPanel} aria-label={translate(activeTopPanel === "agents" ? "collaboration.title" : WORKSPACE_VIEW_LABELS[activeTopPanel])}>
            {activeTopPanel !== "debug" && <header className="workspace-page-header">
              <div><h1>{translate(activeTopPanel === "agents" ? "collaboration.title" : WORKSPACE_VIEW_LABELS[activeTopPanel])}</h1>
                <p>{activeTopPanel === "archive" ? translate("archive.subtitle") : selectedSession ? sessionDisplayTitle(selectedSession) : activeCwdName}</p>
              </div>
              {activeTopPanel === "history" && selectedSession && <>
                <button type="button" className="workspace-page-back" onClick={() => setHistoryRefreshKey((key) => key + 1)}>{translate("i18n.refresh")}</button>
                <SessionExportButton key={selectedSession.id} sessionId={selectedSession.id} />
              </>}
              {workspaceBackButton}
            </header>}
            <div className="workspace-page-content">
              {activeTopPanel === "archive" && <ArchiveView snapshot={archiveSnapshot} projectKey={archiveProjectKey}
                onProjectChange={setArchiveProjectKey} onSelectSession={handleSelectSession}
                onRestore={(sessionId) => sidebarControlRef.current?.restoreArchivedSession(sessionId) ?? Promise.resolve(false)}
                onDelete={(sessionId) => sidebarControlRef.current?.deleteArchivedSession(sessionId) ?? Promise.resolve(false)}
                onDeleteMany={(sessionIds) => sidebarControlRef.current?.deleteArchivedSessions(sessionIds) ?? Promise.resolve(false)}
                onRefresh={() => { void sidebarControlRef.current?.refreshArchive(); }} />}
              {activeTopPanel === "history" && selectedSession && <SessionHistoryViewer key={`${selectedSession.id}:${historyRefreshKey}`}
                sessionId={selectedSession.id} />}
              {activeTopPanel === "branches" && <ToolbarStateView feed={toolbarFeed}>{({ branchTree, branchLabels, branchActiveLeafId, branchSwitchLocked }) => (
                <BranchNavigator embedded tree={branchTree} labels={branchLabels} activeLeafId={branchActiveLeafId}
                onLeafChange={handleBranchLeafChange} locked={branchSwitchLocked} hasSession={Boolean(selectedSession)} />
              )}</ToolbarStateView>}
              {activeTopPanel === "agents" && activeSessionFamily && selectedSession && (
                <AgentSessionPanel
                  key={activeSessionFamily.root.id}
                  rootSession={activeSessionFamily.root}
                  subagents={activeSessionFamily.subagents}
                  selectedSessionId={selectedSession.id}
                  runningSessionIds={runningSessionIds}
                  // A pick closes the switcher, so the strip (where it shows) takes over at once.
                  onSelectSession={(session) => {
                    setActiveTopPanel(null);
                    handleSelectAgent(session);
                    requestAnimationFrame(() => focusIfLost(document, agentsButtonRef.current));
                  }}
                  openSubagentTabIds={openSubagentTabIds}
                  onToggleSubagentTab={handleToggleSubagentTab}
                  onNewSideChat={() => handleNewSideChat(activeSessionFamily.root.id)}
                  onDeleteSession={(sessionId) => handleDeleteFamilyMember(sessionId, activeSessionFamily.root)}
                />
              )}
              {activeTopPanel === "system" && (
                <SystemPromptPanel
                  cwd={selectedSession?.cwd ?? effectiveNewSessionCwd}
                  loading={systemInfoLoading}
                  onOpenFile={(filePath) => {
                    setActiveTopPanel(null);
                    handleOpenLinkedFile(filePath);
                  }}
                  prompt={systemPrompt}
                  translate={translate}
                />
              )}
              {activeTopPanel === "tools" && (
                <ToolDefinitionsPanel
                  loading={systemInfoLoading}
                  tools={systemTools}
                  translate={translate}
                />
              )}
              {activeTopPanel === "session" && (
                <ToolbarStateView feed={toolbarFeed}>{({ sessionStats, contextUsage }) => <SessionInfoPanel
                  sessionStats={sessionStats}
                  contextUsage={contextUsage}
                  selectedSession={selectedSession}
                  sessionCatalog={sessionCatalog}
                  locale={locale}
                  translate={translate}
                  isMobile={isMobile}
                  copiedSessionField={copiedSessionField}
                  onCopySessionField={handleCopySessionField}
                  onSelectSession={handleSelectSession}
                />}</ToolbarStateView>
              )}
              {activeTopPanel === "debug" && (
                <DebugPanelBoundary fallback={translate("debug.failed")} backButton={workspaceBackButton}>
                  <DebugPanel
                    sessionTitle={selectedSession ? sessionDisplayTitle(selectedSession) : null}
                    backButton={workspaceBackButton}
                    readerRef={debugSnapshotReaderRef}
                    selectedSessionId={selectedSession?.id ?? null}
                    sessions={sessionsWithSelection}
                  />
                </DebugPanelBoundary>
              )}
            </div>
          </section>}
          <div {...sessionSwipe} className={"workspace-chat-view" + (activeTopPanel || settingsSection ? " is-covered" : "")}
            inert={Boolean(activeTopPanel || settingsSection)} aria-hidden={activeTopPanel || settingsSection ? true : undefined}>
          {homeOpen ? (
            <HomeView
              sessions={removedProjects === null ? [] : homeSessions}
              removedProjects={removedProjects ?? undefined}
              runningSessionIds={runningSessionIds}
              awaitingInputSessionIds={sessionActivity.awaiting}
              unreadSessionIds={sessionActivity.unread}
              subagentsActiveSessionIds={sessionActivity.subagentsActive}
              projectAliases={homeProjectAliases}
              currentProjectKey={homeProject?.key}
              currentProjectName={homeProject?.alias ?? (activeCwd ? homeProjectAliases.get(activeCwd) : undefined)}
              cwd={activeCwd}
              onSelectSession={handleSelectSession}
              onNewSession={() => {
                if (activeCwd) sidebarControlRef.current?.startNewSessionIn({ cwd: activeCwd });
                else sidebarControlRef.current?.openFolderForNewSession((target) => sidebarControlRef.current?.startNewSessionIn(target), null);
              }}
              onOpenProject={() => sidebarControlRef.current?.openFolderForNewSession((target) => sidebarControlRef.current?.startNewSessionIn(target), null)}
            />
          ) : showChat ? (
            <ChatWindow
              key={sessionKey}
              session={selectedSession}
              searchTarget={searchTarget?.sessionId === selectedSession?.id ? searchTarget : null}
              onSearchTargetHandled={handleSearchTargetHandled}
              initialScrollPosition={initialScrollPosition}
              onScrollPositionChange={handleSessionScrollPositionChange}
              sessionRunning={Boolean(selectedSession && runningSessionIds.has(selectedSession.id))}
              newSessionCwd={effectiveNewSessionCwd}
              newSessionDraftKey={newSessionDraftKey}
              projectKey={chatProjectKey}
              newSessionContextBar={newSessionContextBar}
              newSessionProjectName={newSessionProjectName}
              onChooseNewSessionProject={(opener) => newSessionContextBarRef.current?.openProjectMenu(opener)}
              initialNewSessionChoices={selectedSession === null ? carriedNewSessionChoices : null}
              onNewSessionChoicesChange={handleNewSessionChoicesChange}
              onAgentEnd={handleAgentEnd}
              onSessionEnded={handleSessionEnded}
              onToolEnd={handleToolEnd}
              onAttentionNeeded={handleAttentionNeeded}
              onSessionCreated={handleSessionCreated}
              onSessionForked={handleSessionForked}
              onMissingFolderLinked={handleMissingFolderLinked}
              onSideSession={handleSideSession}
              mobileMinimapOpen={mobileMinimapOpen}
              onMobileMinimapClose={closeMobileMinimap}
              modelsRefreshKey={modelsRefreshKey}
              chatInputRef={chatInputRef}
              onToolbarFeed={handleToolbarFeed}
              onLongLivedUiFeed={setLongLivedUiFeed}
              onSessionStatsPanelOpen={openSessionStatsPanel}
              sessionStatsControl={!isMobile ? <ToolbarStateView feed={toolbarFeed}>{(state) => renderSessionStatsButton(false, state)}</ToolbarStateView> : undefined}
              onOpenSettings={openSettingsSection}
              onOpenFile={handleOpenLinkedFile}
              onFilesUploaded={handleExplorerRefresh}
              onOpenSubagent={handleViewSubagent}
              quoteSelectionEnabled={quoteSelectionEnabled}
              soundEnabled={soundEnabled}
              onSoundToggle={onSoundToggle}
              playDoneSound={playDoneSound}
              unlockAudio={unlockAudio}
              holdAudio={holdAudio}
            />
          ) : initialCwdStatus === "validating" ? (
            <div
              role="status"
              style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 24, color: "var(--text-muted)", textAlign: "center" }}
            >
               <div style={{ fontSize: 14, color: "var(--text)" }}>{translate("workspace.opening")}</div>
              <div style={{ maxWidth: "min(720px, 100%)", overflowWrap: "anywhere", fontFamily: "var(--font-mono)", fontSize: 12 }}>
                {initialNavigation.requestedCwd}
              </div>
            </div>
          ) : initialCwdStatus === "error" ? (
            <div
              role="alert"
              style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 24, color: "var(--text-muted)", textAlign: "center" }}
            >
               <div style={{ fontSize: 14, color: "var(--danger)" }}>{translate("workspace.unable")}</div>
              <div style={{ maxWidth: "min(720px, 100%)", overflowWrap: "anywhere", fontFamily: "var(--font-mono)", fontSize: 12 }}>
                {initialNavigation.requestedCwd}
              </div>
              <div style={{ maxWidth: 720, fontSize: 12 }}>{initialCwdError}</div>
              {/* A way out without the sidebar (closed at phone width): as
                  for a linked session that is gone, the project the sidebar
                  adopts next opens a fresh composer (#1879). */}
              <button
                type="button"
                onClick={() => {
                  if (initialNavigation.requestedCwd) forgetRequestedCwd(initialNavigation.requestedCwd, router);
                  skipWorkspaceRestoreRef.current = true;
                  setInitialNavigation((navigation) => ({ ...navigation, requestedCwd: null }));
                  setInitialCwdError(null);
                  setInitialCwdStatus("idle");
                }}
                style={{
                  marginTop: 4,
                  padding: "6px 12px",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  background: "transparent",
                  color: "var(--text)",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {translate("workspace.startNewSession")}
              </button>
            </div>
          ) : showPlaceholder ? (
            activeCwd ? (
              <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: 15 }}>
                 {translate("workspace.selectSession")}
              </div>
            ) : (
              <div className="project-onboarding-page">
                <GetStarted
                  project={{
                    kind: "choose",
                    onStarterProject: handleStarterProject,
                    onEmptyProject: handleEmptyProject,
                    onOpenFolder: handleOpenFolderProject,
                  }}
                  model={noModelsAvailable ? "pending" : "hidden"}
                />
              </div>
            )
          ) : null}
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className={`right-panel-overlay-backdrop${fileWorkspaceOpen ? " is-open" : ""}`}
        onClick={handleRightPanelClose}
      />
      {fileWorkspaceOpen && !rightPanelReadingExpanded && (
        <div
          {...rightPanelResizer.separatorProps}
          aria-controls="file-panel"
          className={`panel-resize-handle right-panel-resize-handle${rightPanelResizer.isResizing || fileTreeResizer.isResizing ? " is-resizing" : ""}`}
          data-resize-handle="right-panel"
          title={`${translate("layout.resizeFilePanel")}: ${translate("layout.resizeHint")}`}
        />
      )}

      {/* Right panel: file viewer — always mounted, width animated via CSS */}
      <div
        ref={attachFilePanel}
        id="file-panel"
        className={`right-panel-container${fileWorkspaceOpen ? " right-panel-open" : " right-panel-closed"}${rightPanelReadingExpanded ? " right-panel-reading-expanded" : ""}${effectiveFileTreeHidden ? " is-tree-collapsed" : ""}${filePickerActive ? " is-file-picker" : ""}${rightPanelResizer.isResizing || fileTreeResizer.isResizing ? " right-panel-resizing" : ""}`}
        style={{
          "--workbench-tree-width": `${fileTreeResizer.width}px`,
          display: "flex",
          flexDirection: "column",
          borderLeft: "1px solid var(--border)",
          background: "var(--bg)",
        } as React.CSSProperties}
      >
        {/* Right panel tab bar */}
        <div className="file-panel-header" style={{
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
          height: "calc(var(--top-bar-height) + env(safe-area-inset-top))",
          paddingTop: "env(safe-area-inset-top)",
          background: "var(--bg-panel)",
          borderBottom: "1px solid var(--border)",
        }}>
          <div style={{ flex: 1, overflow: "hidden" }}>
            <TabBar
              tabs={panelLauncherActive ? [...panelTabs, { id: PANEL_LAUNCHER_ID, label: translate("panel.newTab"), filePath: "", kind: "launcher" }] : panelTabs}
              activeTabId={expandedConversationVisible ? "" : activeFileTabId ?? PANEL_LAUNCHER_ID}
              onSelectTab={selectPanelTab}
              onCloseTabs={handleCloseTabs}
              onCloseTab={tabId => {
                if (tabId === PANEL_LAUNCHER_ID) {
                  if (panelTabs.length) selectPanelTab(panelTabs.at(-1)!.id);
                  else handleRightPanelClose();
                } else handleCloseFileTab(tabId);
              }}
              onOpenTools={panelLauncherActive ? undefined : openPanelLauncher}
              onReorderTab={(source, target, after) => setPanelTabOrder(movePanelTab(panelTabs.map((tab) => tab.id), source, target, after))}
            />
          </div>
          {isWorkbenchDesktop && fileTreeApplicable && !expandedConversationVisible && <>
            <button ref={fileTreeToggleRef} type="button" className="file-tree-toggle"
              onClick={() => setDirectoryVisible(fileTreeHidden)}
              aria-controls="workbench-file-tree" aria-expanded={!fileTreeHidden}
              title={translate(fileTreeHidden ? "files.showDirectory" : "files.hideDirectory")}
              aria-label={translate(fileTreeHidden ? "files.showDirectory" : "files.hideDirectory")}>
              <FolderIcon size={18} open={!fileTreeHidden} />
              {translate("files.directoryTab")}
            </button>
            <span className="file-panel-divider" aria-hidden="true" />
          </>}
          {isWorkbenchDesktop && <button
            type="button"
            className="right-panel-header-button file-panel-expand-button"
            onClick={handleRightPanelExpandToggle}
            aria-controls="file-panel"
            aria-pressed={rightPanelReadingExpanded}
            title={translate(rightPanelReadingExpanded ? "files.restorePanelWidth" : "files.expandPanel")}
            aria-label={translate(rightPanelReadingExpanded ? "files.restorePanelWidth" : "files.expandPanel")}
          >
            <UiIcon name={rightPanelReadingExpanded ? "compact" : "expand"} size={18} />
          </button>}
          {isMobile && panelTabs.length > 0 && <PanelTabSwitcher tabs={panelTabs} activeId={activeFileTabId}
            mobile covered={false} onSelect={selectPanelTab} onNew={openPanelLauncher} onClose={handleCloseFileTab} onCloseTabs={handleCloseTabs} />}
          <button
            type="button"
            onClick={handleRightPanelClose}
            className="file-panel-close-button"
            aria-controls="file-panel"
            aria-expanded={fileWorkspaceOpen}
            title={translate("files.hidePanel")}
            aria-label={translate("files.hidePanel")}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: TOP_BAR_ICON_BUTTON_SIZE, height: TOP_BAR_ICON_BUTTON_SIZE, padding: 0,
              background: "transparent", border: "none", borderRadius: 8,
              color: "var(--text-muted)", cursor: "pointer", flexShrink: 0, transition: "color 0.12s, background 0.12s",
            }}
          >
            <UiIcon name="panel" size={18} />
          </button>
        </div>

        <div className="workbench-files-body" inert={expandedConversationVisible} aria-hidden={expandedConversationVisible || undefined}>
        {/* Keep recent viewers mounted; hidden viewers pause watches and selection listeners. */}
        <div ref={filePreviewRef} className="workbench-file-preview" style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden", paddingBottom: "env(safe-area-inset-bottom)" }}>
          {mountedFileTabs.map((tab) => {
            const isActive = tab.id === activeFileTabId;
            const activeAndOpen = fileWorkspaceOpen && !expandedConversationVisible && isActive;
            return <div key={`${fileWorkspaceGeneration}:${tab.id}:${tab.viewerRevision ?? 0}`} hidden={!isActive} style={{ width: "100%", height: "100%" }}>
            <FileViewer
              key={`${fileWorkspaceGeneration}:${tab.id}:${tab.viewerRevision ?? 0}`}
              filePath={tab.filePath}
              cwd={activeCwd ?? undefined}
              sourceSessionId={tab.sourceSessionId}
              gitRefreshKey={explorerRefreshKey}
              initialDisplayMode={tab.initialDisplayMode}
              initialPage={tab.page}
              initialLines={tab.lines}
              initialState={tab.viewerState}
              watchEnabled={activeAndOpen}
              onStateChange={(viewerState) => handleFileViewerStateChange(
                fileWorkspaceGeneration,
                tab.id,
                tab.viewerRevision ?? 0,
                viewerState,
              )}
              onMentionLines={activeAndOpen ? handleFileLineMention : undefined}
              onAtMention={handleAtMention}
              quoteActions={activeAndOpen ? fileQuoteActions : undefined}
              onOpenFile={(filePath, target) => handleOpenFile(
                filePath,
                getFileName(filePath),
                { sourceSessionId: tab.sourceSessionId, target },
              )}
              onOpenDiffFile={(targetPath) => handleOpenFile(
                targetPath,
                getFileName(targetPath),
                { modeHint: "diff", sourceSessionId: tab.sourceSessionId },
              )}
            />

            </div>;
          })}
          {panelLauncherActive ? <PanelToolLauncher key={`${selectedSession?.id ?? "new"}:${activeCwd ?? ""}`}
            cwd={selectedSession?.cwd ?? effectiveNewSessionCwd ?? activeCwd} sideDisabled={sideToolDisabled}
            isMac={isMac} onOpen={openPanelTool} />
          : activeFileTab?.kind === "subagents" ? <SubagentList subagents={subagentListFamily?.subagents ?? []}
              runningSessionIds={runningSessionIds} sessionId={selectedSession?.id ?? null}
              onOpen={handleOpenSubagentTab} onOpenCollaboration={() => { setRightPanelOpen(false); navigateWorkspace("agents"); }} />
          : activeFileTab?.kind === "changes" && activeCwd ? <PanelChanges cwd={activeCwd} refreshKey={explorerRefreshKey}
            onOpenFile={path => handleOpenFile(path, getFileName(path), { modeHint: "diff", sourceSessionId: selectedSession?.id })} />
          : !activeFileTab?.filePath && !terminalTabs.some((tab) => tab.id === activeFileTabId) && !activeAgentTab && !activeLongLivedTab ? (
            <PanelFileEmpty isMac={isMac} onSearch={isWorkbenchDesktop && activeCwd ? openFileSearch : undefined} />
          ) : null}
          {terminalTabs.map((tab) => (
            <div key={tab.id} hidden={tab.id !== activeFileTabId} style={{ width: "100%", height: "100%" }}>
              <TerminalPanel
                tab={tab}
                active={fileWorkspaceOpen && !expandedConversationVisible && tab.id === activeFileTabId}
                onNew={() => handleNewTerminal(tab.cwd)}
                onRestart={() => setTerminalTabs((tabs) => tabs.map((item) => item.id === tab.id ? { ...item, closing: "restart" } : item))}
                onClosed={() => handleTerminalClosed(tab)}
                onCloseError={() => setTerminalTabs((tabs) => tabs.map((item) => item.id === tab.id ? { ...item, closing: undefined } : item))}
              />
            </div>
          ))}
          {activeLongLivedTab && longLivedUiFeed && (
            <LongLivedUiTab key={activeLongLivedTab.id} feed={longLivedUiFeed} requestId={activeLongLivedTab.requestId} />
          )}
          {activeAgentTab && (
            <SessionChatPanel
              key={activeAgentTab.sessionId}
              sessionId={activeAgentTab.sessionId}
              subagentSessions={activeAgentTab.side ? undefined : sessionCatalog}
              onSessionEnded={handleSessionEnded}
              running={runningSessionIds.has(activeAgentTab.sessionId)}
              initialPrompt={sideChatPrompts[activeAgentTab.sessionId]}
              onInitialPromptConsumed={() => setSideChatPrompts((prev) => {
                if (!(activeAgentTab.sessionId in prev)) return prev;
                const next = { ...prev };
                delete next[activeAgentTab.sessionId];
                return next;
              })}
              modelsRefreshKey={modelsRefreshKey}
              quoteSelectionEnabled={quoteSelectionEnabled}
              onOpenFile={handleOpenLinkedFile}
              onOpenSubagent={handleViewSubagent}
              onSessionForked={(newSessionId, session) => {
                if (isMobile) setRightPanelOpen(false);
                handleSessionForked(newSessionId, session);
              }}
              onOpenSettings={openSettingsSection}
              onToolEnd={handleToolEnd}
              onFilesUploaded={handleExplorerRefresh}
              soundEnabled={soundEnabled}
              onSoundToggle={onSoundToggle}
              playDoneSound={playDoneSound}
              unlockAudio={unlockAudio}
              holdAudio={holdAudio}
            />
          )}
        </div>
        <div className="workbench-tree-boundary" inert={effectiveFileTreeHidden} aria-hidden={effectiveFileTreeHidden || undefined}>
          <div className="workbench-tree-resizer" {...fileTreeResizer.separatorProps} aria-controls="workbench-file-tree" />
        </div>
        <div ref={attachFileExplorerDock} id="workbench-file-tree" className="workbench-file-tree" inert={effectiveFileTreeHidden} aria-hidden={effectiveFileTreeHidden || undefined} />
        </div>
      </div>
      </div>
      </div>
    </div>

    {/* After Settings, so it opens above it (z-index 1100 over 1000) when Settings › MCP asks for it. */}
    {projectTrustDialogOpen && projectTrustCwd && (
      <ProjectTrustDialog
        cwd={projectTrustCwd}
        busy={projectTrustBusy}
        error={projectTrustError}
        onCancel={() => {
          if (!projectTrustBusy) setProjectTrustDialogOpen(false);
        }}
        onConfirm={() => void handleTrustProject()}
        onStatus={handleProjectTrustStatus}
      />
    )}
    </OpenSessionContext.Provider>
  );
}
