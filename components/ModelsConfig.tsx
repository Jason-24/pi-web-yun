"use client";

import { useContext, useId, useState, useEffect, useCallback, useMemo, useRef, type ButtonHTMLAttributes, type DragEvent } from "react";
import type { DiscoveredModel } from "@/lib/model-discovery";
import { useI18n } from "@/hooks/useI18n";
import { ContextWindowError, normalizeContextWindowOverrides, withContextWindowOverride } from "@/lib/model-context";
import { sameModelsConfigDraft } from "@/lib/settings-draft";
import { checkProviderEntries, isOverridesOnly, ProviderEntryError } from "@/lib/model-provider-check";
import { checkImageMaxBytes, ImageMaxBytesError } from "@/lib/model-image-limits";
import { checkSamplingParams, SamplingParamsError } from "@/lib/model-sampling-params";
import type { ModelContextSettings } from "./ModelContextWindow";
import {
  getLastSettingsSelection,
  setLastSettingsSelection,
  type ModelsSettingsTarget,
} from "@/lib/settings-navigation";
import {
  modelDropIndex,
  modelSidebarLabel,
  moveModelEntry,
  providerRuntimeName,
  providerSidebarLabel,
  savedModelIds,
  savedProviderNames,
  sortModelEntries,
  trackAddedModels,
  collectModelRenames,
  deleteProviderEntry,
  extendModelSelection,
  modifierClickSelection,
  renameProviderEntry,
  removeModelEntries,
  toggleModelSelection,
  type ModelOrderChange,
} from "./models-config-helpers";
import {
  ConfigButton,
  ConfigDetail,
  ConfigDetailNavigationContext,
  ConfigDetailStack,
  ConfigEmptyState,
  ConfigFooter,
  ConfigListAction,
  ConfigPanelShell,
  ConfigSidebar,
  ConfigSidebarFilter,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSplitView,
  useConfigDetailNavigation,
} from "./SettingsUi";
import {
  EnabledModelsBanner,
  EnabledModelsProviderSwitch,
  EnabledModelsProviderSwitchNote,
  useEnabledModels,
  type EnabledModelsController,
} from "./EnabledModelsSection";
import { providerBadgeLabel } from "./enabled-models-helpers";
import { ConfigIcon } from "./ConfigIcon";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import {
  PROVIDER_ENTRY_MESSAGES,
  type ApiKeyProvider,
  type ModelEntry,
  type ModelsJson,
  type OAuthProvider,
  type ProviderEntry,
  type Selection,
} from "./model-config-types";
import { ProviderDetail } from "./ProviderDetail";
import { ModelDetail } from "./ModelDetail";
import { OAuthDetail } from "./OAuthDetail";
import { ApiKeyDetail } from "./ApiKeyDetail";
import { AddProviderPicker } from "./AddProviderPicker";

function readRememberedSelection(): Selection | null {
  const raw = getLastSettingsSelection("models");
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object") return null;
    const selection = value as Record<string, unknown>;
    if (selection.type === "provider" && typeof selection.name === "string") {
      return { type: "provider", name: selection.name };
    }
    if (selection.type === "model"
      && typeof selection.providerName === "string"
      && typeof selection.index === "number"
      && Number.isInteger(selection.index)
      && selection.index >= 0) {
      return { type: "model", providerName: selection.providerName, index: selection.index };
    }
    if ((selection.type === "oauth" || selection.type === "apikey")
      && typeof selection.providerId === "string") {
      return { type: selection.type, providerId: selection.providerId };
    }
  } catch {
    // Ignore malformed browser state.
  }
  return null;
}

function customSelectionExists(config: ModelsJson, selection: Selection): boolean {
  if (selection.type === "provider") return Boolean(config.providers?.[selection.name]);
  if (selection.type !== "model") return true;
  return Boolean(config.providers?.[selection.providerName]?.models?.[selection.index]);
}

// ── Main component ────────────────────────────────────────────────────────────

