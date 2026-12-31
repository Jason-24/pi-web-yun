import { useEffect, useRef, useState } from "react";
import type { ExtensionUiRequest } from "@/lib/types";
import { normalizeCustomPanelLines, stripAnsi } from "@/lib/ansi";
import { applyTerminalModifiers, terminalExtraKeySequence, type TerminalExtraKey } from "@/lib/terminal-extra-keys";
import { useTerminalColumns, useTerminalRows } from "@/hooks/useTerminalColumns";
import { useI18n } from "@/hooks/useI18n";
import { TerminalExtraKeys, useTerminalExtraKeysVisible, useTerminalModifiers } from "./TerminalExtraKeys";
import { CustomUiKeyInput } from "./CustomUiKeyInput";
import { PluginUiCard } from "./PluginUiCard";
import { AnsiText } from "./AnsiText";
import { ExtensionWaitingCount } from "./ExtensionDialog";
type ExtensionCustomRequest = Extract<ExtensionUiRequest, { method: "custom" }>;

const CUSTOM_UI_RESIZE_DELAY_MS = 120;

export function ExtensionCustomPanel({
  request,
  waitingCount,
  onInput,
  onResize,
  card,
}: {
  request: ExtensionCustomRequest;
  /** Further custom panels queued behind this one; each opens after this one closes. */
  waitingCount: number;
  onInput: (request: ExtensionCustomRequest, data: string) => void;
  /**
   * The panel holds this many terminal columns, and rows when it fills the chat area
   * (`request.fullscreen`): the component renders again to fit them.
   */
  onResize: (requestId: string, columns: number, rows?: number) => void;
  /** The command's web card draws the request instead of its TUI lines (ADR 0008). */
  card: {
    sessionId: string;
    onAnswer: (requestId: string, value: unknown) => void;
    onMessage: (requestId: string, message: unknown) => void;
    onFallBack: (requestId: string) => void;
  } | null;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [linesElement, setLinesElement] = useState<HTMLPreElement | null>(null);
  const [frameElement, setFrameElement] = useState<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const displayLines = normalizeCustomPanelLines(request.lines);
  // pi renders a component to its terminal's width; here the panel is the terminal, so a
  // phone gets lines it can show whole instead of 92 columns cut off at the edge.
  const columns = useTerminalColumns(linesElement, frameElement);
  // An extension that asked for the whole terminal (`overlayOptions` 100% wide and tall) gets the
  // whole chat area, as pi's TUI gives it the screen: the panel is as tall as the area, so its rows
  // are what the area holds. A card lays itself out.
  const fullscreen = request.fullscreen === true && !card;
  const rows = useTerminalRows(fullscreen ? linesElement : null);
  const requestId = request.id;
  useEffect(() => {
    if (columns === null) return;
    // A window dragged narrower reports once it settles, not on every column it passes.
    const timer = setTimeout(
      () => onResize(requestId, columns, fullscreen && rows !== null ? rows : undefined),
      CUSTOM_UI_RESIZE_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [requestId, columns, rows, fullscreen, onResize]);
  const summary = displayLines.map(stripAnsi).find((line) => line.trim())?.trim();
  // A phone's soft keyboard has no arrows or Esc, which most panels navigate with.
  // The panel is keyed by its request, so a pending CTRL or ALT ends with it.
  const showExtraKeys = useTerminalExtraKeysVisible();
  const { modifiers, consumeModifiers, toggleModifier } = useTerminalModifiers();
  const sendTyped = (data: string) => onInput(request, applyTerminalModifiers(data, consumeModifiers()));
  // pi's TUI never turns on application cursor mode, so the terminal it runs in sends
  // CSI arrows (`ESC [ A`), as a hardware arrow key does here (toTerminalKeyData).
  const sendExtraKey = (key: TerminalExtraKey) => onInput(request, terminalExtraKeySequence(key, consumeModifiers(), false));

  // On a phone the extra keys navigate; focusing the input would open the soft keyboard
  // over the panel. A tap on the panel still focuses it for typing.
  useEffect(() => {
    if (!collapsed && !card && !showExtraKeys) inputRef.current?.focus();
  }, [card, collapsed, showExtraKeys]);

  return (
    <div
      ref={setFrameElement}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 95,
        display: "flex",
        alignItems: collapsed ? "flex-start" : "center",
        justifyContent: "center",
        padding: fullscreen && !collapsed ? 0 : 20,
        pointerEvents: "none",
      }}
    >
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          style={{
            pointerEvents: "auto",
            display: "flex",
            alignItems: "center",
            gap: 10,
            maxWidth: "min(920px, 100%)",
            width: "100%",
            padding: "10px 12px",
            border: "1px solid var(--border)",
            borderRadius: 8,
            background: "var(--bg)",
            boxShadow: "0 12px 32px rgba(0,0,0,0.18)",
            color: "var(--text)",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 650, color: "var(--accent)", flexShrink: 0 }}>
            {t("chat.extensionPending")}
          </span>
          <span style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>
            {t("chat.extensionPanel")}
          </span>
          {summary && (
            <span style={{ fontSize: 12, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "34%", flexShrink: 1 }}>
              {summary}
            </span>
          )}
          <ExtensionWaitingCount count={waitingCount} />
          <span style={{ fontSize: 12, color: "var(--text-muted)", flexShrink: 0 }}>
            {t("chat.extensionExpand")}
          </span>
        </button>
      ) : (
      <div
        role="dialog"
        className="extension-custom-panel motion-open-dialog"
        onClick={(event) => {
          if (!card && !(event.target as HTMLElement).closest("button")) inputRef.current?.focus();
        }}
        style={{
          pointerEvents: "auto",
          position: "relative",
          // The extension already wrapped its lines to the width it asked for; show them
          // whole when that is wider than the usual 920px instead of scrolling sideways.
          // A card lays itself out in the usual width.
          width: fullscreen ? "100%" : card ? "min(920px, 100%)" : "max-content",
          minWidth: fullscreen ? 0 : "min(920px, 100%)",
          maxWidth: "100%",
          ...(fullscreen ? { height: "100%" } : { maxHeight: "min(760px, 100%)" }),
          display: "flex",
          flexDirection: "column",
          border: "1px solid var(--border)",
          borderRadius: fullscreen ? 0 : 8,
          background: "var(--bg)",
          boxShadow: fullscreen ? "none" : "0 20px 60px rgba(0,0,0,0.28)",
          overflow: "hidden",
          outline: "none",
        }}
      >
        {!card && <CustomUiKeyInput ref={inputRef} onData={sendTyped} />}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
           <div style={{ color: "var(--text)", fontSize: 13, fontWeight: 650 }}>{t("chat.extensionPanel")}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ExtensionWaitingCount count={waitingCount} />
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-expanded={true}
              title={t("chat.extensionCollapse")}
              aria-label={t("chat.extensionCollapse")}
              style={{
                display: "grid",
                placeItems: "center",
                width: 28,
                height: 28,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text-muted)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="2 3.5 5 6.5 8 3.5" />
              </svg>
            </button>
            <button
              // A card closes as its own cancel() would. A TUI component gets Esc: pi's cancel key,
              // the one extensions listen for (pi-system-prompt closes on Esc or q, not Ctrl+C).
              // One that ignores it stays open, so its keys go back to it.
              onClick={() => {
                if (card) {
                  card.onAnswer(request.id, undefined);
                  return;
                }
                onInput(request, "\x1b");
                inputRef.current?.focus();
              }}
              style={{
                padding: "5px 9px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text-muted)",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
               {t("chat.close")}
            </button>
          </div>
        </div>
        {card ? (
          <div style={{ minHeight: 0, overflow: "auto" }}>
            <PluginUiCard
              sessionId={card.sessionId}
              request={request}
              title={summary || t("chat.extensionPanel")}
              onAnswer={card.onAnswer}
              onMessage={card.onMessage}
              onFallBack={card.onFallBack}
            />
          </div>
        ) : (
          <pre
            ref={setLinesElement}
            style={{
              margin: 0,
              padding: 14,
              minHeight: 0,
              // A fullscreen panel is as tall as the area: its lines are drawn to fill it.
              ...(fullscreen ? { flex: 1 } : {}),
              overflow: "auto",
              background: "var(--bg-panel)",
              color: "var(--text)",
              fontFamily: "var(--font-mono)",
              fontSize: 13,
              lineHeight: 1.45,
              whiteSpace: "pre",
            }}
          >
            <AnsiText text={displayLines.join("\n")} cells />
          </pre>
        )}
        {!card && showExtraKeys && <TerminalExtraKeys modifiers={modifiers} onKey={sendExtraKey} onToggleModifier={toggleModifier} enterKey />}
      </div>
      )}
    </div>
  );
}
