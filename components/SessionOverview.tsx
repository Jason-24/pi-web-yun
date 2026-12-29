"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { getFileName, getRelativeFilePath } from "@/lib/file-paths";
import { sameOverviewDirectory, type OverviewSources } from "@/lib/session-overview";
import type { GitStatusResponse } from "@/lib/git-types";
import type { TerminalTab } from "./terminal-tab-state";
import { placeSidebarMenu } from "./SidebarMenu";
import { ImagePreview } from "./ImagePreview";
import { getFileIcon } from "./FileIcons";
import { AgentsIcon, BranchIcon, CloseIcon, ConversationBranchesIcon, FolderIcon, HistoryIcon } from "./SidebarIcons";
import type { SessionInfo } from "@/lib/types";
import { SubagentSummary } from "./SubagentSummary";
import styles from "./SessionOverview.module.css";

const shortcuts = [
  { view: "agents", label: "collaboration.title", Icon: AgentsIcon },
  { view: "branches", label: "i18n.branches", Icon: ConversationBranchesIcon },
  { view: "history", label: "history.full", Icon: HistoryIcon },
] as const;

interface Props {
  cwd: string | null;
  sessionId: string | null;
  leafId: string | null;
  mobile: boolean;
  covered?: boolean;
  refreshKey: string;
  terminals: TerminalTab[];
  subagents: readonly SessionInfo[];
  runningSessionIds: ReadonlySet<string>;
  onOpenView(view: typeof shortcuts[number]["view"]): void;
  onOpenFile(path: string, diff?: boolean): void;
  onOpenTerminal(id: string): void;
  onOpenSubagents(): void;
}
type Remote<T> = { data: T | null; loading: boolean; error: boolean; url?: string };
const initial = { data: null, loading: true, error: false };
const PREVIEW_LIMIT = 3;

