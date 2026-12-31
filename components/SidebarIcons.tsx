import type { ReactNode } from "react";
import { UiIcon } from "./UiIcon";

/**
 * Small stroke icons for the session sidebar: rows, group headers, menus and
 * the files tab. Stroked with `currentColor`, so the parent's
 * color (muted, dim, accent, danger) decides how they look. Decorative by
 * default (`aria-hidden`); pass `label` when the icon is the only thing that
 * says what it means (the running spinner in a row's status slot).
 */
export interface SidebarIconProps {
  /** Rendered width and height in px. */
  size?: number;
  className?: string;
  /** Accessible name; makes the icon an image instead of decoration. */
  label?: string;
}

/** Two collaborators, shared by the workspace rail and Agents settings. */
export function AgentsIcon(props: SidebarIconProps & { strokeWidth?: number }) {
  return <UiIcon name="people" size={13} {...props} />;
}

export function HistoryIcon(props: SidebarIconProps & { strokeWidth?: number }) {
  return <UiIcon name="history" size={13} {...props} />;
}

function SidebarIcon({ size = 13, className, label, strokeWidth = 2, children }: SidebarIconProps & {
  strokeWidth?: number;
  children: ReactNode;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {children}
    </svg>
  );
}

export function PlusIcon(props: SidebarIconProps) {
  return <UiIcon name="plus" size={13} {...props} />;
}

/** Horizontal dots: the "⋯" of a row or group. */
export function MoreIcon(props: SidebarIconProps) {
  return <UiIcon name="more" size={13} {...props} />;
}

export function ArchiveIcon(props: SidebarIconProps) {
  return <UiIcon name="archive" size={13} {...props} />;
}

export function RestoreIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </SidebarIcon>
  );
}

export function PinIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M12 17v5" />
      <path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </SidebarIcon>
  );
}

export function PinOffIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M12 17v5" />
      <path d="M15 9.3V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8.5" />
      <path d="m2 2 20 20" />
      <path d="M9 9v1.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h11" />
    </SidebarIcon>
  );
}

/**
 * Points right; a class on it turns it down for an expanded section. Section
 * headers pass `strokeWidth={2.5}` to keep a 1.5px line at 12px, as
 * firm as their bold label. Elsewhere (menus, the archive's Back, the
 * pickers) it keeps the stroke of the icons beside it.
 */
export function ChevronIcon(props: SidebarIconProps & { strokeWidth?: number }) {
  return <UiIcon name="next" size={13} {...props} />;
}

export function BranchIcon(props: SidebarIconProps) {
  return <UiIcon name="branch" size={13} {...props} />;
}

export function ConversationBranchesIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props} strokeWidth={1.7}>
      <path d="M14.5 7V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2v2l2.5-2" />
      <path d="M11 9h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v2.5L16.5 18H11a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z" />
      <path d="M12 13.5h5.5" />
    </SidebarIcon>
  );
}

/** Two branches from one stem: a row's "Fork" (BranchIcon stands for a worktree's branch). */
export function ForkIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="12" cy="19" r="2.5" />
      <path d="M6 7.5v1.5a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7.5" />
      <path d="M12 12v4.5" />
    </SidebarIcon>
  );
}

/** An arrow leaving a box: a session row's "Open in new tab" (a browser tab, not a copy). */
export function OpenInNewTabIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M14 4h6v6" />
      <path d="M20 4 11 13" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </SidebarIcon>
  );
}

export function TrashIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M3 6h18" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </SidebarIcon>
  );
}

export function PencilIcon(props: SidebarIconProps) {
  return <SidebarIcon {...props}><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></SidebarIcon>;
}

/** Filled dot: "mark as unread". */
export function DotIcon(props: SidebarIconProps) {
  return <SidebarIcon {...props}><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" /></SidebarIcon>;
}

/** Hollow dot: "mark as read". */
export function DotOutlineIcon(props: SidebarIconProps) {
  return <SidebarIcon {...props}><circle cx="12" cy="12" r="4.5" /></SidebarIcon>;
}

export function CheckIcon(props: SidebarIconProps) {
  return <UiIcon name="check" size={13} {...props} />;
}

