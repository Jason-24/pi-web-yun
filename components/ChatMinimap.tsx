"use client";

import { createContext, memo, useContext, useEffect, useRef, useState, useCallback, useMemo, type CSSProperties, type RefObject } from "react";
import ReactMarkdown, { type Options as ReactMarkdownOptions } from "react-markdown";
import {
  markdownRemarkPlugins,
  normalizeDisplayMath,
  rehypeMath,
} from "@/lib/markdown";
import { outlineBlocks } from "@/lib/markdown-blocks";
import { isHiddenCustomMessage } from "@/lib/message-display";
import type { AgentMessage, CustomMessage } from "@/lib/types";
import { useI18n } from "@/hooks/useI18n";
import { useLazyMarkdownPlugins } from "@/hooks/useLazyMarkdownPlugins";
import { getUserPreview, useTurnNavigation, type NodeInfo } from "@/hooks/useTurnNavigation";
import styles from "./ChatMinimap.module.css";
import { EntryLabelIcon } from "./EntryLabel";

export { countToolCalls } from "@/hooks/useTurnNavigation";

interface Props {
  messages: AgentMessage[];
  /** The reply being streamed, read when the turns are measured: it never re-renders the minimap. */
  getStreamingMessage: () => Partial<AgentMessage> | null;
  scrollContainer: RefObject<HTMLDivElement | null>;
  jumpTo: (top: number, behavior: ScrollBehavior) => void;
  /** Each message's React key, index for index with `messages`, and the rows on screen by it. */
  messageKeys: readonly string[];
  rowElements: ReadonlyMap<string, HTMLDivElement>;
  /** Turns of the branch the server has not sent yet: numbers continue from it (#791). */
  turnsBefore: number;
  /** ChatWindow's getTurnAnchors() over `messages`: the minimap groups as it renders. */
  turnAnchors: readonly boolean[];
  /** Each message's entry labels, index for index with `messages`. */
  messageLabels?: readonly (readonly string[] | undefined)[];
}

const MAX_NODE_GAP = 10;
const MINIMAP_PADDING = 28;
const PREVIEW_HIDE_DELAY = 250;

interface OutlineActions {
  onHeadingClick?: (headingIndex: number) => void;
  onAnswerClick?: () => void;
}

// A turn's DOM targets can change on remeasurement without changing its text.
// Only the jump buttons need the latest handlers, not the Markdown parser.
const OutlineActionsContext = createContext<OutlineActions>({});

function PreviewParagraph({ children }: { children?: React.ReactNode }) {
  const { onAnswerClick } = useContext(OutlineActionsContext);
  return <button type="button" className={styles.paragraph} dir="auto" onClick={onAnswerClick}>{children}</button>;
}

function PreviewHeading({
  level,
  children,
  headingIndex,
  className,
}: {
  level: 1 | 2 | 3;
  children: React.ReactNode;
  headingIndex: number | null;
  className: string;
}) {
  const { onHeadingClick } = useContext(OutlineActionsContext);
  return (
    <button
      type="button"
      className={className}
      dir="auto"
      data-level={level}
      data-preview-heading-index={headingIndex ?? undefined}
      disabled={headingIndex === null || !onHeadingClick}
      onClick={(event) => {
        event.stopPropagation();
        if (headingIndex !== null) onHeadingClick?.(headingIndex);
      }}
    >
      {children}
    </button>
  );
}

interface PreviewAstNode {
  type?: string;
  depth?: number;
  value?: string;
  children?: PreviewAstNode[];
  data?: {
    hProperties?: Record<string, unknown>;
  };
}

/**
 * Each Markdown heading's place among the h1-h3 the transcript renders, which is
 * what a jump counts (`useTurnNavigation()`). Headings the outline leaves out
 * count too: one in a quote or a list, and a raw `<h2>`.
 */
function renderedHeadingIndexes(nodes: readonly PreviewAstNode[]): Map<PreviewAstNode, number> {
  const indexes = new Map<PreviewAstNode, number>();
  let next = 0;
  const visit = (node: PreviewAstNode) => {
    // A footnote's text renders at the reply's end.
    if (node.type === "footnoteDefinition") return;
    if (node.type === "heading" && typeof node.depth === "number" && node.depth <= 3) indexes.set(node, next++);
    else if (node.type === "html") next += node.value?.replace(/<!--[\s\S]*?-->/g, "").match(/<h[1-3](?=[\s/>])/gi)?.length ?? 0;
    node.children?.forEach(visit);
  };
  nodes.forEach(visit);
  return indexes;
}

