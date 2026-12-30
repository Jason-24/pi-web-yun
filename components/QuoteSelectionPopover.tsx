"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { buildQuotedSelection, isQuoteKey, quotePopoverPosition } from "@/lib/quoted-selection";
import { useI18n } from "@/hooks/useI18n";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { errorMessage } from "@/lib/errors";

export interface QuoteSelectionPopoverProps {
  /** The transcript or file preview a selection must sit in for the popover to offer it. */
  rootRef: RefObject<HTMLElement | null>;
  chatInputRef?: RefObject<ChatInputHandle | null>;
  /** The file the text is from, named above the quote. */
  filePath?: string;
  /** Called before the composer takes the quote: a panel over the composer leaves. */
  revealComposer?: () => void;
  /** Ask in side chat; absent where a side chat cannot start (a side chat itself). */
  startSideChat?: (prompt: string, quote: string) => Promise<string | null | undefined>;
}

function selectedRange(): Range | null {
  const selection = window.getSelection();
  return selection?.rangeCount ? selection.getRangeAt(0) : null;
}

function sameRange(a: Range | null, b: Range | null): boolean {
  if (!a || !b) return a === b;
  return a.startContainer === b.startContainer && a.startOffset === b.startOffset
    && a.endContainer === b.endContainer && a.endOffset === b.endOffset;
}

/**
 * A drag that starts in the transcript and leaves it selects on into the
 * composer or the sidebar. Ends that selection at the transcript's edge, so
 * what is highlighted is what gets quoted.
 */
function keepSelectionInside(selection: Selection, root: HTMLElement): void {
  const { anchorNode, focusNode } = selection;
  if (!anchorNode || !focusNode || !root.contains(anchorNode) || root.contains(focusNode)) return;
  const before = root.compareDocumentPosition(focusNode) & Node.DOCUMENT_POSITION_PRECEDING;
  selection.extend(root, before ? 0 : root.childNodes.length);
}

/**
 * The selected-text popover (Settings › General). Its state lives here, not in
 * ChatWindow: a selection made or cleared re-renders this popover alone, never
 * the transcript, whose render grows with every loaded turn.
 */
