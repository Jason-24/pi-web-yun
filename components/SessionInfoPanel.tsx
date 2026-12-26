"use client";

import type { MessageKey, Locale, Translate } from "@/lib/i18n/types";
import type { SessionInfo } from "@/lib/types";
import type { ChatContextUsage } from "@/lib/chat-toolbar-feed";
import type { SessionStatsInfo } from "@/lib/pi-types";
import { formatActiveDuration, formatCompactCount } from "@/lib/session-stats-format";
import { sessionTitle } from "./AgentSessionPanel";

export type SessionCopyField = "file" | "id" | "projectDir" | "gitBranch" | "gitWorktree";

interface SessionInfoPanelProps {
  sessionStats: SessionStatsInfo | null;
  contextUsage: ChatContextUsage | null;
  selectedSession: SessionInfo | null;
  sessionCatalog: SessionInfo[];
  locale: Locale;
  translate: Translate;
  isMobile: boolean;
  copiedSessionField: SessionCopyField | null;
  onCopySessionField: (field: SessionCopyField, value: string) => void;
  onSelectSession: (session: SessionInfo) => void;
}

/**
 * The top-bar Session panel's body: identity, project, message counts, token
 * usage and cost. Moved out of AppShell verbatim; it reads only props, so the
 * hooks order and effect timing in AppShell are unchanged.
 */