function remarkPreviewOutline() {
  return (tree: { children?: PreviewAstNode[] }) => {
    if (!Array.isArray(tree.children)) return;
    const indexes = renderedHeadingIndexes(tree.children);
    const headings = tree.children.filter((node) => (
      node.type === "heading" && typeof node.depth === "number" && node.depth <= 3
    ));
    if (headings.length > 0) {
      headings.forEach((node) => {
        node.data = {
          ...node.data,
          hProperties: {
            ...node.data?.hProperties,
            "data-preview-heading-index": indexes.get(node),
          },
        };
      });
      tree.children = headings;
      return;
    }
    tree.children = tree.children.filter((node) => node.type === "paragraph" || node.type === "list").slice(0, 2);
  };
}

const previewRemarkPlugins = [
  ...(markdownRemarkPlugins ?? []),
  remarkPreviewOutline,
];
const previewRehypePlugins: ReactMarkdownOptions["rehypePlugins"] = [
  rehypeMath,
];

function getPreviewHeadingIndex(node: unknown): number | null {
  const properties = (node as { properties?: Record<string, unknown> } | undefined)?.properties;
  const value = properties?.dataPreviewHeadingIndex ?? properties?.["data-preview-heading-index"];
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

export const AssistantOutline = memo(function AssistantOutline({
  markdown,
  onHeadingClick,
  onAnswerClick,
}: OutlineActions & { markdown: string }) {
  const actions = useMemo(() => ({ onHeadingClick, onAnswerClick }), [onHeadingClick, onAnswerClick]);
  return (
    <OutlineActionsContext.Provider value={actions}>
      <OutlineMarkdown markdown={markdown} />
    </OutlineActionsContext.Provider>
  );
});

const OutlineMarkdown = memo(function OutlineMarkdown({ markdown }: { markdown: string }) {
  const outlineMarkdown = useMemo(() => outlineBlocks(normalizeDisplayMath(markdown)), [markdown]);
  const rehypePlugins = useLazyMarkdownPlugins(previewRehypePlugins);
  if (!markdown) return null;
  return (
    <div className={styles.outline}>
      <ReactMarkdown
        remarkPlugins={previewRemarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          h1: ({ children, node }) => <PreviewHeading className={styles.heading} level={1} headingIndex={getPreviewHeadingIndex(node)}>{children}</PreviewHeading>,
          h2: ({ children, node }) => <PreviewHeading className={styles.heading} level={2} headingIndex={getPreviewHeadingIndex(node)}>{children}</PreviewHeading>,
          h3: ({ children, node }) => <PreviewHeading className={styles.heading} level={3} headingIndex={getPreviewHeadingIndex(node)}>{children}</PreviewHeading>,
          h4: () => null,
          h5: () => null,
          h6: () => null,
          p: PreviewParagraph,
          blockquote: () => null,
          ul: ({ children }) => <ul className={styles.markdownList}>{children}</ul>,
          ol: ({ children }) => <ol className={styles.markdownList}>{children}</ol>,
          pre: () => null,
          table: () => null,
          hr: () => null,
          a: ({ children }) => <>{children}</>,
          code: ({ children }) => <>{children}</>,
        }}
      >
        {outlineMarkdown}
      </ReactMarkdown>
    </div>
  );
});

interface ChatMinimapTurnsListProps {
  nodes: readonly NodeInfo[];
  turnsBefore: number;
  activeIndex: number | null;
  touch?: boolean;
  emptyLabel?: string;
  onEarlier: () => void;
  onSelectTurn: (node: NodeInfo) => void;
  onSelectAssistant: (node: NodeInfo, assistantIndex: number) => void;
  onSelectHeading: (node: NodeInfo, assistantIndex: number, headingIndex: number) => void;
}

