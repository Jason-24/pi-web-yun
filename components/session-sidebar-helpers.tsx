"use client";

import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { MessageKey } from "@/lib/i18n/types";
import { startOfLocalDay, type SidebarProject, type SidebarRow } from "@/lib/session-tree";
import {
  parseUnreadMarks,
  serializeUnreadMarks,
  UNREAD_SESSIONS_STORAGE_KEY,
} from "@/lib/unread-markers";
import { focusIfLost, type FocusDocument } from "@/lib/stacked-dialog";
import type {
  ArchiveDeleteScope,
  SidebarMenuEntry,
  SidebarMenuIcon,
} from "@/lib/sidebar-menus";
import type { SidebarMenuAnchor, SidebarMenuItem } from "./SidebarMenu";
import {
  ArchiveIcon,
  ChevronIcon,
  CopyIcon,
  DotIcon,
  DotOutlineIcon,
  FolderIcon,
  FolderOpenIcon,
  FileIcon,
  MessageIcon,
  ForkIcon,
  OpenInNewTabIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  RestoreIcon,
  TrashIcon,
} from "./SidebarIcons";

export interface FileManagerAvailability {
  supported: boolean;
  reason: string | null;
  platform: string;
}

// Server error codes with a translation; any other code is shown verbatim.
export const FILE_MANAGER_ERROR_KEYS: Record<string, MessageKey> = {
  remote: "sidebar.openInExplorerRemoteOnly",
  "unsupported-platform": "sidebar.openInExplorerUnsupported",
};

/**
 * A key of the files' actions: in the files section's header row below the
 * sessions, or in the files tab's row under the project and worktree.
 */
