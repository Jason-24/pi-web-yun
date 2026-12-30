"use client";

import { useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ConfigDetailNavigationContext } from "./SettingsUi";

const BLOCK = 8;
const WINDOW_AFTER = 40;
const BUFFER = 600;

interface RowsProps<T> {
  items: T[];
  selectedIndex: number;
  children: (item: T, index: number) => ReactNode;
}

/** Leave small groups and standalone split panes in normal document flow. */
export function ConfigListRows<T>(props: RowsProps<T>) {
  const navigation = useContext(ConfigDetailNavigationContext);
  if (!navigation || props.items.length <= WINDOW_AFTER) return props.items.map(props.children);
  return <WindowedRows {...props} />;
}

type VisibilityListeners = Map<Element, (visible: boolean) => void>;

function WindowedRows<T>({ items, selectedIndex, children }: RowsProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const count = Math.ceil(items.length / BLOCK);
  // Each block updates independently. Scrolling does not render the group
  // again or recreate the controls in blocks that stayed on screen.
  const [listeners] = useState<VisibilityListeners>(() => new Map());

  useLayoutEffect(() => {
    const container = root.current;
    if (!container) return;
    // Native intersection tracking accounts for the other scopes, notices and
    // resizes above this group without reading layout on every scroll event.
    const observer = new IntersectionObserver((changes) => {
      for (const entry of changes) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root: container.closest(".config-sidebar-list"), rootMargin: `${BUFFER}px 0px` });
    // A multi-line reason for a disabled switch can make a block taller.
    // Retain its measured height when swapping the cards for a spacer.
    const sizes = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (contentRect.height === 0) continue;
        const block = target as HTMLElement;
        if (target.childElementCount) {
          block.style.setProperty("--measured-height", `${contentRect.height}px`);
          block.dataset.measuredWidth = String(contentRect.width);
        } else if (block.dataset.measuredWidth !== String(contentRect.width)) {
          block.style.removeProperty("--measured-height");
        }
      }
    });
    for (const block of Array.from(container.children)) {
      observer.observe(block);
      sizes.observe(block);
    }
    return () => {
      observer.disconnect();
      sizes.disconnect();
    };
  }, [count, listeners]);

  return (
    <div className="config-row-window" ref={root}>
      {Array.from({ length: count }, (_, block) => {
        const start = block * BLOCK;
        return (
          <RowBlock
            key={block}
            listeners={listeners}
            start={start}
            size={Math.min(BLOCK, items.length - start)}
            pinned={block === 0 || block === count - 1 || block === Math.floor(selectedIndex / BLOCK)}
          >
            {() => items.slice(start, start + BLOCK).map((item, index) => children(item, start + index))}
          </RowBlock>
        );
      })}
    </div>
  );
}

// Pin the boundaries for Home/End, the selection for Back, and the currently
// focused controls so scrolling with a mouse never steals keyboard focus.
function RowBlock({ listeners, start, size, pinned, children }: {
  listeners: VisibilityListeners;
  start: number;
  size: number;
  pinned: boolean;
  children: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(start < 2 * BLOCK);
  const [focused, setFocused] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    listeners.set(element, setVisible);
    return () => { listeners.delete(element); };
  }, [listeners]);

  useLayoutEffect(() => {
    ref.current?.style.removeProperty("--measured-height");
  }, [size]);

  return (
    <div
      ref={ref}
      className="config-row-block"
      style={{ "--block-size": size } as CSSProperties}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {(pinned || visible || focused) && children()}
    </div>
  );
}