export function SessionInfoPanel({
  sessionStats,
  contextUsage,
  selectedSession,
  sessionCatalog,
  locale,
  translate,
  isMobile,
  copiedSessionField,
  onCopySessionField,
  onSelectSession,
}: SessionInfoPanelProps) {
  return (
    <div className="session-info-page" style={{
      background: "var(--bg-panel)",
      borderBottom: "1px solid var(--border)",
      boxShadow: "0 10px 28px rgba(0,0,0,0.10)",
      padding: "12px 16px",
    }}>
      {sessionStats ? (() => {
        const totalActiveMs = sessionStats.totalActiveMs ?? 0;
        const ws = selectedSession;
        // A fork links back to its origin while that session still exists.
        const forkOriginId = ws?.relation?.kind === "fork" ? ws.relation.originSessionId : undefined;
        const forkParent = forkOriginId ? sessionCatalog.find((s) => s.id === forkOriginId) : undefined;
        const sessionRows: { label: string; value: string; copyField: SessionCopyField | null; onOpen?: () => void }[] = [
           ...(sessionStats.sessionName ? [{ label: translate("session.name"), value: sessionStats.sessionName, copyField: null }] : []),
           { label: translate("session.file"), value: sessionStats.sessionFile ?? translate("session.inMemory"), copyField: "file" as const },
           { label: translate("session.id"), value: sessionStats.sessionId, copyField: "id" as const },
           ...(totalActiveMs > 0 ? [{ label: translate("session.totalActive"), value: formatActiveDuration(totalActiveMs), copyField: null }] : []),
           ...(forkParent ? [{ label: translate("session.forkedFrom"), value: sessionTitle(forkParent), copyField: null, onOpen: () => onSelectSession(forkParent) }] : []),
        ];
        const projectRows = [
          ...(ws ? [{ label: translate("session.projectDir"), value: ws.projectRoot ?? ws.cwd, copyField: "projectDir" as const }] : []),
          ...(ws?.branch ? [{ label: translate("session.gitBranch"), value: ws.branch, copyField: "gitBranch" as const }] : []),
          ...(ws?.isWorktree ? [{ label: translate("session.gitWorktree"), value: ws.cwd, copyField: "gitWorktree" as const }] : []),
        ];
        const messageRows = [
           [translate("session.user"), sessionStats.userMessages.toLocaleString(locale)],
           [translate("session.assistant"), sessionStats.assistantMessages.toLocaleString(locale)],
           [translate("session.toolCalls"), sessionStats.toolCalls.toLocaleString(locale)],
           [translate("session.toolResults"), sessionStats.toolResults.toLocaleString(locale)],
           [translate("session.total"), sessionStats.totalMessages.toLocaleString(locale)],
        ];
        const tokenRows = [
           [translate("session.input"), sessionStats.tokens.input.toLocaleString(locale)],
           [translate("session.output"), sessionStats.tokens.output.toLocaleString(locale)],
           ...(sessionStats.tokens.cacheRead > 0 ? [[translate("session.cacheRead"), sessionStats.tokens.cacheRead.toLocaleString(locale)]] : []),
           ...(sessionStats.tokens.cacheWrite > 0 ? [[translate("session.cacheWrite"), sessionStats.tokens.cacheWrite.toLocaleString(locale)]] : []),
           [translate("session.total"), sessionStats.tokens.total.toLocaleString(locale)],
        ];
        const ctx = contextUsage ?? sessionStats.contextUsage;
        const extraTokenRows = [
           ...(sessionStats.cost > 0 ? [[translate("session.cost"), `${sessionStats.cost.toFixed(4)}`]] : []),
           ...(ctx?.contextWindow ? [[translate("session.context"), `${ctx.percent !== null ? `${ctx.percent.toFixed(1)}%` : "?"} / ${formatCompactCount(ctx.contextWindow)}`]] : []),
           // Cache hit rate = cache reads / (input + cache writes + cache reads) — the denominator covers all input-class tokens.
           ...(sessionStats.tokens.cacheRead + sessionStats.tokens.cacheWrite > 0 && sessionStats.tokens.cacheRead + sessionStats.tokens.cacheWrite + sessionStats.tokens.input > 0
             ? [[translate("session.cacheHitRate"), `${(sessionStats.tokens.cacheRead / (sessionStats.tokens.cacheRead + sessionStats.tokens.cacheWrite + sessionStats.tokens.input) * 100).toFixed(1)}%`]]
             : []),
        ];
        const section = (
          title: string,
          sectionRows: string[][],
          valueAlign: "left" | "right" = "left",
          compact = false,
        ) => (
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>{title}</div>
              <div style={{
                display: "grid",
                gridTemplateColumns: compact ? "max-content max-content" : "auto minmax(0, 1fr)",
                columnGap: compact ? 14 : 12,
                rowGap: 4,
                justifyContent: compact ? "start" : undefined,
              }}>
                {sectionRows.map(([label, value]) => (
                  <div key={`${title}:${label}`} style={{ display: "contents" }}>
                    <div style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>{label}</div>
                    <div style={{
                      color: "var(--text-muted)",
                      minWidth: 0,
                      overflowWrap: compact ? "normal" : "anywhere",
                      textAlign: valueAlign,
                      whiteSpace: valueAlign === "right" ? "nowrap" : "normal",
                    }}>{value}</div>
                  </div>
                ))}
              </div>
            </div>
          );
        const copyTitleKey: Record<SessionCopyField, MessageKey> = {
          file: "session.copyFile",
          id: "session.copyId",
          projectDir: "session.copyProjectDir",
          gitBranch: "session.copyGitBranch",
          gitWorktree: "session.copyGitWorktree",
        };
        const copyButton = (field: SessionCopyField, value: string) => {
          const copied = copiedSessionField === field;
          return (
            <button
              type="button"
              title={copied ? translate("session.copied") : translate(copyTitleKey[field])}
              onClick={() => onCopySessionField(field, value)}
              style={{
                alignSelf: "start",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                marginTop: -2,
                color: copied ? "var(--accent)" : "var(--text-dim)",
                background: "transparent",
                border: "1px solid var(--border)",
                borderRadius: 4,
                cursor: "pointer",
                flex: "0 0 auto",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--accent)";
                e.currentTarget.style.borderColor = "var(--accent)";
                e.currentTarget.style.background = "var(--bg-hover)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = copied ? "var(--accent)" : "var(--text-dim)";
                e.currentTarget.style.borderColor = "var(--border)";
                e.currentTarget.style.background = "transparent";
              }}
            >
              {copied ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
          );
        };
        const sessionInfoSection = (
          <div style={{ minWidth: 0 }}>
             <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>{translate("session.infoSection")}</div>
            <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", columnGap: 12, rowGap: 8, alignItems: "start" }}>
              {sessionRows.map((row) => (
                <div key={`session-info:${row.label}`} style={{ display: "contents" }}>
                  <div style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>{row.label}</div>
                  {row.onOpen ? (
                    <button type="button" className="session-info-link" onClick={row.onOpen}>
                      {row.value}
                    </button>
                  ) : (
                    <div style={{
                      color: "var(--text-muted)",
                      minWidth: 0,
                      overflowWrap: "anywhere",
                      wordBreak: "break-word",
                      whiteSpace: "normal",
                    }}>{row.value}</div>
                  )}
                  <div>{row.copyField ? copyButton(row.copyField, row.value) : null}</div>
                </div>
              ))}
            </div>
          </div>
        );
        const projectInfoSection = projectRows.length > 0 ? (
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>{translate("session.projectSection")}</div>
            <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", columnGap: 12, rowGap: 8, alignItems: "start" }}>
              {projectRows.map((row) => (
                <div key={`project-info:${row.label}`} style={{ display: "contents" }}>
                  <div style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>{row.label}</div>
                  <div style={{
                    color: "var(--text-muted)",
                    minWidth: 0,
                    overflowWrap: "anywhere",
                    wordBreak: "break-word",
                    whiteSpace: "normal",
                  }}>{row.value}</div>
                  <div>{row.copyField ? copyButton(row.copyField, row.value) : null}</div>
                </div>
              ))}
            </div>
          </div>
        ) : null;

        return (
          <div className="session-stats-details" style={{
            display: "grid",
            gridTemplateColumns: isMobile
              ? "1fr"
              : "minmax(360px, 1.7fr) minmax(140px, 0.55fr) minmax(190px, 0.75fr)",
            gap: isMobile ? 16 : 24,
            fontSize: 12,
            lineHeight: 1.5,
            fontFamily: "var(--font-mono)",
          }}>
            <div style={{ display: "flex", flexDirection: "column", gap: isMobile ? 16 : 20 }}>
              {sessionInfoSection}
              {projectInfoSection}
            </div>
             {section(translate("session.messages"), messageRows)}
             {section(translate("session.tokens"), [...tokenRows, ...extraTokenRows], "right", true)}
          </div>
        );
      })() : (
        <div style={{ fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
           {translate("session.load")}
        </div>
      )}
    </div>
  );
}
