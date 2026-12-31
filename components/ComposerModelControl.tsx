"use client";

import { UiIcon } from "./UiIcon";
import { ReasoningWave } from "./ReasoningWave";
import { THINKING_LEVELS } from "@/lib/thinking-levels";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { ModelSelector, type ModelSelectorOption } from "./ModelSelector";

type ExplicitLevel = typeof THINKING_LEVELS[number];
export type ComposerThinkingLevel = "auto" | ExplicitLevel;
type ModelValue = { provider: string; modelId: string };

export function getReasoningSteps(available?: string[] | null, mapping?: Record<string, string | null> | null): ExplicitLevel[] {
  return THINKING_LEVELS.filter(level => (!available || available.includes(level)) && mapping?.[level] !== null);
}

// Keep four quick choices while retaining the current level and the full
// provider list. No synthetic levels or remapped protocol values.
export function compactReasoningSteps(steps: ExplicitLevel[], current: ExplicitLevel | null) {
  if (steps.length <= 4) return steps;
  const priority = ["off", "low", "high", "max", "xhigh", "medium", "minimal"] as const;
  const keep = new Set<ExplicitLevel>();
  if (current && steps.includes(current)) keep.add(current);
  for (const level of priority) {
    if (steps.includes(level)) keep.add(level);
    if (keep.size === 4) break;
  }
  return steps.filter(level => keep.has(level));
}

interface Props {
  options: ModelSelectorOption[];
  allOptions?: ModelSelectorOption[] | null;
  onShowAll?: () => void;
  model?: ModelValue | null;
  isAutoModelSelection?: boolean;
  onModelChange?: (provider: string, modelId: string) => void;
  defaultModel?: ModelValue | null;
  onSetDefaultModel?: (provider: string, modelId: string) => void;
  isStreaming: boolean;
  modelSwitching?: boolean;
  thinkingLevel?: ComposerThinkingLevel;
  isAutoThinkingSelection?: boolean;
  availableThinkingLevels?: string[] | null;
  thinkingLevelMap?: Record<string, string | null> | null;
  onThinkingLevelChange?: (level: ComposerThinkingLevel) => void;
  savedDefaultThinkingLevel?: string | null;
  onSetDefaultThinkingLevel?: (level: ExplicitLevel | null) => void | Promise<void>;
}