export function ToolbarIconButton({
  ref,
  onClick,
  title,
  disabled,
  pressed,
  expanded,
  controls,
  menu,
  done,
  className,
  children,
}: {
  ref?: Ref<HTMLButtonElement>;
  onClick: () => void;
  title: string;
  disabled?: boolean;
  /** A toggle's state: shown pressed (accent) and exposed as aria-pressed. */
  pressed?: boolean;
  /** What it opens is open (the file search): shown as pressed, exposed as aria-expanded. */
  expanded?: boolean;
  /** The id of what it opens. */
  controls?: string;
  /** It opens a menu (the Upload key's files or folder): `expanded` says whether it is open. */
  menu?: boolean;
  /** Brief confirmation after an action (refresh). */
  done?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-haspopup={menu ? "menu" : undefined}
      className={`sidebar-tool-button${pressed || expanded ? " is-active" : ""}${done ? " is-done" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </button>
  );
}

export interface ProjectSelection {
  root: string;
  key: string;
}

export type SessionRow = Extract<SidebarRow, { kind: "session" }>;

/**
 * The one popup menu of the sidebar; kept here, above the virtualized rows.
 * `askDelete`: a menu turned into its delete question (a group's "Delete all
 * sessions", an archive header's "Delete all", the archive bar's two).
 */
export type SidebarMenuState =
  | { kind: "row"; row: SessionRow; anchor: SidebarMenuAnchor; opener: HTMLElement | null; copyTo?: boolean }
  | { kind: "group"; project: SidebarProject; olderCount: number; allCount: number; anchor: SidebarMenuAnchor; opener: HTMLElement | null; askDelete?: boolean }
  | { kind: "archive-group"; project: SidebarProject; anchor: SidebarMenuAnchor; opener: HTMLElement | null; askDelete?: boolean }
  | { kind: "archive"; anchor: SidebarMenuAnchor; opener: HTMLElement; askDelete?: ArchiveDeleteScope }
  /** The dock's file actions or the sidebar's upload choices. */
  | { kind: "files"; anchor: SidebarMenuAnchor; opener: HTMLElement };

/** "Archive sessions older than 7 days" in a project's menu. */
export const ARCHIVE_OLDER_THAN_MS = 7 * 24 * 60 * 60 * 1000;
/** The archive bar's "Delete archived over 30 days ago", by archive time. */
export const ARCHIVED_DELETE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
export const TOAST_TITLE_MAX = 28;

/**
 * The files section below the sessions (the desktop's default layout). Its
 * height is the separator's, kept per browser: at least its header row (the
 * keys in it), the picker's row and about six tree rows; at
 * most what leaves the sessions SESSIONS_SECTION_MIN_HEIGHT (a few rows, the
 * CSS min-height of their panel). By default 45% of the sidebar under its
 * toolbar row; the 320px stands in until that is measured. A sidebar shorter
 * than both minimums shrinks the files section in CSS (app/sidebar.css).
 */
export const FILES_SECTION_MIN_HEIGHT = 220;
export const FILES_SECTION_MAX_HEIGHT = 2000;
export const FILES_SECTION_DEFAULT_HEIGHT = 320;
export const FILES_SECTION_DEFAULT_SHARE = 0.45;
export const SESSIONS_SECTION_MIN_HEIGHT = 120;
export const SIDEBAR_HEADER_HEIGHT = 36;

// The menus' icons, by the name lib/sidebar-menus.ts gives each item.
export const MENU_ICONS: Record<SidebarMenuIcon, ReactNode> = {
  "open-new-tab": <OpenInNewTabIcon />,
  message: <MessageIcon />,
  copy: <CopyIcon />,
  pin: <PinIcon />,
  "pin-off": <PinOffIcon />,
  pencil: <PencilIcon />,
  fork: <ForkIcon />,
  "dot-outline": <DotOutlineIcon />,
  dot: <DotIcon />,
  archive: <ArchiveIcon />,
  restore: <RestoreIcon />,
  trash: <TrashIcon />,
  folder: <FolderIcon />,
  "folder-open": <FolderOpenIcon />,
  file: <FileIcon />,
  chevron: <ChevronIcon />,
  "chevron-up": <ChevronIcon className="sidebar-icon-up" />,
  "chevron-down": <ChevronIcon className="sidebar-icon-down" />,
};

export function withMenuIcons(entries: readonly SidebarMenuEntry[]): SidebarMenuItem[] {
  return entries.map((entry) => (entry.type === "item" ? { ...entry, icon: MENU_ICONS[entry.icon] } : entry));
}

export function loadUnreadMarks(): Map<string, number> {
  if (typeof window === "undefined") return new Map();
  try {
    return parseUnreadMarks(window.localStorage.getItem(UNREAD_SESSIONS_STORAGE_KEY));
  } catch {
    return new Map();
  }
}

export function saveUnreadMarks(marks: ReadonlyMap<string, number>): void {
  if (typeof window === "undefined") return;
  try {
    const value = serializeUnreadMarks(marks);
    if (value === null) window.localStorage.removeItem(UNREAD_SESSIONS_STORAGE_KEY);
    else window.localStorage.setItem(UNREAD_SESSIONS_STORAGE_KEY, value);
  } catch {
    // ignore storage quota / privacy-mode errors
  }
}

/** Temporary id for a session that does not exist yet: pi is spawned lazily
 *  when the user sends the first message, so no backend call is needed. */
export function createTempSessionId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** `title` cut to `max` code points and an ellipsis: an emoji is never cut in half. */
export function shortTitle(title: string, max: number): string {
  const points = Array.from(title);
  return points.length > max ? `${points.slice(0, max).join("")}…` : title;
}

/** The element that has focus, for the folder picker to give it back to (Ctrl+Alt+N's composer). */
export function focusedElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * focusIfLost, also when focus is still on an element that is no longer
 * rendered (in a view just hidden) or inert (in a view sliding away, or
 * covered by one sliding in): browsers move it to <body> only at their next
 * rendering update, so it does not count as lost yet.
 */
export function focusIfHidden(target: HTMLElement | null): void {
  const active = document.activeElement;
  if (target && active instanceof HTMLElement && active !== document.body && (active.getClientRects().length === 0 || active.closest("[inert]") !== null)) {
    target.focus({ preventScroll: true });
    return;
  }
  focusIfLost(document, target);
}

/** The key nearest `key` in its group that is still enabled, the next one first. */
export function nearestEnabledKey(key: Element): HTMLButtonElement | null {
  const enabled = (element: Element | null): element is HTMLButtonElement => element?.tagName === "BUTTON" && !(element as HTMLButtonElement).disabled;
  for (let next = key.nextElementSibling; next; next = next.nextElementSibling) if (enabled(next)) return next;
  for (let previous = key.previousElementSibling; previous; previous = previous.previousElementSibling) if (enabled(previous)) return previous;
  return null;
}

/**
 * Hands the focus of a key just disabled to the nearest key still enabled
 * (else `fallback`). Focus still on the key counts as lost: current Chromium
 * (154) keeps a just-disabled element focused until its next rendering
 * update, after the layout effect that calls this, and only then blurs it to
 * the page (relatedTarget null; older builds blur it at once, which
 * focusIfLost covers). Focus the user put elsewhere stays. Returns whether
 * it moved focus.
 */
export function handOffDisabledKeyFocus(doc: FocusDocument, key: Element, fallback: HTMLElement | null): boolean {
  const target = nearestEnabledKey(key) ?? fallback;
  if (!target || doc.activeElement !== key) return focusIfLost(doc, target);
  target.focus({ preventScroll: true });
  return true;
}

/**
 * How much of the toolbar row's labels fit (`data-fit`, app/sidebar.css):
 * all (0), New's + alone (1), then the tabs' icons alone, or below the
 * sessions the brand's versions in a smaller type (2): the brand itself is
 * never cut. Measured, not a fixed width, since the labels' widths change
 * with the language; on the row itself, before paint, again whenever it
 * resizes or `labels` change. The returned fit is for what the row's size
 * does not show: the brand's text changing its width.
 */
export function useHeaderFit(ref: RefObject<HTMLElement | null>, labels: string): void {
  const fit = useCallback(() => {
    const header = ref.current;
    if (!header) return;
    for (const level of ["0", "1", "2"]) {
      header.dataset.fit = level;
      if (header.scrollWidth <= header.clientWidth) return;
    }
  }, [ref]);
  useLayoutEffect(() => {
    const header = ref.current;
    if (!header) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(header);
    return () => observer.disconnect();
  }, [ref, fit, labels]);
}

/**
 * The start of the viewer's local day (lib/session-tree.ts
 * startOfLocalDay()), moved on just after local midnight, and again when the
 * page is shown: a sleeping laptop's timer may fire late or not at all.
 */
export function useLocalDayStart(): number {
  const [day, setDay] = useState(() => startOfLocalDay(Date.now()));
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      const now = Date.now();
      const start = startOfLocalDay(now);
      setDay(start);
      const tomorrow = new Date(start);
      tomorrow.setDate(tomorrow.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(update, tomorrow.getTime() - now + 1000);
    };
    update();
    const onVisible = () => { if (document.visibilityState === "visible") update(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return day;
}

/** A menu placed below (or above) a button, lined up with one of its edges. */
export function buttonAnchor(element: HTMLElement, align: "start" | "end"): SidebarMenuAnchor {
  const rect = element.getBoundingClientRect();
  return { kind: "rect", rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }, align };
}

export function FileExplorerPlacement({ target, children }: { target?: HTMLElement | null; children: ReactNode }) {
  return target ? createPortal(children, target) : children;
}