export function QuoteSelectionPopover({ rootRef, chatInputRef, filePath, revealComposer, startSideChat }: QuoteSelectionPopoverProps) {
  const { t } = useI18n();
  const [quotedSelection, setQuotedSelection] = useState<{
    text: string;
    top: number;
    bottom: number;
    centerX: number;
  } | null>(null);
  const [quoteInputOpen, setQuoteInputOpen] = useState(false);
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quotePopoverRef = useRef<HTMLDivElement | null>(null);
  const quoteChatInputRef = useRef<ChatInputHandle | null>(null);
  const closeQuotedSelection = useCallback(() => {
    setQuotedSelection(null);
    setQuoteInputOpen(false);
    setQuoteError(null);
  }, []);

  useEffect(() => {
    if (quoteInputOpen) return;
    // Pointer and keyboard releases take precedence over the selectionchange
    // fallback used by touch handles. Remember dismissed ranges too: a delayed
    // event for the same selection must not reopen the toolbar after Escape.
    let selectionTimer: ReturnType<typeof setTimeout> | null = null;
    let handled: Range | null = null;
    let dragging = false;
    const cancelTimer = () => {
      if (selectionTimer !== null) clearTimeout(selectionTimer);
      selectionTimer = null;
    };
    const syncQuotedSelection = (defer = false) => {
      cancelTimer();
      const root = rootRef.current;
      const selection = window.getSelection();
      if (!root || !selection?.rangeCount || selection.isCollapsed || !root.contains(selection.anchorNode)) {
        if (handled) setQuotedSelection(null);
        handled = null;
        return;
      }
      if (dragging || sameRange(handled, selection.getRangeAt(0))) return;
      if (defer) {
        selectionTimer = setTimeout(syncQuotedSelection, 160);
        return;
      }
      keepSelectionInside(selection, root);
      const range = selection.getRangeAt(0);
      handled = range.cloneRange();
      if (range.collapsed || !root.contains(range.commonAncestorContainer)) {
        setQuotedSelection(null);
        return;
      }
      const start = range.startContainer;
      const inCode = filePath && (start instanceof Element ? start : start.parentElement)?.closest("pre");
      const text = inCode ? selection.toString().trimEnd() : selection.toString().trim();
      if (!text) {
        setQuotedSelection(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setQuotedSelection(null);
        return;
      }
      setQuotedSelection({
        text,
        top: rect.top,
        bottom: rect.bottom,
        centerX: rect.left + rect.width / 2,
      });
    };
    // A press that left the selection as it was is no drag: outside the
    // transcript a click with an old selection still on the page, inside it a
    // click on the selected text, which clears it only after this event. A
    // right click keeps the selection, and a tap may be what ends a touch one.
    let before: Range | null = null;
    const rememberSelection = (event: PointerEvent) => {
      cancelTimer();
      dragging = event.pointerType === "mouse" && event.button === 0;
      before = selectedRange()?.cloneRange() ?? null;
      // The browser can coalesce the selectionchange for a cleared range
      // with the next drag. Selecting the same text again is a new gesture.
      if (!sameRange(before, handled)) handled = null;
    };
    const onPointerUp = (event: PointerEvent) => {
      dragging = false;
      if (event.target instanceof Node && quotePopoverRef.current?.contains(event.target)) return;
      const root = rootRef.current;
      const releasedInside = !!root && event.target instanceof Node && root.contains(event.target);
      const click = event.pointerType === "mouse" && event.button === 0;
      if ((!releasedInside || click) && sameRange(before, selectedRange())) return;
      // The anchor determines ownership, even for a release outside the file.
      syncQuotedSelection();
    };
    const cancelDrag = () => { dragging = false; };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!dragging && (event.shiftKey || event.key === "Shift" || event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End")) {
        syncQuotedSelection();
      }
    };
    const onSelectionChange = () => syncQuotedSelection(true);
    document.addEventListener("pointerdown", rememberSelection, true);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("blur", cancelDrag);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      cancelTimer();
      document.removeEventListener("pointerdown", rememberSelection, true);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", cancelDrag);
      window.removeEventListener("blur", cancelDrag);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [rootRef, quoteInputOpen, filePath]);

  useEffect(() => {
    if (!quoteInputOpen || !quotedSelection) return;
    quoteChatInputRef.current?.insertIfEmpty(buildQuotedSelection(quotedSelection.text, filePath));
  }, [quoteInputOpen, quotedSelection, filePath]);

  useLayoutEffect(() => {
    const popover = quotePopoverRef.current;
    if (!popover || !quotedSelection) return;
    const viewport = window.visualViewport;
    const position = () => {
      const rect = popover.getBoundingClientRect();
      const { top, left } = quotePopoverPosition(quotedSelection, rect, {
        top: viewport?.offsetTop ?? 0,
        left: viewport?.offsetLeft ?? 0,
        height: viewport?.height ?? window.innerHeight,
        width: viewport?.width ?? window.innerWidth,
      });
      popover.style.top = `${top}px`;
      popover.style.left = `${left}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(popover);
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, [quotedSelection, quoteInputOpen, quoteError]);

  const quoteSelectionHere = useCallback(() => {
    if (!quotedSelection) return;
    revealComposer?.();
    chatInputRef?.current?.insertQuote(buildQuotedSelection(quotedSelection.text, filePath));
    // No `removeAllRanges()` here: inserting focuses the composer, and that
    // focus already collapses the page's selection. Calling it afterwards also
    // clears the composer's own selection and drops its caret to offset 0
    // (#1319), so the quote would be typed in front of instead of after.
    closeQuotedSelection();
  }, [chatInputRef, quotedSelection, filePath, revealComposer, closeQuotedSelection]);

  useEffect(() => {
    if (!quotedSelection) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!quoteInputOpen && !quotePopoverRef.current?.contains(event.target as Node)) closeQuotedSelection();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (isQuoteKey(event)) {
        if (quoteInputOpen) return;
        event.preventDefault();
        quoteSelectionHere();
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!quoteSubmitting) closeQuotedSelection();
    };
    const onScroll = (event: Event) => {
      if (quoteInputOpen || !(event.target instanceof Node)) return;
      // Only dismiss when the scroller can move the selected text. A sibling
      // such as the file tab strip may still be scrolling into place.
      if (selectedRange()?.intersectsNode(event.target)) closeQuotedSelection();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [quotedSelection, quoteInputOpen, quoteSubmitting, closeQuotedSelection, quoteSelectionHere]);

  const askSelectionInSideChat = useCallback(async (prompt: string) => {
    if (!startSideChat || quoteSubmitting || !prompt.trim() || !quotedSelection) return;
    setQuoteSubmitting(true);
    setQuoteError(null);
    try {
      const refusal = await startSideChat(prompt, quotedSelection.text);
      if (!refusal) {
        closeQuotedSelection();
        return;
      }
      quoteChatInputRef.current?.restoreSubmission(prompt);
      setQuoteError(refusal);
    } catch (error) {
      quoteChatInputRef.current?.restoreSubmission(prompt);
      setQuoteError(errorMessage(error));
    } finally {
      setQuoteSubmitting(false);
    }
  }, [quotedSelection, quoteSubmitting, closeQuotedSelection, startSideChat]);

  if (!quotedSelection) return null;
  return createPortal(
    <div
      ref={quotePopoverRef}
      role={quoteInputOpen ? "dialog" : "toolbar"}
      className="motion-open-down"
      aria-label={t(quoteInputOpen ? "chat.newQuoteChat" : "chat.selectionActions")}
      style={{
        position: "fixed",
        top: quotedSelection.top,
        left: quotedSelection.centerX,
        zIndex: 260,
        display: "flex",
        flexWrap: "wrap",
        gap: 3,
        width: quoteInputOpen ? "min(420px, calc(100vw - 16px))" : undefined,
        maxWidth: "calc(100vw - 16px)",
        maxHeight: "calc(var(--app-viewport-height, 100dvh) - 16px)",
        overflowY: "auto",
        padding: quoteInputOpen ? 12 : 3,
        border: "1px solid var(--border)",
        borderRadius: 6,
        background: "var(--bg)",
        boxShadow: "0 2px 10px rgba(0,0,0,0.12)",
      }}
    >
      {quoteInputOpen ? (
        <fieldset
          disabled={quoteSubmitting}
          aria-busy={quoteSubmitting}
          style={{ width: "100%", minWidth: 0, margin: 0, padding: 0, border: "none", display: "flex", flexDirection: "column", gap: 10 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600 }}>{t("chat.askInSideChat")}</span>
            <button type="button" className="file-viewer-icon-button" title={t("i18n.close")} aria-label={t("i18n.close")} disabled={quoteSubmitting} onClick={closeQuotedSelection} style={{ border: "none" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
          </div>
          <ChatInput
            ref={quoteChatInputRef}
            compact
            onSend={askSelectionInSideChat}
            onAbort={closeQuotedSelection}
            isStreaming={false}
          />
          {quoteError && <div role="alert" style={{ color: "var(--danger)", fontSize: 12, overflowWrap: "anywhere" }}>{quoteError}</div>}
        </fieldset>
      ) : <>
      <button
        type="button"
        className="file-viewer-icon-button"
        title={`${t("chat.quoteSelection")} (Q)`}
        aria-label={t("chat.quoteSelection")}
        aria-keyshortcuts="Q"
        onPointerDown={(event) => event.preventDefault()}
        onClick={quoteSelectionHere}
        style={{ width: "auto", height: 35, flex: "0 0 auto", gap: 5, padding: "0 10px", border: "none", fontSize: 12, fontWeight: 500 }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
          <path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
        </svg>
        <span>{t("chat.quoteSelection")}</span>
        <kbd className="quote-shortcut" aria-hidden="true">Q</kbd>
      </button>
      {startSideChat && (
        <button
          type="button"
          className="file-viewer-icon-button"
          title={t("chat.askInSideChat")}
          aria-label={t("chat.askInSideChat")}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => { setQuoteInputOpen(true); window.getSelection()?.removeAllRanges(); }}
          style={{ width: "auto", height: 35, flex: "0 0 auto", gap: 5, padding: "0 10px", border: "none", fontSize: 12, fontWeight: 500 }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-8 8H5.5a2 2 0 0 1-1.4-3.4A8 8 0 1 1 21 12z" />
          </svg>
          <span>{t("chat.askInSideChat")}</span>
        </button>
      )}
      </>}
    </div>,
    document.body,
  );
}
