"use client";

import { useEffect, useId, useRef, useState } from "react";
import { projectNameOf } from "@/lib/session-tree";

/** The root stays available even when an alias or a narrow header hides it. */
export function ProjectBreadcrumb({ root, alias }: { root: string; alias?: string }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [open]);

  return (
    <span ref={anchor} className="workspace-project">
      <button type="button" dir="auto" title={root} aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(value => !value)}>
        {alias || projectNameOf(root)}
      </button>
      <span aria-hidden="true" className="workspace-project-divider">/</span>
      <span id={id} hidden={!open} className="workspace-project-path" dir="auto">{root}</span>
    </span>
  );
}