export function ComposerModelControl({ options, allOptions, onShowAll, model, isAutoModelSelection, onModelChange,
  defaultModel, onSetDefaultModel, isStreaming, modelSwitching, thinkingLevel,
  isAutoThinkingSelection, availableThinkingLevels, thinkingLevelMap, onThinkingLevelChange,
  savedDefaultThinkingLevel, onSetDefaultThinkingLevel }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [expandedModel, setExpandedModel] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<HTMLDivElement>(null);
  const wasSwitchingRef = useRef(Boolean(modelSwitching));
  const id = useId();
  const steps = getReasoningSteps(availableThinkingLevels, thinkingLevelMap);
  const explicit = thinkingLevel && thinkingLevel !== "auto" ? thinkingLevel : null;
  const automatic = isAutoThinkingSelection || thinkingLevel === "auto" || !thinkingLevel;
  const label = (level: ExplicitLevel) => {
    const mapped = thinkingLevelMap?.[level];
    return mapped != null && mapped !== level ? mapped : t(`chat.reasoningShort.${level}`);
  };
  const reasoningLabel = explicit ? label(explicit) : t("i18n.default");
  const mapped = explicit && thinkingLevelMap?.[explicit];
  const mappingHint = mapped != null && mapped !== explicit ? `${mapped} · ${explicit}` : null;
  const modelName = model ? (options.find(item => item.provider === model.provider && item.modelId === model.modelId)
    ?? allOptions?.find(item => item.provider === model.provider && item.modelId === model.modelId))?.name ?? model.modelId
    : options.length ? t("chat.selectModel") : t("chat.noModels");
  const modelKey = JSON.stringify([model?.provider, model?.modelId]);
  const expanded = expandedModel === modelKey;
  const visibleSteps = expanded ? steps : compactReasoningSteps(steps, explicit);
  const hasReasoning = steps.some(level => level !== "off");
  const canChangeReasoning = Boolean(onThinkingLevelChange) && !modelSwitching;
  const locked = Boolean(modelSwitching);
  const close = useCallback((restore = false) => {
    setOpen(false);
    setExpandedModel(null);
    if (restore) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const wasSwitching = wasSwitchingRef.current;
    wasSwitchingRef.current = Boolean(modelSwitching);
    if (open && wasSwitching && !modelSwitching && document.activeElement === document.body) {
      modelRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    }
  }, [open, modelSwitching]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, close]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const trigger = triggerRef.current;
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const rect = trigger.getBoundingClientRect();
      const cardWidth = Math.min(354, width - 16);
      const cardHeight = Math.min(panel.getBoundingClientRect().height, height - 16);
      const above = rect.top - top - 8;
      const below = top + height - rect.bottom - 8;
      const desiredTop = above >= cardHeight || above >= below ? rect.top - cardHeight - 8 : rect.bottom + 8;
      const next = { left: Math.max(left + 8, Math.min(rect.left, left + width - cardWidth - 8)),
        top: Math.max(top + 8, Math.min(desiredTop, top + height - cardHeight - 8)),
        width: cardWidth, maxHeight: Math.max(0, height - 16) };
      setPosition(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    update();
    const resize = new ResizeObserver(update);
    if (panelRef.current) resize.observe(panelRef.current);
    const root = new MutationObserver(update);
    root.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-keyboard-open"] });
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    const focusFrame = requestAnimationFrame(() => {
      const current = panelRef.current?.querySelector<HTMLElement>('.model-reasoning-choice[aria-pressed="true"]:enabled');
      (current ?? panelRef.current?.querySelector<HTMLElement>("button:enabled") ?? panelRef.current)?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(focusFrame);
      resize.disconnect(); root.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, [open]);

  const chooseLevel = (level: ComposerThinkingLevel) => {
    if (!canChangeReasoning) return;
    if (level === "auto" ? !automatic : automatic || level !== explicit) onThinkingLevelChange?.(level);
  };
  const focusModel = () => modelRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  const isSavedDefault = explicit !== null && explicit === savedDefaultThinkingLevel;
  const toggleDefault = async () => {
    if (!explicit || !onSetDefaultThinkingLevel || savingDefault) return;
    setSavingDefault(true);
    try {
      await onSetDefaultThinkingLevel(isSavedDefault ? null : explicit);
    } finally {
      setSavingDefault(false);
    }
  };
  return <div className="model-reasoning-root">
    <button ref={triggerRef} type="button" className="model-reasoning-trigger composer-model-trigger"
      aria-label={t("chat.modelReasoning")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-busy={modelSwitching || undefined} disabled={locked}
      title={modelSwitching ? t("chat.switchingModel") : !options.length && !model ? t("chat.noAvailableModels")
        : `${modelName}${onThinkingLevelChange ? ` · ${reasoningLabel}` : ""}`}
      onClick={() => { setPosition(null); setExpandedModel(null); setOpen(value => !value); }}>
      <span className="model-reasoning-name">{modelName}</span>
      {onThinkingLevelChange && <>
        <span aria-hidden="true">·</span>
        <span className="model-reasoning-level" data-labels={[t("i18n.default"), ...steps.map(label)].join("\n")}>{reasoningLabel}</span>
      </>}
      {modelSwitching
        ? <svg className="chat-composer-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: "spin 0.8s linear infinite" }} aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /></svg>
        : <UiIcon name="dropdown" size={12} className="chat-composer-caret" />}
    </button>
    {open && createPortal(<div ref={panelRef} id={id} role="dialog" aria-label={t("chat.modelReasoning")}
      tabIndex={-1} className="model-reasoning-card composer-model-card" style={{ ...position, visibility: position ? "visible" : "hidden" }}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); close(true); }
        if (event.key === "Tab") {
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]')]
            .filter(element => element.getClientRects().length > 0);
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <div className="model-reasoning-heading">
        <UiIcon name="layers" size={24} className="model-reasoning-mark" />
        <div ref={modelRef} className="model-reasoning-model">
          {onModelChange ? <ModelSelector options={options} allOptions={allOptions} onShowAll={onShowAll} value={model} variant="field" placement="auto" ariaLabel={t("chat.selectModel")}
            isAutoSelection={isAutoModelSelection} busy={modelSwitching}
            onChange={(provider, modelId) => { onModelChange(provider, modelId); focusModel(); }}
            onReselect={(provider, modelId) => { onModelChange(provider, modelId); focusModel(); }}
            defaultValue={defaultModel} onSetDefault={onSetDefaultModel ? (provider, modelId) => { onSetDefaultModel(provider, modelId); focusModel(); } : undefined} />
            : <strong title={modelName}>{modelName}</strong>}
        </div>
        {onThinkingLevelChange && hasReasoning && <button type="button" className="model-reasoning-reset" aria-label={t("chat.resetReasoning")}
          title={t("chat.resetReasoning")} disabled={!canChangeReasoning || automatic} onClick={() => chooseLevel("auto")}>
          <UiIcon name="reset" size={18} />
        </button>}
      </div>
      {onThinkingLevelChange && <>
        <div className="model-reasoning-caption">
          <span id={`${id}-levels`}>{t("chat.reasoningMenuTitle")}</span>
          {mappingHint && <span className="model-reasoning-mapping" dir="auto" title={mappingHint}>{mappingHint}</span>}
          {steps.length > 4 && <button type="button" aria-expanded={expanded} aria-controls={`${id}-choices`}
            onClick={() => setExpandedModel(expanded ? null : modelKey)}>
            {expanded ? t("i18n.collapse") : t("chat.moreReasoningLevels")}
            <UiIcon name="dropdown" size={13} />
          </button>}
        </div>
        {hasReasoning ? <div className="model-reasoning-choices" role="group" aria-labelledby={`${id}-levels`} id={`${id}-choices`}
          style={{ gridTemplateColumns: `repeat(${Math.min(4, visibleSteps.length)}, minmax(0, 1fr))` }}>
          {visibleSteps.map((level, index) => {
            const selected = level === explicit;
            const saved = level === savedDefaultThinkingLevel;
            const name = label(level);
            return <button type="button" key={level} className="model-reasoning-choice" data-level={level}
              title={saved ? `${name} · ${t("chat.defaultThinking")}` : name}
              disabled={!canChangeReasoning} aria-pressed={selected}
              onClick={() => chooseLevel(level)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
                const direction = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[event.key];
                if (direction === undefined && event.key !== "Home" && event.key !== "End") return;
                event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? visibleSteps.length - 1
                  : Math.max(0, Math.min(visibleSteps.length - 1, index + (direction ?? 0)));
                event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
                chooseLevel(visibleSteps[next]);
              }}>
              <ReasoningWave level={level} active={selected && !modelSwitching} />
              <span dir="auto">{name}</span>
              {(saved || selected) && <UiIcon name={saved ? "star" : "check"} filled={saved} size={12}
                className="model-reasoning-badge" />}
            </button>;
          })}
        </div> : <p className="model-reasoning-hint">{t("chat.reasoningUnavailable")}</p>}
        {isStreaming && <p className="model-reasoning-hint">{t("chat.reasoningNextRequest")}</p>}
        {onSetDefaultThinkingLevel && hasReasoning && <button type="button" role="switch" aria-checked={isSavedDefault}
          aria-label={t("chat.saveDefaultThinking")} aria-busy={savingDefault || undefined} aria-disabled={savingDefault || undefined} className="model-reasoning-saveDefault"
          disabled={!canChangeReasoning || !explicit || !steps.includes(explicit)} onClick={toggleDefault}>
          <UiIcon name="star" size={16} filled={isSavedDefault} />
          {t(isSavedDefault ? "chat.defaultThinking" : "chat.saveDefaultThinking")}
          <span className="model-reasoning-switch" aria-hidden="true" />
        </button>}
      </>}
    </div>, document.body)}
  </div>;
}