export function CloseIcon(props: SidebarIconProps) {
  return <UiIcon name="close" size={13} {...props} />;
}

export function SidebarToggleIcon({ open, ...props }: SidebarIconProps & { open: boolean }) {
  return <UiIcon name={open ? "sidebar-close" : "sidebar"} size={13} {...props} />;
}

export function FolderIcon({ open = false, ...props }: SidebarIconProps & { open?: boolean }) {
  return <UiIcon name={open ? "folder-open" : "folder"} size={13} {...props} />;
}

export function ComposeIcon(props: SidebarIconProps) {
  return <UiIcon name="compose" size={13} {...props} />;
}

export function FileIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5" />
    </SidebarIcon>
  );
}

/** Opens something in the right panel; `filled` while it is open there. */
export function SidePanelIcon({ filled, ...props }: SidebarIconProps & { filled?: boolean }) {
  return (
    <SidebarIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
      {filled && <path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4z" fill="currentColor" />}
    </SidebarIcon>
  );
}

export function FolderPlusIcon(props: SidebarIconProps) {
  return <UiIcon name="folder-plus" size={13} {...props} />;
}

/** The folder with an arrow out of it: in the OS file manager, outside Pi Web. */
export function FolderOpenIcon(props: SidebarIconProps) {
  return (
    <SidebarIcon {...props}>
      <path d="M21 12.5V9.9a2 2 0 0 0-2-2h-8.7L8.4 6H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h7" />
      <path d="M16 19h5m0 0v-5m0 5-6-6" />
    </SidebarIcon>
  );
}

export function TerminalIcon(props: SidebarIconProps) {
  return <UiIcon name="terminal" size={13} {...props} />;
}

export function ClockIcon(props: SidebarIconProps) {
  return <UiIcon name="clock" size={13} {...props} />;
}

export function SearchIcon(props: SidebarIconProps) {
  return <UiIcon name="search" size={13} {...props} />;
}

export function UploadIcon(props: SidebarIconProps) {
  return <UiIcon name="upload" size={13} {...props} />;
}

export function DownloadIcon(props: SidebarIconProps) {
  return <UiIcon name="download" size={13} {...props} />;
}

export function CopyIcon(props: SidebarIconProps) {
  return <UiIcon name="copy" size={13} {...props} />;
}

export function RefreshIcon(props: SidebarIconProps) {
  return <UiIcon name="refresh" size={13} {...props} />;
}

/** Git changes: a commit on a line. */
export function ChangesIcon(props: SidebarIconProps) {
  return <UiIcon name="commit" size={13} {...props} />;
}

/** What the file tree lists: the files tab's ignored-files switch. */
export function EyeIcon(props: SidebarIconProps) {
  return <UiIcon name="eye" size={13} {...props} />;
}

export function MessageIcon(props: SidebarIconProps) {
  return <UiIcon name="chat" size={13} {...props} />;
}

/** "@ mention in chat": the files tab's and the file viewer's insert-a-reference button. */
/**
 * The file tree's quick Mention: the @ followed by two text lines ("@path"),
 * wider than the square icons so its button is an easier target. The same
 * 24-high grid, 40 wide.
 */
export function MentionPathIcon({ size = 13, className }: { size?: number; className?: string }) {
  return (
    <svg width={Math.round((size * 40) / 24)} height={size} viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
      <path d="M28 9h10M28 15h7" />
    </svg>
  );
}

export function MentionIcon({ size = 11, ...props }: SidebarIconProps) {
  return <UiIcon name="mention" size={size} {...props} />;
}

/**
 * The running-agent spinner. It turns through the `sidebar-spin` class
 * (app/sidebar-menu.css), which stands still under prefers-reduced-motion.
 */
export function SpinnerIcon({ className, ...props }: SidebarIconProps) {
  return (
    <SidebarIcon {...props} strokeWidth={2.8} className={className ? `sidebar-spin ${className}` : "sidebar-spin"}>
      <path d="M21 12a9 9 0 1 1-3.8-7.4" />
    </SidebarIcon>
  );
}