function DefaultModelSetting({ cwd, revision, scope, onConfigure }: { cwd: string | null; revision: number; scope: EnabledModelsController["view"]; onConfigure: () => void }) {
  const { t } = useI18n();
  const [models, setModels] = useState<{ provider: string; id: string; name: string }[]>([]);
  const [selected, setSelected] = useState("");
  const [thinking, setThinking] = useState("");
  const [busy, setBusy] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setModelsLoaded(false);
    const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    fetch(`/api/models${query}`, { signal: controller.signal }).then(async (res) => {
      const data = await res.json() as { modelList?: { provider: string; id: string; name: string }[]; defaultModel?: { provider: string; modelId: string } | null; savedDefaultThinkingLevel?: string | null; error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      const value = data.defaultModel ? JSON.stringify([data.defaultModel.provider, data.defaultModel.modelId]) : "";
      const available = data.modelList ?? [];
      setModels(available);
      setSelected((previous) => available.some((item) => JSON.stringify([item.provider, item.id]) === previous) ? previous : value);
      setThinking((previous) => previous || data.savedDefaultThinkingLevel || "");
      setError("");
    }).catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err)); }).finally(() => { if (!controller.signal.aborted) setModelsLoaded(true); });
    return () => controller.abort();
  }, [cwd, revision, scope, loadAttempt]);

  async function saveDefault() {
    const model = models.find((item) => JSON.stringify([item.provider, item.id]) === selected);
    if (!model) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/models/default", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(cwd ? { cwd } : {}), provider: model.provider, modelId: model.id }) });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setMessage(t("models.defaultSaved"));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function saveThinking() {
    if (!thinking) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/models/default", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(cwd ? { cwd } : {}), thinkingLevel: thinking }) });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setMessage(t("models.thinkingDefaultSaved"));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return <details className="model-defaults" open>
    <summary className="model-defaults-toggle">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="3" fill="var(--bg-panel)" /><circle cx="15" cy="17" r="3" fill="var(--bg-panel)" />
      </svg>
      <span>{t("models.newChatDefaults")}</span>
      <svg className="model-defaults-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
    </summary>
    <div className="model-defaults-body">
    <div className="model-defaults-fields">
    <div className="model-defaults-field">
    <label htmlFor="settings-default-model">{t("models.defaultForNewChats")}</label>
    <div className="model-defaults-control">
      <select id="settings-default-model" value={selected} disabled={busy || models.length === 0} onChange={(event) => { setSelected(event.target.value); setMessage(""); }}>
        {!selected && <option value="">{t("models.defaultSelect")}</option>}
        {models.map((model) => <option key={JSON.stringify([model.provider, model.id])} value={JSON.stringify([model.provider, model.id])}>{model.provider} / {model.name || model.id}</option>)}
      </select>
      <ConfigButton onClick={saveDefault} disabled={busy || !selected}>{t("models.setDefault")}</ConfigButton>
    </div>
    </div>
    <div className="model-defaults-field">
    <label htmlFor="settings-default-thinking">{t("models.thinkingDefault")}</label>
    <div className="model-defaults-control">
      <select id="settings-default-thinking" value={thinking} disabled={busy} onChange={(event) => { setThinking(event.target.value); setMessage(""); }}>
        <option value="">{t("models.thinkingDefaultSelect")}</option>
        {(["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const).map((level) => <option key={level} value={level}>{t(`chat.reasoningShort.${level}`)}</option>)}
      </select>
      <ConfigButton aria-label={t("models.thinkingSetDefault")} onClick={saveThinking} disabled={busy || !thinking}>{t("models.setDefault")}</ConfigButton>
    </div>
    </div>
    </div>
    <div className="model-defaults-meta">
      <span>{t("models.defaultInstant")}</span>
      {modelsLoaded && !error && models.length === 0 && <div className="model-defaults-empty"><p>{t("models.noDefaultModels")}</p><ConfigButton size="small" onClick={onConfigure}>{t("i18n.addProvider")}</ConfigButton></div>}
      <details className="model-defaults-help"><summary>{t("models.defaultNotes")}</summary><p>{t("models.defaultHelp")} {t("models.thinkingDefaultHelp")}</p></details>
      {error && <ConfigButton size="small" onClick={() => setLoadAttempt(value => value + 1)}>{t("i18n.refresh")}</ConfigButton>}
      <span role="status" className={error ? "model-defaults-status is-error" : "model-defaults-status"}>{error || message}</span>
    </div>
    </div>
  </details>;
}

export function ModelsConfig({ onClose, embedded = false, cwd = null, initialTarget = null, onDirtyChange }: {
  onClose: () => void; embedded?: boolean; cwd?: string | null;
  /** The pane to open on instead of the remembered one, or the Add provider picker. */
  initialTarget?: ModelsSettingsTarget | null;
  /** Reports whether closing Settings would discard a models.json draft. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const navigation = useContext(ConfigDetailNavigationContext);
  const { openDetail, closeDetail } = useConfigDetailNavigation();
  // `enabledModels` lives in pi's settings, not models.json, so these switches
  // apply immediately instead of waiting for this panel's Save button.
  const enabledModels = useEnabledModels(cwd);
  const [config, setConfig] = useState<ModelsJson>({ providers: {} });
  /** models.json as last loaded or saved; the draft is dirty once it differs. */
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Set when models.json could not be read. Saving stays disabled: the draft
  // would not contain the file's providers, and a save replaces the whole file.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);
  const [savedConfigJson, setSavedConfigJson] = useState<string | null>(null);
  const [defaultModelRevision, setDefaultModelRevision] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(() => initialTarget && initialTarget.type !== "add-provider"
    ? { type: initialTarget.type, providerId: initialTarget.providerId }
    : readRememberedSelection());
  const [oauthProviders, setOauthProviders] = useState<OAuthProvider[]>([]);
  const [apiKeyProviders, setApiKeyProviders] = useState<ApiKeyProvider[]>([]);
  /** Runtime display names of every provider, including ones with no chat models. */
  const [providerNames, setProviderNames] = useState<Record<string, string>>({});
  /** Each provider's models.json `name` as saved, which pi also reports as its runtime name. */
  const [savedNames, setSavedNames] = useState<Map<string, string>>(() => new Map());
  /** Set once the provider lists have answered; until then an overrides-only entry may be a managed provider's. */
  const [authListed, setAuthListed] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authRefreshing, setAuthRefreshing] = useState(false);
  const authRequest = useRef<AbortController | null>(null);
  const [pickerOpen, setPickerOpen] = useState(initialTarget?.type === "add-provider");
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const switchPrefix = useId();
  // A provider's pane asked for is the detail, on a phone too, as a row's click opens it.
  const openTargetDetailRef = useRef(initialTarget !== null && initialTarget.type !== "add-provider");
  useEffect(() => {
    if (!openTargetDetailRef.current) return;
    openTargetDetailRef.current = false;
    openDetail();
  }, [openDetail]);
  /** Provider ids as models.json has them on disk, and where renames moved them. */
  const savedProvidersRef = useRef<Set<string>>(new Set());
  const renamesRef = useRef<Map<string, string>>(new Map());
  /**
   * Per provider, the model id saved at each slot, or null for a model added
   * since. Mirroring the draft's array moves is what lets a save tell a rename
   * from an unrelated edit without guessing.
   */
  const savedModelIdsRef = useRef<Map<string, (string | null)[]>>(new Map());
  /** Sidebar row keys by model object: a moved row stays mounted, and keeps focus. */
  const modelKeysRef = useRef(new WeakMap<ModelEntry, string>());
  const modelKeySequenceRef = useRef(0);
  /** The model row being dragged, and the row its drop line is on. */
  const draggedModelRef = useRef<{ providerName: string; index: number } | null>(null);
  const [modelDrop, setModelDrop] = useState<{ providerName: string; index: number; after: boolean } | null>(null);
  /**
   * Models picked for bulk deletion, scoped to one provider's footer. Entering
   * closes a model detail; switching to another row leaves the mode.
   */
  const [modelSelection, setModelSelection] = useState<{ providerName: string; indices: Set<number> } | null>(null);
  const selectionAnchorRef = useRef<number | null>(null);
  /** Receives the focus a removed Select button cannot keep, so Escape still reaches the panel. */
  const selectAllModelsRef = useRef<HTMLButtonElement | null>(null);
  const selectingProviderRef = useRef<string | null>(null);
  /**
   * The provider name field while it differs from the provider's id. Save
   * applies it like every other visible edit; Rename applies it right away.
   */
  const [providerNameDraft, setProviderNameDraft] = useState<{ provider: string; name: string } | null>(null);

  const refreshAuthProviders = useCallback(() => {
    authRequest.current?.abort();
    const controller = new AbortController();
    authRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), 30_000);
    setAuthRefreshing(true);
    return fetch("/api/auth/providers", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as { oauthProviders?: OAuthProvider[]; apiKeyProviders?: ApiKeyProvider[]; providerNames?: Record<string, string>; error?: string };
        if (!response.ok || data.error) throw new Error(`HTTP ${response.status}`);
        if (!Array.isArray(data.oauthProviders) || !Array.isArray(data.apiKeyProviders)) throw new Error("Invalid provider listing");
        if (authRequest.current !== controller) return false;
        setOauthProviders(data.oauthProviders);
        setApiKeyProviders(data.apiKeyProviders);
        setProviderNames(data.providerNames ?? {});
        setAuthError(null);
        return true;
      })
      .catch((error: unknown) => {
        if (authRequest.current === controller) setAuthError(error instanceof Error ? error.message : String(error));
        return false;
      })
      .finally(() => {
        clearTimeout(timer);
        if (authRequest.current === controller) { setAuthListed(true); setAuthRefreshing(false); }
      });
  }, []);
  useEffect(() => () => { authRequest.current?.abort(); authRequest.current = null; }, []);

  // A key or a sign-in decides which providers have models, so the switches are read again too.
  const { refresh: refreshEnabledModels } = enabledModels;
  const refreshAfterAuthChange = useCallback(() => {
    void refreshAuthProviders();
    refreshEnabledModels();
    setDefaultModelRevision((value) => value + 1);
  }, [refreshAuthProviders, refreshEnabledModels]);

  useEffect(() => {
    fetch("/api/models-config")
      .then((r) => readJsonOrThrow<ModelsJson>(r))
      .then((d) => {
        const normalized = d.providers ? d : { ...d, providers: {} };
        setConfig(normalized);
        setSavedConfigJson(JSON.stringify(normalized));
        savedProvidersRef.current = new Set(Object.keys(normalized.providers ?? {}));
        savedModelIdsRef.current = savedModelIds(normalized);
        setSavedNames(savedProviderNames(normalized));
        const keys = Object.keys(normalized.providers ?? {});
        setSelection((current) => current && customSelectionExists(normalized, current)
          ? current
          : keys[0]
            ? { type: "provider", name: keys[0] }
            : null);
      })
      .catch((e: unknown) => setLoadError(errorMessage(e)))
      .finally(() => setLoading(false));
    refreshAuthProviders();
  }, [refreshAuthProviders]);

  useEffect(() => {
    if (selection) setLastSettingsSelection("models", JSON.stringify(selection));
  }, [selection]);

  // A provider switch, or any other row opening its detail, leaves selection mode.
  useEffect(() => {
    if (!modelSelection) return;
    if (selection?.type === "provider" && selection.name === modelSelection.providerName) return;
    setModelSelection(null);
    selectionAnchorRef.current = null;
    draggedModelRef.current = null;
    setModelDrop(null);
  }, [modelSelection, selection]);

  // Entering replaces the Select button that had focus with the selection footer.
  useEffect(() => {
    const providerName = modelSelection?.providerName ?? null;
    if (providerName && providerName !== selectingProviderRef.current) {
      // A row click keeps focus on that row; only a removed Select button needs a new target.
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) {
        selectAllModelsRef.current?.focus({ preventScroll: true });
      }
    }
    selectingProviderRef.current = providerName;
  }, [modelSelection]);

  // An overrides-only entry belongs to its managed provider, not a duplicate custom provider.
  useEffect(() => {
    if (selection?.type !== "provider") return;
    const entry = config.providers?.[selection.name];
    // Clearing a saved display name leaves only overrides: keep the panel until the name is saved away.
    if (!entry || !isOverridesOnly(entry) || savedNames.has(selection.name)) return;
    if (oauthProviders.some((provider) => provider.id === selection.name)) {
      setSelection({ type: "oauth", providerId: selection.name });
    } else if (apiKeyProviders.some((provider) => provider.id === selection.name)) {
      setSelection({ type: "apikey", providerId: selection.name });
    }
  }, [apiKeyProviders, config.providers, oauthProviders, savedNames, selection]);

  const contextSettings = (providerId: string): ModelContextSettings => ({
    overrides: config.providers?.[providerId]?.modelOverrides,
    disabled: loading || saving || loadError !== null,
    onChange: (modelId, value) => {
      try {
        setConfig(withContextWindowOverride(config, providerId, modelId, value));
        setSavedOk(false);
        setSaveError(null);
      } catch (error) {
        setSaveError(errorMessage(error));
      }
    },
  });

  const addCustomProvider = useCallback(() => {
    let finalName = "new-provider";
    let n = 1;
    while (config.providers?.[finalName]) finalName = `new-provider-${n++}`;
    setConfig((prev) => ({ ...prev, providers: { ...(prev.providers ?? {}), [finalName]: { api: "openai-completions" } } }));
    setSelection({ type: "provider", name: finalName });
  }, [config.providers]);

  const updateProvider = useCallback((name: string, p: ProviderEntry) => {
    setConfig((prev) => ({ ...prev, providers: { ...(prev.providers ?? {}), [name]: p } }));
  }, []);

  /** Moves a provider in `draft`; returns the moved config, or null when the id is taken. */
  const applyProviderRename = useCallback((draft: ModelsJson, oldName: string, newName: string): ModelsJson | null => {
    // Remember where each saved provider ended up, so the enabledModels entries
    // can follow it on save instead of pointing at an id that no longer exists.
    const next = renameProviderEntry(draft, {
      savedProviders: savedProvidersRef.current,
      renames: renamesRef.current,
      slots: savedModelIdsRef.current,
    }, oldName, newName);
    if (!next) return null;
    setConfig(next);
    setProviderNameDraft(null);
    setSelection((prev) => {
      if (!prev) return prev;
      if (prev.type === "provider" && prev.name === oldName) return { type: "provider", name: newName };
      if (prev.type === "model" && prev.providerName === oldName) return { ...prev, providerName: newName };
      return prev;
    });
    return next;
  }, []);

  const renameProvider = useCallback((oldName: string, newName: string) => {
    if (applyProviderRename(config, oldName, newName)) setSaveError(null);
    else setSaveError(t("models.providerIdTaken", { name: newName }));
  }, [applyProviderRename, config, t]);

  const deleteProvider = useCallback((name: string) => {
    const next = deleteProviderEntry(config, {
      savedProviders: savedProvidersRef.current,
      renames: renamesRef.current,
      slots: savedModelIdsRef.current,
    }, name);
    const remaining = Object.keys(next.providers ?? {});
    setProviderNameDraft((prev) => prev?.provider === name ? null : prev);
    setConfig(next);
    setSelection(remaining.length > 0 ? { type: "provider", name: remaining[0] } : null);
    // A phone goes back to the list the provider left, not to another provider's detail.
    closeDetail();
  }, [config, closeDetail]);

  const addModel = useCallback((providerName: string) => {
    setFilter("");
    trackAddedModels(savedModelIdsRef.current, providerName, 1);
    setConfig((prev) => {
      const provider = prev.providers?.[providerName] ?? {};
      const models = [...(provider.models ?? []), { id: "" }];
      return { ...prev, providers: { ...(prev.providers ?? {}), [providerName]: { ...provider, models } } };
    });
    setConfig((prev) => {
      const idx = (prev.providers?.[providerName]?.models?.length ?? 1) - 1;
      setSelection({ type: "model", providerName, index: idx });
      return prev;
    });
  }, []);

  const addDiscoveredModels = useCallback((providerName: string, discovered: DiscoveredModel[]) => {
    setFilter("");
    setConfig((prev) => {
      const known = new Set((prev.providers?.[providerName]?.models ?? []).map((model) => model.id));
      trackAddedModels(
        savedModelIdsRef.current,
        providerName,
        discovered.filter((model) => !known.has(model.id)).length,
      );
      const provider = prev.providers?.[providerName] ?? {};
      const models = [...(provider.models ?? [])];
      const existingIds = new Set(models.map((model) => model.id));
      for (const discoveredModel of discovered) {
        if (existingIds.has(discoveredModel.id)) continue;
        existingIds.add(discoveredModel.id);
        // Keeps the capabilities the upstream published (#856).
        models.push({ ...discoveredModel });
      }
      return { ...prev, providers: { ...(prev.providers ?? {}), [providerName]: { ...provider, models } } };
    });
  }, []);

  const updateModel = useCallback((providerName: string, index: number, m: ModelEntry) => {
    setConfig((prev) => {
      const provider = prev.providers?.[providerName] ?? {};
      const models = [...(provider.models ?? [])];
      // The edited model keeps its row key, so its sidebar row is not remounted on every keystroke.
      const key = modelKeysRef.current.get(models[index]);
      if (key) modelKeysRef.current.set(m, key);
      models[index] = m;
      return { ...prev, providers: { ...(prev.providers ?? {}), [providerName]: { ...provider, models } } };
    });
  }, []);

  const applyModelOrder = useCallback((change: ModelOrderChange<ModelsJson> | null) => {
    if (!change) return;
    setConfig(change.config);
    setSavedOk(false);
    setSaveError(null);
    setSelection((current) => current?.type === "model" && current.providerName === change.providerName
      ? { ...current, index: change.order.indexOf(current.index) }
      : current);
  }, []);

  const moveModel = useCallback((providerName: string, from: number, to: number) => {
    if (saving || loadError) return;
    applyModelOrder(moveModelEntry(config, savedModelIdsRef.current, providerName, from, to));
  }, [applyModelOrder, config, loadError, saving]);

  /**
   * Native drag and drop of a model row within its provider, as the right
   * panel's tabs do: desktop only (iOS never starts it from a touch), with the
   * browser's own edge scrolling.
   */
  const modelDragProps = (providerName: string, index: number, modelId: string): ButtonHTMLAttributes<HTMLButtonElement> => {
    // Rows toggle instead of moving while the provider's models are being picked.
    if (modelSelection) return {};
    const target = (event: DragEvent<HTMLButtonElement>) => {
      const dragged = draggedModelRef.current;
      if (dragged?.providerName !== providerName) return null;
      const rect = event.currentTarget.getBoundingClientRect();
      const after = event.clientY >= rect.top + rect.height / 2;
      return { from: dragged.index, to: modelDropIndex(dragged.index, index, after), after };
    };
    const endDrag = () => {
      draggedModelRef.current = null;
      setModelDrop(null);
    };
    return {
      draggable: !saving && !loadError,
      onDragStart: (event) => {
        draggedModelRef.current = { providerName, index };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", modelId);
      },
      onDragOver: (event) => {
        const drop = target(event);
        if (!drop) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        // No line where the drop would leave the order as it is.
        const next = drop.to === drop.from ? null : { providerName, index, after: drop.after };
        setModelDrop((prev) => prev?.providerName === next?.providerName && prev?.index === next?.index && prev?.after === next?.after ? prev : next);
      },
      onDragLeave: (event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setModelDrop((prev) => prev?.providerName === providerName && prev.index === index ? null : prev);
      },
      onDrop: (event) => {
        const drop = target(event);
        if (!drop) return;
        event.preventDefault();
        moveModel(providerName, drop.from, drop.to);
        endDrag();
      },
      onDragEnd: endDrag,
    };
  };

  const sortModels = useCallback((providerName: string) => {
    if (saving || loadError) return;
    applyModelOrder(sortModelEntries(config, savedModelIdsRef.current, providerName));
  }, [applyModelOrder, config, loadError, saving]);

  const removeModel = useCallback((providerName: string, index: number) => {
    savedModelIdsRef.current.get(providerName)?.splice(index, 1);
    setConfig((prev) => {
      const provider = prev.providers?.[providerName] ?? {};
      const models = [...(provider.models ?? [])];
      models.splice(index, 1);
      return { ...prev, providers: { ...(prev.providers ?? {}), [providerName]: { ...provider, models: models.length ? models : undefined } } };
    });
    setSelection({ type: "provider", name: providerName });
    closeDetail();
  }, [closeDetail]);

  const startModelSelection = useCallback((providerName: string, indices: Iterable<number> = [], anchor: number | null = null) => {
    // Entering closes the model detail and leaves no drag state behind.
    setSelection({ type: "provider", name: providerName });
    setModelSelection({ providerName, indices: new Set(indices) });
    selectionAnchorRef.current = anchor;
    draggedModelRef.current = null;
    setModelDrop(null);
  }, []);

  const exitModelSelection = useCallback(() => {
    setModelSelection(null);
    selectionAnchorRef.current = null;
    draggedModelRef.current = null;
    setModelDrop(null);
  }, []);

  const toggleSelectedModel = (providerName: string, index: number, shiftKey: boolean) => {
    if (!modelSelection || modelSelection.providerName !== providerName) return;
    const anchor = selectionAnchorRef.current;
    if (shiftKey && anchor !== null) {
      setModelSelection({ providerName, indices: extendModelSelection(modelSelection.indices, anchor, index) });
      return;
    }
    selectionAnchorRef.current = index;
    setModelSelection({ providerName, indices: toggleModelSelection(modelSelection.indices, index) });
  };

  const selectAllModels = (providerName: string) => {
    const count = config.providers?.[providerName]?.models?.length ?? 0;
    setModelSelection({ providerName, indices: new Set(Array.from({ length: count }, (_, index) => index)) });
    selectionAnchorRef.current = null;
  };

  const clearModelSelection = () => {
    setModelSelection((current) => current ? { ...current, indices: new Set() } : current);
    selectionAnchorRef.current = null;
  };

  const deleteSelectedModels = useCallback((providerName: string) => {
    if (saving || loadError || !modelSelection || modelSelection.providerName !== providerName) return;
    const next = removeModelEntries(config, savedModelIdsRef.current, providerName, [...modelSelection.indices]);
    if (!next) return;
    setConfig(next);
    setModelSelection({ providerName, indices: new Set() });
    selectionAnchorRef.current = null;
    setSavedOk(false);
    setSaveError(null);
    // The Delete button may have just disabled itself; keep focus inside the panel for Escape.
    selectAllModelsRef.current?.focus({ preventScroll: true });
  }, [config, loadError, modelSelection, saving]);

  const handleSave = useCallback(async () => {
    if (loadError) return;
    setSaving(true);
    setSaveError(null);
    setSavedOk(false);
    // A provider name typed but not applied with Rename is still a visible
    // edit: move the provider before writing, like every other field.
    let draft = config;
    const pendingName = providerNameDraft?.name.trim();
    if (providerNameDraft && pendingName && config.providers?.[providerNameDraft.provider]) {
      const renamed = applyProviderRename(config, providerNameDraft.provider, pendingName);
      if (!renamed) {
        setSaveError(t("models.providerIdTaken", { name: pendingName }));
        setSaving(false);
        return;
      }
      draft = renamed;
    }
    const draftSnapshot = JSON.stringify(draft);
    try {
      draft = normalizeContextWindowOverrides(draft);
      checkProviderEntries(draft);
      checkImageMaxBytes(draft);
      checkSamplingParams(draft);
      const res = await fetch("/api/models-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      await readJsonOrThrow(res);
      setSavedOk(true);
      setSavedConfigJson(draftSnapshot);
      setDefaultModelRevision((value) => value + 1);
      setTimeout(() => setSavedOk(false), 2000);
      // models.json just changed under the switches: providers may have been
      // renamed, models added, deleted or renamed. Re-verify the stored
      // patterns against the new catalog and re-read.
      const renames = [...renamesRef.current].map(([from, to]) => ({ from, to }));
      const modelRenames = collectModelRenames(draft, savedModelIdsRef.current, renamesRef.current);
      savedProvidersRef.current = new Set(Object.keys(draft.providers ?? {}));
      savedModelIdsRef.current = savedModelIds(draft);
      renamesRef.current.clear();
      enabledModels.resync(renames, modelRenames);
      // Runtime names follow the saved ids and `name`s. Until they arrive, the old runtime
      // name still equals the old saved `name`, so both move together.
      const nextSavedNames = savedProviderNames(draft);
      void refreshAuthProviders().then((refreshed) => { if (refreshed) setSavedNames(nextSavedNames); });
    } catch (e) {
      if (e instanceof ProviderEntryError) {
        setFilter("");
        setSaveError(t(PROVIDER_ENTRY_MESSAGES[e.problem], { provider: e.provider }));
        // pi would not load the entry: show it, to be filled in or deleted.
        setSelection({ type: "provider", name: e.provider });
        openDetail();
      } else if (e instanceof ContextWindowError) setSaveError(t("models.contextInvalid", { model: e.model }));
      else if (e instanceof SamplingParamsError) {
        setSaveError(t(e.field === "samplingParams" ? "models.samplingParamsInvalid" : "models.samplingByLevelInvalid", { model: e.model }));
      } else setSaveError(e instanceof ImageMaxBytesError ? t("models.imageMaxBytesInvalid", { model: e.model }) : errorMessage(e));
    } finally {
      setSaving(false);
    }
  }, [applyProviderRename, config, enabledModels, loadError, openDetail, providerNameDraft, refreshAuthProviders, t]);

  const savedConfig = useMemo(() => savedConfigJson === null ? null : JSON.parse(savedConfigJson) as ModelsJson, [savedConfigJson]);
  const dirty = savedConfig !== null && (!sameModelsConfigDraft(config, savedConfig)
    || Boolean(providerNameDraft && providerNameDraft.name.trim() !== providerNameDraft.provider));
  const showSaved = savedOk && !dirty;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => {
    onDirtyChange?.(false);
  }, [onDirtyChange]);

  const discardChanges = useCallback(() => {
    if (saving || savedConfigJson === null) return;
    try {
      const parsed = JSON.parse(savedConfigJson) as ModelsJson;
      const normalized = parsed.providers ? parsed : { ...parsed, providers: {} };
      setConfig(normalized);
      savedProvidersRef.current = new Set(Object.keys(normalized.providers ?? {}));
      savedModelIdsRef.current = savedModelIds(normalized);
      renamesRef.current.clear();
      setProviderNameDraft(null);
      setSaveError(null);
      setSavedOk(false);
      setModelSelection(null);
      selectionAnchorRef.current = null;
      draggedModelRef.current = null;
      setModelDrop(null);
      setSelection((current) => {
        if (!current || current.type === "oauth" || current.type === "apikey") return current;
        if (customSelectionExists(normalized, current)) return current;
        const keys = Object.keys(normalized.providers ?? {});
        return keys[0] ? { type: "provider", name: keys[0] } : null;
      });
    } catch {
      // savedConfigJson is always serialized by JSON.stringify
    }
  }, [savedConfigJson, saving]);

  const providers = Object.entries(config.providers ?? {}).filter(([id, entry]) => {
    if (!isOverridesOnly(entry) || savedNames.has(id)) return true;
    const managed = oauthProviders.some((provider) => provider.id === id) || apiKeyProviders.some((provider) => provider.id === id);
    return authListed && !managed;
  });
  const customProviderLabel = (providerId: string, entry: ProviderEntry) => providerSidebarLabel(
    providerId,
    entry,
    providerRuntimeName(
      providerNames[providerId] ?? enabledModels.view?.providers.find((provider) => provider.id === providerId)?.name,
      savedNames.get(providerId),
    ),
  );
  // `12/40` next to a provider makes a narrowed selector visible at a glance.
  const scopeBadge = (providerId: string) => {
    const label = providerBadgeLabel(enabledModels.view, providerId);
    return label ? <span className="models-sidebar-badge">{label}</span> : null;
  };

  const activeOAuth = oauthProviders.filter((p) => p.loggedIn);
  // An unresolved stored key still owns its provider, so it is listed with the configured ones.
  const activeApiKey = apiKeyProviders.filter((p) => p.configured || p.unresolved);
  const hasAnyProvider = activeOAuth.length > 0 || activeApiKey.length > 0 || providers.length > 0;
  const query = filter.trim().toLocaleLowerCase();
  const matches = (id: string, label: string) => !query || id.toLocaleLowerCase().includes(query) || label.toLocaleLowerCase().includes(query);
  const visibleOAuth = activeOAuth.filter((p) => matches(p.id, p.name));
  const visibleApiKey = activeApiKey.filter((p) => matches(p.id, p.displayName));
  // A matching provider includes all its children. Keep original slots for a matching model.
  const visibleProviders = providers.flatMap(([name, entry]) => {
    const label = customProviderLabel(name, entry);
    const showAll = matches(name, label);
    const models = entry.models ?? [];
    const rows = models.flatMap((model, index) =>
      showAll || matches(model.id, model.name ?? "") ? [{ model, index }] : []);
    return showAll || rows.length ? [{ name, label, rows, entry }] : [];
  });

  const openPicker = () => {
    setFilter("");
    setPickerOpen(true);
  };

  // Resolve current detail
  const detailContent = (() => {
    if (!selection) return null;
    if (selection.type === "oauth") {
      const p = oauthProviders.find((p) => p.id === selection.providerId);
      if (!p) return null;
      return <OAuthDetail key={p.id} provider={p} onRefresh={refreshAfterAuthChange} enabledModels={enabledModels} contextSettings={contextSettings(p.id)} />;
    }
    if (selection.type === "apikey") {
      const p = apiKeyProviders.find((p) => p.id === selection.providerId);
      if (!p) return null;
      return <ApiKeyDetail key={p.id} provider={p} onRefresh={refreshAfterAuthChange} enabledModels={enabledModels} contextSettings={contextSettings(p.id)} />;
    }
    if (selection.type === "provider") {
      const provider = config.providers?.[selection.name];
      // Only an entry the list shows as custom: an overrides-only one waits for the provider lists.
      if (!provider || !providers.some(([id]) => id === selection.name)) return null;
      return (
        <ProviderDetail
          key={selection.name}
          name={selection.name}
          editingName={providerNameDraft?.provider === selection.name ? providerNameDraft.name : selection.name}
          fallbackLabel={customProviderLabel(selection.name, {})}
          provider={provider}
          onChange={(p) => updateProvider(selection.name, p)}
          onEditingNameChange={(n) => setProviderNameDraft(n === selection.name ? null : { provider: selection.name, name: n })}
          onRename={(n) => renameProvider(selection.name, n)}
          onDelete={() => deleteProvider(selection.name)}
          onAddModel={() => addModel(selection.name)}
          onAddModels={(models) => addDiscoveredModels(selection.name, models)}
          enabledModels={enabledModels}
        />
      );
    }
    const provider = config.providers?.[selection.providerName];
    const model = provider?.models?.[selection.index];
    if (!model) return null;
    return (
      <ModelDetail
        key={`${selection.providerName}-${selection.index}`}
        providerName={selection.providerName}
        providerLabel={customProviderLabel(selection.providerName, provider)}
        onOpenProvider={() => setSelection({ type: "provider", name: selection.providerName })}
        provider={provider}
        model={model}
        onChange={(m) => updateModel(selection.providerName, selection.index, m)}
        onDelete={() => removeModel(selection.providerName, selection.index)}
      />
    );
  })();

  return (
    <>
    <ConfigPanelShell
      embedded={embedded} title={t("common.models")} subtitle="~/.pi/agent/models.json" closeLabel={t("i18n.close")} onClose={onClose}
      action={
        <ConfigListAction onClick={(event) => { event.preventDefault(); openPicker(); }}>
          {t("i18n.addProvider")}
        </ConfigListAction>
      }
    >
      <div
        style={{ display: "contents" }}
        onKeyDown={(event) => {
          // Escape leaves selection mode before Settings' own Escape closes the panel.
          if (!modelSelection || event.key !== "Escape" || event.defaultPrevented) return;
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          exitModelSelection();
        }}
      >

        {authError && <div className="models-load-notice" role="alert">
          <div><strong>{t("models.providersLoadFailed")}</strong><p>{t("models.providersLoadHelp")}</p></div>
          <ConfigButton size="small" onClick={() => { refreshAuthProviders(); enabledModels.refresh(); setDefaultModelRevision(value => value + 1); }} disabled={authRefreshing}>{t(authRefreshing ? "i18n.loading" : "i18n.refresh")}</ConfigButton>
        </div>}
        <EnabledModelsBanner controller={enabledModels} />

        {/* Body */}
        <ConfigSplitView>

          <ConfigSidebar>
            <DefaultModelSetting key={cwd ?? ""} cwd={cwd} revision={defaultModelRevision} scope={enabledModels.view} onConfigure={openPicker} />
            {hasAnyProvider && !modelSelection && (
              <div className="config-list-tools">
                <span>{t("i18n.provider")}</span>
                <ConfigSidebarFilter label={t("models.searchConfigured")} value={filter} onChange={setFilter} />
              </div>
            )}
            {navigation && !navigation.detailOpen && enabledModels.failure && (
              <div role="alert" className="config-sidebar-message is-error">
                {enabledModels.failure.messageKey ? t(enabledModels.failure.messageKey) : enabledModels.failure.message}
              </div>
            )}
            <ConfigSidebarList>
              {!loading && !hasAnyProvider && authListed && !query && (
                <ConfigEmptyState>{t("models.noProvidersConfigured")}</ConfigEmptyState>
              )}
              {query && !loading && !visibleOAuth.length && !visibleApiKey.length && !visibleProviders.length && (
                <div className="config-sidebar-message is-empty" role="status">{t("i18n.noResults")}</div>
              )}
              {/* Active OAuth subscriptions */}
              {visibleOAuth.map((p) => {
                const isSelected = selection?.type === "oauth" && selection.providerId === p.id;
                return (
                  <ConfigSidebarItem
                    key={p.id}
                    active={isSelected}
                    icon="chip"
                    description="OAuth"
                    aria-label={p.name}
                    onClick={() => setSelection({ type: "oauth", providerId: p.id })}
                  >
                    <ConfigSidebarText className="is-grow">{p.name}</ConfigSidebarText>
                    {scopeBadge(p.id)}
                  </ConfigSidebarItem>
                );
              })}

              {/* Active API key providers */}
              {visibleApiKey.map((p) => {
                const isSelected = selection?.type === "apikey" && selection.providerId === p.id;
                return (
                  <ConfigSidebarItem
                    key={p.id}
                    active={isSelected}
                    icon="chip"
                    description="API Key"
                    aria-label={p.displayName}
                    onClick={() => setSelection({ type: "apikey", providerId: p.id })}
                  >
                    <ConfigSidebarText className="is-grow">{p.displayName}</ConfigSidebarText>
                    {p.unresolved && (
                      <span role="img" aria-label={t("models.storedKeyUnresolved")} title={t("models.storedKeyUnresolved")}
                        style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--danger)", flexShrink: 0 }} />
                    )}
                    {scopeBadge(p.id)}
                  </ConfigSidebarItem>
                );
              })}

              {/* Custom providers */}
              {loading ? (
                 <div style={{ padding: "10px 8px", fontSize: 12, color: "var(--text-muted)" }}>{t("i18n.loading")}</div>
              ) : visibleProviders.map(({ name: pName, label, rows, entry }, providerIndex) => {
                const isProviderSelected = selection?.type === "provider" && selection.name === pName;
                const selecting = modelSelection?.providerName === pName;
                const selectedCount = selecting ? modelSelection.indices.size : 0;
                const expanded = selecting || Boolean(query) || !collapsed.has(pName);
                const noteId = `${switchPrefix}-note-${providerIndex}`;
                const modelCount = entry.models?.length ?? 0;
                const count = modelCount === 1 ? t("models.modelCountOne") : t("models.modelCount", { count: modelCount });
                return (
                  <div key={pName} className="models-sidebar-group">
                    {/* Provider row */}
                    <ConfigSidebarItem
                      onClick={() => { exitModelSelection(); setSelection({ type: "provider", name: pName }); }}
                      active={isProviderSelected}
                      aria-label={label}
                      icon="chip"
                      description={[count, entry.api].filter(Boolean).join(" · ")}
                      actions={
                        <>
                          <EnabledModelsProviderSwitch controller={enabledModels} providerId={pName} noteId={noteId} compact />
                          <span className="models-configure" aria-hidden="true">
                            <ConfigIcon icon="config" />
                            {t("common.settings")}
                          </span>
                        </>
                      }
                      disclosure={
                        <button
                          className="models-toggle"
                          type="button"
                          aria-expanded={expanded}
                          aria-label={`${t(expanded ? "i18n.collapse" : "i18n.expand")} · ${label}`}
                          disabled={selecting || Boolean(query)}
                          onClick={() => setCollapsed((current) => {
                            const next = new Set(current);
                            if (expanded) next.add(pName);
                            else next.delete(pName);
                            return next;
                          })}
                        >
                          <ConfigIcon icon="right" />
                        </button>
                      }
                    >
                      <ConfigSidebarText className="is-grow">
                        {label}
                      </ConfigSidebarText>
                      {scopeBadge(pName)}
                    </ConfigSidebarItem>
                    {embedded && <EnabledModelsProviderSwitchNote controller={enabledModels} providerId={pName} id={noteId} />}
                    {expanded && <div className="models-group-body">
                    {rows.map(({ model: m, index: i }) => {
                      const isModelSelected = selection?.type === "model" && selection.providerName === pName && selection.index === i;
                      const isChecked = selecting && modelSelection.indices.has(i);
                      let modelKey = modelKeysRef.current.get(m);
                      if (!modelKey) {
                        modelKey = `model-${++modelKeySequenceRef.current}`;
                        modelKeysRef.current.set(m, modelKey);
                      }
                      const drop = modelDrop?.providerName === pName && modelDrop.index === i ? modelDrop : null;
                      return (
                        <ConfigSidebarItem
                          key={modelKey}
                          active={!selecting && isModelSelected}
                          aria-pressed={selecting ? isChecked : undefined}
                          className={`models-sidebar-indented-item${isChecked ? " is-model-selected" : ""}`}
                          style={drop ? { boxShadow: `inset 0 ${drop.after ? "-2px" : "2px"} 0 var(--accent)` } : undefined}
                          aria-keyshortcuts={selecting || query ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
                          onClick={(event) => {
                            if (selecting) {
                              // Toggle the row instead of opening the model detail.
                              event.preventDefault();
                              toggleSelectedModel(pName, i, event.shiftKey);
                              return;
                            }
                            const openModel = selection?.type === "model" && selection.providerName === pName
                              ? selection.index
                              : null;
                            if (!query && openModel !== null && (event.shiftKey || event.ctrlKey || event.metaKey)) {
                              // A modified click on a second row starts selection mode from the open model.
                              event.preventDefault();
                              startModelSelection(pName, modifierClickSelection(openModel, i, event.shiftKey), i);
                              return;
                            }
                            setSelection({ type: "model", providerName: pName, index: i });
                          }}
                          onKeyDown={(event) => {
                            if (query || modelSelection || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                            const direction = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
                            if (direction === null) return;
                            event.preventDefault();
                            moveModel(pName, i, i + direction);
                          }}
                          {...(query ? {} : modelDragProps(pName, i, m.id))}
                        >
                          <ConfigSidebarText className="is-grow" title={m.id}>
                            {modelSidebarLabel(m) || t("i18n.newModel")}
                          </ConfigSidebarText>
                          {isChecked && (
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: "var(--accent)", flexShrink: 0 }}>
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                          {m.contextWindow && <span className="models-sidebar-badge" title={t("models.contextWindow")}>{m.contextWindow.toLocaleString()}</span>}
                          {m.reasoning && <span className="models-thinking" title={t("models.reasoning")}>T</span>}
                        </ConfigSidebarItem>
                      );
                    })}

                    {/* Keyed apart, so the Select button unmounts instead of becoming Delete and keeping the focus. */}
                    {query ? null : selecting ? (
                      <div key="selecting" className="models-sidebar-model-footer models-sidebar-selection-footer">
                        <button
                          type="button"
                          ref={selectAllModelsRef}
                          className="models-sidebar-selection-action is-grow"
                          onClick={() => selectAllModels(pName)}
                        >
                          {t("models.selectAll")}
                        </button>
                        <button
                          type="button"
                          className="models-sidebar-selection-action"
                          onClick={clearModelSelection}
                        >
                          {t("models.clearSelection")}
                        </button>
                        <button
                          type="button"
                          className="models-sidebar-selection-action is-danger"
                          disabled={saving || loadError !== null || selectedCount === 0}
                          onClick={() => deleteSelectedModels(pName)}
                        >
                          {t("models.deleteSelected", { count: selectedCount })}
                        </button>
                        <button
                          type="button"
                          className="models-sidebar-selection-action"
                          onClick={exitModelSelection}
                        >
                          {t("models.done")}
                        </button>
                      </div>
                    ) : (
                      <div key="footer" className="models-sidebar-model-footer">
                        <ConfigSidebarItem
                          className="models-sidebar-indented-item models-sidebar-add-item"
                          onClick={(e) => { e.stopPropagation(); addModel(pName); }}
                        >
                          <ConfigSidebarText>+ {t("models.addModel")}</ConfigSidebarText>
                        </ConfigSidebarItem>
                        <button
                          type="button"
                          className="models-sidebar-sort-button"
                          aria-label={t("models.sortByName")}
                          title={t("models.sortByName")}
                          disabled={saving || loadError !== null || rows.length < 2}
                          onClick={() => sortModels(pName)}
                        >
                          A–Z
                        </button>
                        {rows.length > 0 && <button
                          type="button"
                          className="models-sidebar-select-button"
                          disabled={saving || loadError !== null}
                          onClick={() => startModelSelection(pName)}
                        >
                          {t("models.select")}
                        </button>}
                      </div>
                    )}
                    </div>}
                  </div>
                );
              })}
            </ConfigSidebarList>
          </ConfigSidebar>

          <ConfigDetail motionKey={selection ? JSON.stringify(selection) : ""}>
            <ConfigDetailStack className="is-fill">
              {loading ? null : detailContent ?? (
                !hasAnyProvider && authListed ? (
                  <ConfigEmptyState>
                    {t("models.noProvidersConfigured")}
                  </ConfigEmptyState>
                ) : (
                  <ConfigEmptyState>{t("i18n.selectProviderModel")}</ConfigEmptyState>
                )
              )}
            </ConfigDetailStack>
          </ConfigDetail>
        </ConfigSplitView>

        {/* Footer */}
        <ConfigFooter status={(loadError || saveError) ? (
          <span style={{ color: "var(--danger)" }}>
            {loadError ? t("models.configUnreadable", { error: loadError }) : saveError}
          </span>
        ) : <span role="status">{t(saving ? "i18n.saving" : dirty ? "config.unsavedChanges" : showSaved ? "i18n.saved" : "config.noPendingChanges")} · {t("models.applyHelp")}</span>}>
          {!embedded && <ConfigButton onClick={onClose}>{t("i18n.cancel")}</ConfigButton>}
          {dirty && savedConfigJson !== null && (
            <ConfigButton onClick={discardChanges} disabled={saving}>{t("models.discardChanges")}</ConfigButton>
          )}
          <ConfigButton
            variant="primary"
            onClick={handleSave}
            disabled={saving || !dirty || loadError !== null}
            className={showSaved ? "is-success" : undefined}
          >
            {showSaved && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                className="config-button-success-icon">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
             <span>{showSaved ? t("i18n.saved") : saving ? t("i18n.saving") : t("i18n.save")}</span>
          </ConfigButton>
        </ConfigFooter>
      </div>
    </ConfigPanelShell>
    {pickerOpen && (
      <AddProviderPicker
        oauthProviders={oauthProviders}
        apiKeyProviders={apiKeyProviders}
        onSelectOAuth={(id) => { setSelection({ type: "oauth", providerId: id }); openDetail(); }}
        onSelectApiKey={(id) => { setSelection({ type: "apikey", providerId: id }); openDetail(); }}
        onAddCustom={() => { addCustomProvider(); openDetail(); }}
        onClose={() => setPickerOpen(false)}
      />
    )}
    </>
  );
}
