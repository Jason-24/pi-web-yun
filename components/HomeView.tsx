"use client";

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { getFileName } from "@/lib/file-paths";
import { listSessionFamilies } from "@/lib/session-family";
import { sessionDisplayTitle } from "@/lib/session-fork-name";
import { isPlainActivation, sessionDeepLink } from "@/lib/session-links";
import { workspaceKeyOf } from "@/lib/workspace-memory";
import { isProjectRemoved, type SessionUiState } from "@/lib/session-ui-state-shared";
import type { SessionInfo } from "@/lib/types";
import { ChevronIcon, ComposeIcon, FolderIcon, MessageIcon } from "./SidebarIcons";
import { WelcomeMark } from "./WelcomeMark";

const RECENT_PAGE_SIZE = 8;

interface Props {
  sessions: SessionInfo[];
  removedProjects?: SessionUiState["removedProjects"];
  runningSessionIds: Set<string>;
  awaitingInputSessionIds?: Set<string>;
  unreadSessionIds?: Set<string>;
  subagentsActiveSessionIds?: Set<string>;
  projectAliases?: ReadonlyMap<string, string>;
  currentProjectKey?: string;
  currentProjectName?: string;
  cwd: string | null;
  onSelectSession(session: SessionInfo): void;
  onNewSession(): void;
  onOpenProject(): void;
}

export function HomeView({
  sessions,
  removedProjects,
  runningSessionIds,
  awaitingInputSessionIds,
  unreadSessionIds,
  subagentsActiveSessionIds,
  projectAliases,
  currentProjectKey,
  currentProjectName,
  cwd,
  onSelectSession,
  onNewSession,
  onOpenProject,
}: Props) {
  const { t, locale } = useI18n();
  const [visibleCount, setVisibleCount] = useState(RECENT_PAGE_SIZE);
  const recent = listSessionFamilies(sessions)
    .filter((family) => !isProjectRemoved({ removedProjects }, workspaceKeyOf(family.root)))
    .sort((a, b) => Date.parse(b.latestModified) - Date.parse(a.latestModified));
  const hasMore = visibleCount < recent.length;
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const currentProjectLabel = currentProjectName || (cwd ? getFileName(cwd) || cwd : t("home.chooseProject"));
  // Check the whole list so "Show more" never changes the columns. A newly
  // opened empty folder can differ from the only project with saved tasks.
  const showProject = !cwd || recent.some(({ root }) => currentProjectKey
    ? workspaceKeyOf(root) !== currentProjectKey
    : root.cwd !== cwd && root.projectRoot !== cwd);

  return (
    <div className="home-view" role="region" aria-label={t("navigation.home")}>
      <div className="home-content">
        <div className="home-intro">
          <WelcomeMark />
          <h1>{t("chat.newSessionWelcome")}</h1>
          <p>{t("home.description")}</p>
        </div>
        <div className="home-actions">
          <button type="button" className="home-new-task" aria-describedby="home-project-context" onClick={onNewSession}>
            <ComposeIcon size={16} /><span>{t("home.newTask")}</span>
          </button>
          <button type="button" className="home-open-project" onClick={onOpenProject}>
            <FolderIcon size={16} /><span>{t("home.openProject")}</span>
          </button>
          <span id="home-project-context" className="home-project-context" title={cwd ?? undefined}>
            {cwd && <FolderIcon size={14} />}
            <span>{currentProjectLabel}</span>
          </span>
        </div>
        <section className="home-recent" aria-labelledby="home-recent-title">
          <h2 id="home-recent-title">{t("home.recentTasks")}</h2>
          {recent.length ? <div className="home-session-list" id="home-session-list">
            {recent.slice(0, visibleCount).map((family) => {
              const session = family.root;
              const modified = new Date(family.latestModified);
              const title = sessionDisplayTitle(session);
              const memberIds = [session.id, ...family.subagents.map((child) => child.id)];
              const isAwaiting = Boolean(awaitingInputSessionIds && memberIds.some((id) => awaitingInputSessionIds.has(id)));
              const isRunning = !isAwaiting && memberIds.some((id) => runningSessionIds.has(id) || Boolean(subagentsActiveSessionIds?.has(id)));
              const isUnread = !isAwaiting && !isRunning && Boolean(unreadSessionIds && memberIds.some((id) => unreadSessionIds.has(id)));
              const projectLabel = projectAliases?.get(workspaceKeyOf(session))
                || projectAliases?.get(session.projectRoot || session.cwd)
                || getFileName(session.projectRoot || session.cwd)
                || session.cwd;
              return (
                <a key={session.id} className="home-session" href={sessionDeepLink(session.id)}
                  onClick={(event) => {
                    if (!isPlainActivation(event)) return;
                    event.preventDefault();
                    onSelectSession(session);
                  }}>
                  <MessageIcon size={17} />
                  <span className={`home-session-details${showProject ? "" : " is-single-project"}`}>
                    <span className="home-session-title" title={title}>{title}</span>
                    {showProject && <span className="home-session-project" title={session.cwd}>{projectLabel}</span>}
                  </span>
                  {isAwaiting ? <span className="home-awaiting">{t("sidebar.agentAwaitingInput")}</span>
                    : isRunning ? <span className="home-running">{t("home.running")}</span>
                      : <span className="home-session-time">
                        {isUnread && (
                          <span
                            className="home-unread-dot"
                            role="img"
                            title={t("sidebar.newSessionActivity")}
                            aria-label={t("sidebar.newSessionActivity")}
                          />
                        )}
                        {Number.isFinite(modified.getTime()) && <time dateTime={modified.toISOString()}>{dateFormat.format(modified)}</time>}
                      </span>}
                </a>
              );
            })}
          </div> : <p className="home-empty">{t("home.noTasks")}</p>}
          {recent.length > RECENT_PAGE_SIZE && <button type="button" className="home-recent-more"
            aria-controls="home-session-list" data-show-less={!hasMore}
            onClick={() => setVisibleCount(hasMore ? visibleCount + RECENT_PAGE_SIZE : RECENT_PAGE_SIZE)}>
            <span>{t(hasMore ? "home.showMore" : "home.showLess")}</span><ChevronIcon size={14} />
          </button>}
        </section>
      </div>
    </div>
  );
}
