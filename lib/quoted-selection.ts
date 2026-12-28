/**
 * Selected text as a Markdown blockquote, then a blank line to type after. Text
 * from a file is headed by the file's path: unlike the transcript's, the agent
 * may never have read it.
 */
export function buildQuotedSelection(text: string, filePath?: string): string {
  // The preview keeps the first line's indentation when a selection starts in code.
  const content = filePath ? text.trimEnd() : text.trim();
  const quote = content.split(/\r?\n/).map((line) => `> ${line}`).join("\n");
  return `${filePath ? `${filePath}:\n\n` : ""}${quote}\n\n`;
}

/** Place the toolbar below the text, flipping above it near the viewport's bottom. */
export function quotePopoverPosition(
  selection: { top: number; bottom: number; centerX: number },
  popover: { width: number; height: number },
  viewport: { top: number; left: number; width: number; height: number },
) {
  const gap = 8;
  const below = selection.bottom + gap;
  const above = selection.top - gap - popover.height;
  const maxTop = viewport.top + viewport.height - gap - popover.height;
  const maxLeft = viewport.left + viewport.width - gap - popover.width;
  const top = below > maxTop && above >= viewport.top + gap ? above : below;
  return {
    top: Math.max(viewport.top + gap, Math.min(top, maxTop)),
    left: Math.max(viewport.left + gap, Math.min(selection.centerX - popover.width / 2, maxLeft)),
  };
}

/** What goes before a quote inserted after `before`, so the quote starts a paragraph of its own. */
export function quoteSeparator(before: string): string {
  if (!before.trim() || before.endsWith("\n\n")) return "";
  return before.endsWith("\n") ? "\n" : "\n\n";
}

/**
 * Q quotes the selection while the popover offers it, as in DeepWiki (#2073):
 * the letter alone, never typed into a field, so it follows the keyboard layout.
 */
export function isQuoteKey(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EventTarget | null;
}): boolean {
  if (event.key !== "q" && event.key !== "Q") return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  return !target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
}