export const ChatMinimapTurnsList = memo(function ChatMinimapTurnsList({
  nodes,
  turnsBefore,
  activeIndex,
  touch = false,
  emptyLabel,
  onEarlier,
  onSelectTurn,
  onSelectAssistant,
  onSelectHeading,
}: ChatMinimapTurnsListProps) {
  const { t } = useI18n();
  const preview = !touch;
  return (
    <div className={styles.list} data-touch={touch ? "true" : undefined}>
      {turnsBefore > 0 && (
        <button
          type="button"
          className={styles.earlier}
          data-minimap-preview-earlier={preview ? "" : undefined}
          data-turn-earlier={touch ? "" : undefined}
          onClick={onEarlier}
        >
          {t("chatMinimap.earlierTurns", { count: turnsBefore })}
        </button>
      )}
      {nodes.length === 0 && turnsBefore === 0 && emptyLabel ? (
        <div className={styles.empty}>{emptyLabel}</div>
      ) : nodes.map((node) => {
        const isActive = activeIndex === node.index;
        const hidden = isHiddenCustomMessage(node.targetTurn.userMessage);
        return (
          <div
            key={node.index}
            className={styles.turn}
            data-turn-index={node.index}
            data-minimap-preview-index={preview ? node.index : undefined}
            data-located={preview && isActive ? "true" : undefined}
            data-turn-active={touch && isActive ? "" : undefined}
          >
            <span className={styles.number}>
              <span aria-hidden="true">
                {String(turnsBefore + node.index + 1).padStart(2, "0")}
              </span>
              {node.targetTurn.toolCount > 0 && (
                <span
                  className={styles.toolBadge}
                  role="img"
                  title={t("chatMinimap.toolCalls", { count: node.targetTurn.toolCount })}
                  aria-label={t("chatMinimap.toolCalls", { count: node.targetTurn.toolCount })}
                >
                  {node.targetTurn.toolCount > 99 ? "99+" : node.targetTurn.toolCount}
                </span>
              )}
            </span>
            <div className={styles.content}>
              <button
                type="button"
                className={styles.user}
                data-minimap-preview-user={preview ? node.index : undefined}
                aria-current={touch && isActive ? "location" : undefined}
                onClick={() => onSelectTurn(node)}
              >
                <span className={styles.userText}>
                  {hidden
                    ? t("chatMinimap.extensionTurn", {
                      type: (node.targetTurn.userMessage as CustomMessage).customType,
                    })
                    : getUserPreview(node.targetTurn.userMessage)}
                </span>
              </button>
              {node.targetTurn.labels.map((label, labelIndex) => (
                <div key={labelIndex} className={styles.label} data-turn-label="" title={t("chat.entryLabel", { label })}>
                  <EntryLabelIcon size={10} />
                  <span dir="auto">{label}</span>
                </div>
              ))}
              {node.targetTurn.assistantPreviews.map((assistant, assistantIndex) => (
                <div
                  key={assistantIndex}
                  className={styles.assistant}
                  data-turn-assistant={touch ? `${node.index}-${assistantIndex}` : undefined}
                >
                  <button
                    type="button"
                    className={styles.assistantJump}
                    data-minimap-preview-assistant={preview ? `${node.index}-${assistantIndex}` : undefined}
                    onClick={() => onSelectAssistant(node, assistantIndex)}
                    aria-label={t("chatMinimap.locateAssistant")}
                    title={t("chatMinimap.locateAssistant")}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 4v9a4 4 0 0 0 4 4h10m-4-4 4 4-4 4" />
                    </svg>
                  </button>
                  <AssistantOutline
                    markdown={assistant.markdown}
                    onAnswerClick={() => onSelectAssistant(node, assistantIndex)}
                    onHeadingClick={(headingIndex) => (
                      onSelectHeading(node, assistantIndex, headingIndex)
                    )}
                  />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});

interface NodeLayout {
  nodes: NodeInfo[];
  gap: number;
  fillsHeight: boolean;
}

function layoutNodes(allNodes: NodeInfo[], minimapHeight: number): NodeLayout {
  if (allNodes.length === 0) {
    return { nodes: [], gap: MAX_NODE_GAP, fillsHeight: false };
  }

  const height = Math.max(1, minimapHeight);
  const usableHeight = Math.min(180, Math.max(0, height - 2 * MINIMAP_PADDING));
  if (allNodes.length === 1) {
    return {
      nodes: [{ ...allNodes[0], topRatio: Math.max(MINIMAP_PADDING, height / 2) / height }],
      gap: MAX_NODE_GAP,
      fillsHeight: false,
    };
  }

  const naturalGap = usableHeight / (allNodes.length - 1);
  const gap = Math.min(MAX_NODE_GAP, naturalGap);
  const start = Math.max(MINIMAP_PADDING, (height - gap * (allNodes.length - 1)) / 2);
  return {
    nodes: allNodes.map((node, index) => ({
      ...node,
      topRatio: (start + index * gap) / height,
    })),
    gap,
    fillsHeight: naturalGap <= MAX_NODE_GAP,
  };
}

/**
 * Whether the minimap has anything to list: a loaded turn, or turns above the
 * loaded page. A page that starts inside a long turn has only the latter (#2157).
 */
export function minimapHasRows(loadedTurns: number, turnsBefore: number): boolean {
  return loadedTurns > 0 || turnsBefore > 0;
}

export const ChatMinimap = memo(function ChatMinimap({
  messages,
  getStreamingMessage,
  scrollContainer,
  jumpTo,
  messageKeys,
  rowElements,
  turnsBefore,
  turnAnchors,
  messageLabels,
}: Props) {
  const { t } = useI18n();
  const {
    allNodes,
    activeIndex,
    visible,
    scrollToNode,
    scrollToAssistant,
    scrollToHeading,
  } = useTurnNavigation({
    messages,
    turnAnchors,
    messageKeys,
    rowElements,
    scrollContainer,
    jumpTo,
    getStreamingMessage,
    messageLabels,
  });
  const [minimapHeight, setMinimapHeight] = useState(600);
  const [minimapHovered, setMinimapHovered] = useState(false);
  const [mouseYRatio, setMouseYRatio] = useState<number | null>(null);
  const [previewHeight, setPreviewHeight] = useState(180);
  const draggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const nodeLayoutRef = useRef<NodeLayout>({
    nodes: [],
    gap: MAX_NODE_GAP,
    fillsHeight: false,
  });
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const previewHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nodeLayout = useMemo(
    () => layoutNodes(allNodes, minimapHeight),
    [allNodes, minimapHeight],
  );
  const { nodes: positionedNodes, gap: nodeGap } = nodeLayout;
  nodeLayoutRef.current = nodeLayout;

  const selectTurn = useCallback((node: NodeInfo) => scrollToNode(node, "smooth"), [scrollToNode]);
  const showEarlier = useCallback(() => jumpTo(0, "smooth"), [jumpTo]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateHeight = () => setMinimapHeight(el.clientHeight);
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [visible]);

  const findNearestNode = useCallback((ratio: number): NodeInfo | null => {
    const { nodes, gap } = nodeLayoutRef.current;
    const height = containerRef.current?.clientHeight ?? 0;
    if (nodes.length === 0 || height <= 0) return null;

    const pointerY = Math.max(0, Math.min(height, ratio * height));
    const firstNodeY = nodes[0].topRatio * height;
    const rawIndex = gap > 0 ? Math.round((pointerY - firstNodeY) / gap) : 0;
    const nodeIndex = Math.max(0, Math.min(nodes.length - 1, rawIndex));
    const nearestNode = nodes[nodeIndex];

    const nodeY = nearestNode.topRatio * height;
    const hitRadius = Math.max(10, gap / 2);
    if (Math.abs(pointerY - nodeY) > hitRadius) return null;
    return nearestNode;
  }, []);

  const cancelPreviewHide = useCallback(() => {
    if (!previewHideTimerRef.current) return;
    clearTimeout(previewHideTimerRef.current);
    previewHideTimerRef.current = null;
  }, []);

  const showPreview = useCallback(() => {
    cancelPreviewHide();
    setMinimapHovered(true);
  }, [cancelPreviewHide]);

  useEffect(() => {
    try {
      window.localStorage.removeItem("pi-web:minimap-preview-locked");
    } catch {
      // Old lock preferences are irrelevant even when storage is unavailable.
    }
  }, []);

  const schedulePreviewHide = useCallback(() => {
    cancelPreviewHide();
    previewHideTimerRef.current = setTimeout(() => {
      previewHideTimerRef.current = null;
      setMinimapHovered(false);
      setMouseYRatio(null);
    }, PREVIEW_HIDE_DELAY);
  }, [cancelPreviewHide]);

  useEffect(() => () => cancelPreviewHide(), [cancelPreviewHide]);

  const handleMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!visible) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pointerRatio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    if (!findNearestNode(pointerRatio)) return;
    draggingRef.current = true;
    showPreview();
    setMouseYRatio(pointerRatio);
    const jumpToPointer = (clientY: number, behavior: ScrollBehavior) => {
      const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const node = findNearestNode(ratio);
      if (node) {
        scrollToNode(node, behavior);
      }
    };

    // With no loaded turn the rail still reaches earlier turns (#2157).
    if (allNodes.length === 0) {
      if (turnsBefore > 0) showEarlier();
      draggingRef.current = false;
      return;
    }
    jumpToPointer(event.clientY, "smooth");
    const onMove = (moveEvent: MouseEvent) => {
      if (!draggingRef.current) return;
      jumpToPointer(moveEvent.clientY, "auto");
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [allNodes.length, findNearestNode, scrollToNode, showEarlier, showPreview, turnsBefore, visible]);

  const nearestNode = mouseYRatio === null ? null : findNearestNode(mouseYRatio);
  const nearestNodeIndex = nearestNode?.index ?? null;
  const previewNode = nearestNode ?? positionedNodes[activeIndex ?? 0];
  const previewTop = Math.max(8, Math.min(
    (previewNode?.topRatio ?? .5) * minimapHeight - previewHeight / 2,
    minimapHeight - previewHeight - 8,
  ));

  useEffect(() => {
    if (!minimapHovered) return;
    const previewBox = previewBoxRef.current;
    if (!previewBox) return;
    previewBox.scrollTop = 0;
    const observer = new ResizeObserver(() => setPreviewHeight(previewBox.offsetHeight));
    observer.observe(previewBox);
    return () => observer.disconnect();
  }, [minimapHovered, previewNode?.index]);

  if (!visible) return null;

  return (
    <div
      ref={containerRef}
      className={styles.rail}
      role="navigation"
      aria-label={t("chatMinimap.title")}
      data-chat-minimap=""
      onMouseDown={handleMouseDown}
      onMouseLeave={schedulePreviewHide}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) schedulePreviewHide();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape" && minimapHovered) {
          event.preventDefault();
          event.stopPropagation();
          setMinimapHovered(false);
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-minimap-node-index]"));
        const index = nodes.indexOf(event.target as HTMLButtonElement);
        if (index < 0 || nodes.length === 0) return;
        event.preventDefault();
        const next = event.key === "Home" ? 0
          : event.key === "End" ? nodes.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length;
        nodes[next]?.focus({ preventScroll: true });
      }}
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientY - rect.top) / rect.height;
        setMouseYRatio(ratio);
        if (findNearestNode(ratio) || (!allNodes.length && turnsBefore > 0)) showPreview();
        else schedulePreviewHide();
      }}
    >
      {turnsBefore > 0 && (
        <div
          className={styles.earlierMarker}
          data-minimap-earlier=""
          aria-hidden="true"
          style={{
            top: Math.max(0, (positionedNodes[0]?.topRatio ?? 0) * minimapHeight - 20),
          }}
        />
      )}
      {positionedNodes.map((node) => {
        const isNearest = minimapHovered && nearestNode?.index === node.index;
        const isActive = activeIndex === node.index;
        const distance = mouseYRatio === null ? Infinity : Math.abs(node.topRatio - mouseYRatio) * minimapHeight;
        const hoverWidth = 6 + 22 * Math.exp(-(distance * distance) / 400);
        const labelled = node.targetTurn.labels.length > 0;

        return (
          <button
            type="button"
            key={node.index}
            className={styles.node}
            data-minimap-node-index={node.index}
            data-minimap-node-active={isActive ? "" : undefined}
            data-nearest={isNearest ? "true" : undefined}
            aria-label={t("chatMinimap.turn", { count: turnsBefore + node.index + 1 })}
            aria-current={isActive ? "step" : undefined}
            onFocus={() => { setMouseYRatio(node.topRatio); showPreview(); }}
            onClick={(event) => {
              // Pointer navigation (including dragging) is handled by the rail.
              if (event.detail === 0) scrollToNode(node, "smooth");
            }}
            data-minimap-node-labelled={labelled ? "" : undefined}
            style={{
              top: `${node.topRatio * 100}%`,
              height: Math.max(1, Math.min(32, nodeGap)),
            }}
          >
            <span className={styles.marker} style={{ "--tick-width": `${hoverWidth}px` } as CSSProperties} aria-hidden="true" />
          </button>
        );
      })}

      {minimapHovered && minimapHasRows(allNodes.length, turnsBefore) && (
        <div
          ref={previewBoxRef}
          className={styles.preview}
          data-minimap-preview-box=""
          style={{ top: `clamp(8px, ${previewTop}px, max(8px, calc(100% - ${previewHeight}px - 8px)))` }}
          aria-label={previewNode ? t("chatMinimap.turn", { count: turnsBefore + previewNode.index + 1 }) : t("chatMinimap.earlierTurns", { count: turnsBefore })}
          onMouseEnter={showPreview}
          onMouseDown={(event) => event.stopPropagation()}
          onMouseMove={(event) => event.stopPropagation()}
        >
          <ChatMinimapTurnsList
            nodes={previewNode ? [previewNode] : []}
            turnsBefore={turnsBefore}
            activeIndex={nearestNodeIndex ?? activeIndex}
            // The chat's top sentinel pages the older history in.
            onEarlier={showEarlier}
            onSelectTurn={selectTurn}
            onSelectAssistant={scrollToAssistant}
            onSelectHeading={scrollToHeading}
          />
        </div>
      )}
    </div>
  );
});