export function SessionOverview({ cwd, sessionId, leafId, mobile, covered, refreshKey, terminals, subagents, runningSessionIds, onOpenView, onOpenFile, onOpenTerminal, onOpenSubagents }: Props) {
  const { t } = useI18n();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(true);
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [git, setGit] = useState<Remote<GitStatusResponse>>(initial);
  const [sources, setSources] = useState<Remote<OverviewSources>>(initial);
  const sourceUrl = sessionId ? `/api/sessions/${encodeURIComponent(sessionId)}/sources${leafId ? `?leafId=${encodeURIComponent(leafId)}` : ""}` : null;

  useEffect(() => {
    if (!open || !cwd) return;
    const controller = new AbortController();
    const load = <T,>(url: string, set: Dispatch<SetStateAction<Remote<T>>>) => {
      set(previous => ({ data: previous.url === url ? previous.data : null, url, loading: true, error: false }));
      fetch(url, { signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error("read failed");
        const data = await response.json() as T;
        if (!controller.signal.aborted) set({ data, url, loading: false, error: false });
      }).catch(() => {
        if (!controller.signal.aborted) set(previous => ({ ...previous, loading: false, error: true }));
      });
    };
    load(`/api/git/status?cwd=${encodeURIComponent(cwd)}`, setGit);
    if (sourceUrl) load(sourceUrl, setSources);
    else setSources({ data: { sources: [], total: 0 }, loading: false, error: false });
    const focus = () => setReload(value => value + 1);
    window.addEventListener("focus", focus);
    return () => { controller.abort(); window.removeEventListener("focus", focus); };
  }, [open, cwd, sourceUrl, refreshKey, reload]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!open || !panel) return;
    const opener = trigger.current;
    panel.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (panel.open) panel.close();
      if (restoreFocus.current && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    const opener = trigger.current;
    if (!open || !panel || !opener) return;
    const viewport = window.visualViewport;
    const position = () => {
      const width = viewport?.width ?? innerWidth;
      const height = viewport?.height ?? innerHeight;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      panel.style.maxHeight = `${Math.max(120, height - (mobile ? 16 : 24))}px`;
      panel.style.width = `${mobile ? width : Math.min(386, width - 16)}px`;
      const box = panel.getBoundingClientRect();
      const location = mobile ? { left, top: top + height - box.height }
        : placeSidebarMenu({ kind: "rect", rect: opener.getBoundingClientRect(), align: "end" }, box, { left, top, width, height });
      panel.style.left = `${location.left}px`;
      panel.style.top = `${location.top}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, [open, mobile]);

  const close = (restore = true) => { restoreFocus.current = restore; setOpen(false); };
  const refresh = () => setReload(value => value + 1);
  return <>
    <button ref={trigger} type="button" className={styles.trigger} disabled={!cwd || covered} tabIndex={covered ? -1 : undefined}
      aria-label={t("overview.title")} title={t("overview.title")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { restoreFocus.current = true; setOpen(true); }}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <circle cx="5" cy="6" r="2" /><circle cx="5" cy="18" r="2" /><path d="M11 6h10M11 18h10M3 12h18" />
      </svg>
    </button>
    {open && createPortal(<dialog ref={dialog} id={id} className={styles.panel} data-sheet={mobile || undefined} aria-label={t("overview.title")} aria-modal="true"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); close(); } } }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.card}>
        <header className={styles.header}>
          <div>
            <h2>{t("overview.title")}</h2>
            {cwd && <div className={styles.project}><FolderIcon size={14} /><span title={cwd} dir="auto">{getFileName(cwd) || cwd}</span></div>}
          </div>
          <button type="button" className={styles.icon} onClick={refresh} aria-busy={git.loading || sources.loading} aria-label={t("overview.refresh")} title={t("overview.refresh")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg>
          </button>
          <button ref={closeButton} type="button" className={styles.icon} onClick={() => close()} aria-label={t("overview.close")} title={t("overview.close")}><CloseIcon size={18} /></button>
        </header>
        {sessionId && <div className={styles.shortcuts}>
          {shortcuts.map(({ view, label, Icon }) => <button key={view} type="button" className={styles.shortcut} data-view={view}
            onClick={() => { close(false); onOpenView(view); }}>
            <Icon size={22} /><span>{t(label)}</span>
          </button>)}
        </div>}
        {sessionId && <SubagentSummary subagents={subagents} runningSessionIds={runningSessionIds}
          onOpen={() => { close(false); onOpenSubagents(); }} />}
        <OverviewActivity cwd={cwd} terminals={terminals} git={git}
          sources={sourceUrl && sources.url !== sourceUrl ? initial : sources} onRetry={refresh}
          onOpenFile={(path, diff) => { close(false); onOpenFile(path, diff); }}
          onOpenTerminal={terminalId => { close(false); onOpenTerminal(terminalId); }} />
      </div>
    </dialog>, document.body)}
  </>;
}

type Activity = "changes" | "terminals" | "sources";

function TerminalIcon({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><path d="m7 9 3 3-3 3m6 0h4" />
  </svg>;
}

function SourcesIcon({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m20 12-8 8a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.9-2.8l8.2-8.2" />
  </svg>;
}

/** Selection and the expanded lists live only for this opening of the dialog. */
function OverviewActivity({ cwd, terminals, git, sources, onRetry, onOpenFile, onOpenTerminal }:
  Pick<Props, "cwd" | "terminals" | "onOpenFile" | "onOpenTerminal"> & {
    git: Remote<GitStatusResponse>; sources: Remote<OverviewSources>; onRetry(): void;
  }) {
  const { t } = useI18n();
  const detailsId = useId();
  const [selection, setSelection] = useState<Activity | "auto" | null>("auto");
  const [allFiles, setAllFiles] = useState(false);
  const [allSources, setAllSources] = useState(false);
  const files = git.data?.files ?? [];
  const noRepo = git.data?.isGitRepository === false;
  const currentTerminals = terminals.filter(tab => !tab.closing && cwd && sameOverviewDirectory(tab.cwd, cwd));
  const items = sources.data?.sources ?? [];
  const imageBase = sources.url && `${sources.url}${sources.url.includes("?") ? "&" : "?"}image=`;
  const groups = [
    { key: "changes", Icon: BranchIcon, name: t("overview.changes"), label: t(noRepo ? "overview.notGitShort" : "panel.changes"),
      count: noRepo ? null : git.data?.files.length, error: git.error },
    { key: "terminals", Icon: TerminalIcon, name: t("overview.terminals"), label: t("overview.terminalsShort"),
      count: currentTerminals.length, error: false },
    { key: "sources", Icon: SourcesIcon, name: t("overview.sources"), label: t("overview.sourcesShort"),
      count: sources.data?.total, error: sources.error },
  ] as const;
  // Wait for the first group before picking a default. A manual collapse survives refreshes.
  const active = selection === null ? undefined : groups.find(group => group.key === selection && group.count)
    ?? (git.loading && !git.data ? undefined : groups.find(group => group.count));

  return <>
    <div className={styles.summary}>
      {groups.map(({ key, Icon, label, name, count, error }) => {
        const expanded = active?.key === key;
        // A failed load is reported once, in the retry row below the summary.
        const value = count === undefined ? (error ? null : "…") : count;
        const description = count === null ? t("overview.notGit")
          : count === undefined ? t(error ? "overview.loadFailed" : "overview.loading")
          : key === "changes" && !count ? t("overview.noChanges") : count;
        return <button key={key} type="button" disabled={!count} className={styles.stat}
          aria-label={`${name} ${description}`} title={`${name} · ${description}`}
          aria-expanded={count ? expanded : undefined} aria-controls={expanded ? detailsId : undefined}
          onClick={() => setSelection(expanded ? null : key)}>
          <Icon size={15} /><span>{label}</span>{value !== null && <b>{value}</b>}
        </button>;
      })}
    </div>
    {groups.filter(group => group.error).map(group => <p role="alert" className={styles.failure} key={group.key}>
      <span>{group.name} · {t("overview.loadFailed")}</span>
      <button type="button" className={styles.more} onClick={onRetry}>{t("overview.retry")}</button>
    </p>)}
    {active && <section className={styles.section} id={detailsId} aria-label={active.name}>
      {active.key === "changes" && git.data && <>
        <div className={styles.heading}>
          <span>{t("overview.changesHint")}</span>
          <span className={styles.counts}><span>+{git.data.additions}</span><span>−{git.data.deletions}</span></span>
        </div>
        {(allFiles ? files : files.slice(0, PREVIEW_LIMIT)).map(file => <button key={file.filePath} type="button" className={styles.row}
          onClick={() => onOpenFile(file.filePath, true)} title={file.filePath}>
          {getFileIcon(getFileName(file.filePath))}<span>{getRelativeFilePath(file.filePath, cwd ?? undefined)}</span><small>{file.code}</small>
        </button>)}
        {files.length > PREVIEW_LIMIT && <button className={styles.more} aria-expanded={allFiles} onClick={() => setAllFiles(value => !value)}>{t(allFiles ? "overview.showLess" : "overview.showAll", { count: files.length })}</button>}
      </>}
      {active.key === "terminals" && currentTerminals.map((tab, index) => <button key={tab.id} type="button" className={styles.row}
        onClick={() => onOpenTerminal(tab.id)} title={tab.cwd}>
        <TerminalIcon size={18} />
        <span>{t("overview.terminal", { number: index + 1 })}<small>{tab.cwd}</small></span>
      </button>)}
      {active.key === "sources" && sources.data && <>
        {(allSources ? items : items.slice(0, PREVIEW_LIMIT)).map(source => source.kind === "file" ? <button key={source.id} type="button" className={styles.row} title={source.path} onClick={() => onOpenFile(source.path)}>
          {getFileIcon(source.name)}<span>{source.name}{getRelativeFilePath(source.path, cwd ?? undefined) !== source.name && <small>{getRelativeFilePath(source.path, cwd ?? undefined)}</small>}</span>
        </button> : <ImagePreview key={source.id} className={styles.row} style={{ display: "flex" }} alt={t("overview.image", { number: source.number })}
          src={`${imageBase}${encodeURIComponent(source.id)}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img loading="lazy" width="36" height="36" src={`${imageBase}${encodeURIComponent(source.id)}`} alt="" />
          <span>{t("overview.image", { number: source.number })}</span>
        </ImagePreview>)}
        {items.length > PREVIEW_LIMIT && <button className={styles.more} aria-expanded={allSources} onClick={() => setAllSources(value => !value)}>{t(allSources ? "overview.showLess" : "overview.showAll", { count: items.length })}</button>}
        {sources.data.total > items.length && <p>{t("overview.limited", { count: items.length, total: sources.data.total })}</p>}
      </>}
    </section>}
  </>;
}
