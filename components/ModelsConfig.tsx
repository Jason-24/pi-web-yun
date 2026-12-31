"use client";

import { useContext, useId, useState, useEffect, useEffectEvent, useLayoutEffect, useCallback, useMemo, useRef, type ButtonHTMLAttributes, type DragEvent } from "react";
import type { DiscoveredModel } from "@/lib/model-discovery";
import { useI18n } from "@/hooks/useI18n";
import { ContextWindowError, normalizeContextWindowOverrides, withContextWindowOverride } from "@/lib/model-context";
import { sameModelsConfigDraft } from "@/lib/settings-draft";
import { loadFoldedProviders, moveProviderFolds, saveProviderFolded } from "@/lib/provider-folds";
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
  readModelsConfigDraft,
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
  ConfigListFeedback,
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
import { enabledModelsProviderToggle, providerBadgeLabel } from "./enabled-models-helpers";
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
import { CustomProviderSetup, DefaultStar, ModelSpecs, ModelSymbol, type SetupStart } from "./CustomProviderSetup";
import { setNewChatModel } from "./model-setup";
import { SidebarMenu, type SidebarMenuAnchor } from "./SidebarMenu";
import { MoreIcon } from "./SidebarIcons";
import { useIsMobile } from "@/hooks/useIsMobile";

async function writeModelsConfig(draft: ModelsJson) {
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
}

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

type DefaultChoice = { provider: string; id: string; name: string };

function choiceKey(model: Pick<DefaultChoice, "provider" | "id">) {
  return JSON.stringify([model.provider, model.id]);
}

function useModelDefaults(cwd: string | null, revision: number, scope: EnabledModelsController["view"]) {
  const { t } = useI18n();
  const [models, setModels] = useState<DefaultChoice[]>([]);
  const [selected, setSelected] = useState("");
  const [thinking, setThinking] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const available = useMemo(() => new Map(models.map(model => [choiceKey(model), model])), [models]);

  useEffect(() => {
    const controller = new AbortController();
    setLoaded(false);
    setMessage("");
    setError("");
    const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    fetch(`/api/models${query}`, { signal: controller.signal }).then(async (res) => {
      const data = await readJsonOrThrow<{
        modelList?: DefaultChoice[];
        defaultModel?: { provider: string; modelId: string } | null;
        savedDefaultThinkingLevel?: string | null;
      }>(res);
      if (controller.signal.aborted) return;
      setModels(data.modelList ?? []);
      setSelected(data.defaultModel ? JSON.stringify([data.defaultModel.provider, data.defaultModel.modelId]) : "");
      setThinking(data.savedDefaultThinkingLevel ?? "");
      setLoaded(true);
    }).catch(err => {
      if (!controller.signal.aborted) setError(errorMessage(err));
    });
    return () => controller.abort();
  }, [cwd, revision, scope, attempt]);

  async function save(value: { model: DefaultChoice } | { thinkingLevel: string }) {
    if (busy || !loaded) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if ("model" in value) {
        await setNewChatModel(cwd, value.model.provider, value.model.id);
        setSelected(choiceKey(value.model));
        setMessage(t("models.defaultSaved"));
      } else {
        const res = await fetch("/api/models/default", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(cwd ? { cwd } : {}), thinkingLevel: value.thinkingLevel }),
        });
        await readJsonOrThrow(res);
        setThinking(value.thinkingLevel);
        setMessage(t("models.thinkingDefaultSaved"));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function choose(key: string) {
    const model = available.get(key);
    if (model && key !== selected) void save({ model });
  }

  return {
    models, available, selected, thinking, loaded, busy, message, error, choose,
    changeThinking: (level: string) => void save({ thinkingLevel: level }),
    reload: () => setAttempt(value => value + 1),
  };
}

function DefaultModelSetting({ defaults, onConfigure }: {
  defaults: ReturnType<typeof useModelDefaults>; onConfigure: () => void;
}) {
  const { t } = useI18n();
  const { models, available, selected, thinking, loaded, busy, message } = defaults;
  const value = available.has(selected) ? selected : "";
  return <details className="model-defaults" open>
    <summary className="model-defaults-toggle">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="3" fill="var(--bg-panel)" /><circle cx="15" cy="17" r="3" fill="var(--bg-panel)" />
      </svg>
      <span>{t("models.newChatDefaults")}</span>
      <span className="model-defaults-hint" role="status">
        <span>{busy ? t("i18n.saving") : message || t("models.defaultInstant")}</span>
        <span aria-hidden="true">{busy ? t("i18n.saving") : message ? t("i18n.saved") : t("models.defaultInstant")}</span>
      </span>
      <svg className="model-defaults-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
    </summary>
    <div className="model-defaults-body">
      <div className="model-defaults-fields">
        <div className="model-defaults-field">
          <label htmlFor="settings-default-model" title={t("models.defaultHelp")}>{t("models.defaultForNewChats")}</label>
          <div className="model-defaults-control">
            <select id="settings-default-model" value={value} disabled={busy || !loaded || !models.length}
              onChange={event => defaults.choose(event.target.value)}>
              {!value && <option value="" disabled>{t("models.defaultSelect")}</option>}
              {models.map(model => <option key={choiceKey(model)} value={choiceKey(model)}>{model.name || model.id} · {model.provider}</option>)}
            </select>
          </div>
        </div>
        <div className="model-defaults-field">
          <label htmlFor="settings-default-thinking" title={t("models.thinkingDefaultHelp")}>{t("models.thinkingDefault")}</label>
          <div className="model-defaults-control">
            <select id="settings-default-thinking" value={thinking} disabled={busy || !loaded}
              onChange={event => defaults.changeThinking(event.target.value)}>
              {!thinking && <option value="" disabled>{t("models.thinkingDefaultSelect")}</option>}
              {(["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const).map(level =>
                <option key={level} value={level}>{t(`chat.reasoningShort.${level}`)}</option>)}
            </select>
          </div>
        </div>
      </div>
      {loaded && !models.length && <div className="model-defaults-empty">
        <p>{t("models.noDefaultModels")}</p>
        <ConfigButton size="small" onClick={onConfigure}>{t("i18n.addProvider")}</ConfigButton>
      </div>}
    </div>
  </details>;
}

export function ModelsConfig({ onClose, embedded = false, cwd = null, initialTarget = null, onDirtyChange, pauseAutosave = false }: {
  onClose: () => void; embedded?: boolean; cwd?: string | null;
  /** The pane to open on instead of the remembered one, or the Add provider picker. */
  initialTarget?: ModelsSettingsTarget | null;
  /** Reports whether closing Settings would discard a models.json draft. */
  onDirtyChange?: (dirty: boolean, saving: boolean) => void;
  pauseAutosave?: boolean;
}) {
  const { t } = useI18n();
  const navigation = useContext(ConfigDetailNavigationContext);
  const { openDetail, closeDetail } = useConfigDetailNavigation();
  // `enabledModels` lives in pi's settings, so its switches apply immediately.
  const enabledModels = useEnabledModels(cwd);
  const [config, setConfig] = useState<ModelsJson>({ providers: {} });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  // A failure belongs only to the submitted draft. A later edit can have
  // identical content, including after discarding and re-entering a value.
  const [failure, setFailure] = useState<{ draft: ModelsJson; message: string; retryable: boolean } | null>(null);
  const saveError = failure?.draft === config ? failure : null;
  // Set when models.json could not be read. Saving stays disabled: the draft
  // would not contain the file's providers, and a save replaces the whole file.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);
  /** models.json as last loaded or saved; the draft is dirty once it differs. */
  const [savedConfigJson, setSavedConfigJson] = useState<string | null>(null);
  const [defaultModelRevision, setDefaultModelRevision] = useState(0);
  const [setup, setSetup] = useState<SetupStart | null>(null);
  const [addedKey, setAddedKey] = useState("");
  const addedRow = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!addedKey) return;
    addedRow.current?.focus({ preventScroll: true });
    addedRow.current?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setAddedKey(""), 2400);
    return () => clearTimeout(timer);
  }, [addedKey]);
  const defaults = useModelDefaults(cwd, defaultModelRevision, enabledModels.view);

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
  /** The custom provider whose row menu is open, and where it opens. */
  const [providerMenu, setProviderMenu] = useState<{ provider: string; anchor: SidebarMenuAnchor; trigger: HTMLElement } | null>(null);
  const mobile = useIsMobile();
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
  /** Custom providers whose models are not listed; they show how many they have (#2389). */
  const [foldedProviders, setFoldedProviders] = useState<ReadonlySet<string>>(() => loadFoldedProviders("settings"));
  const setProviderFolded = useCallback((name: string, folded: boolean) => {
    setFoldedProviders((prev) => {
      if (prev.has(name) === folded) return prev;
      const next = new Set(prev);
      if (folded) next.add(name);
      else next.delete(name);
      return next;
    });
    saveProviderFolded("settings", name, folded);
  }, []);
  /** Receives the focus a removed Select button cannot keep, so Escape still reaches the panel. */
  const selectAllModelsRef = useRef<HTMLButtonElement | null>(null);
  const selectingProviderRef = useRef<string | null>(null);
  /** A provider id stays local to its field until Rename is applied. */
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
      .then((r) => readJsonOrThrow<unknown>(r))
      .then((d) => {
        const normalized = readModelsConfigDraft(d);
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
        setEditError(null);
      } catch (error) {
        setEditError(errorMessage(error));
      }
    },
  });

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
    setProviderFolded(newName, foldedProviders.has(oldName));
    setSelection((prev) => {
      if (!prev) return prev;
      if (prev.type === "provider" && prev.name === oldName) return { type: "provider", name: newName };
      if (prev.type === "model" && prev.providerName === oldName) return { ...prev, providerName: newName };
      return prev;
    });
    return next;
  }, [foldedProviders, setProviderFolded]);

  const renameProvider = useCallback((oldName: string, newName: string) => {
    if (applyProviderRename(config, oldName, newName)) setEditError(null);
    else setEditError(t("models.providerIdTaken", { name: newName }));
  }, [applyProviderRename, config, t]);

  const deleteProvider = useCallback((name: string) => {
    const next = deleteProviderEntry(config, {
      savedProviders: savedProvidersRef.current,
      renames: renamesRef.current,
      slots: savedModelIdsRef.current,
    }, name);
    const remaining = Object.keys(next.providers ?? {});
    setEditError(null);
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
    setEditError(null);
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
    setProviderFolded(providerName, false);
    setModelSelection({ providerName, indices: new Set(indices) });
    selectionAnchorRef.current = anchor;
    draggedModelRef.current = null;
    setModelDrop(null);
  }, [setProviderFolded]);

  const exitModelSelection = useCallback(() => {
    setModelSelection(null);
    selectionAnchorRef.current = null;
    draggedModelRef.current = null;
    setModelDrop(null);
  }, []);

  const toggleProviderModels = (providerName: string) => {
    // Its rows and their footer go, so a selection there could be neither seen nor deleted.
    if (modelSelection?.providerName === providerName) exitModelSelection();
    setProviderFolded(providerName, !foldedProviders.has(providerName));
  };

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
    setEditError(null);
    // The Delete button may have just disabled itself; keep focus inside the panel for Escape.
    selectAllModelsRef.current?.focus({ preventScroll: true });
  }, [config, loadError, modelSelection, saving]);

  // Read the latest controllers without restarting the debounce on unrelated renders.
  const saveDraft = useEffectEvent(async () => {
    setSaving(true);
    setFailure(null);
    setSavedOk(false);
    const draft = config;
    const draftSnapshot = JSON.stringify(draft);
    // Scope updates must use the same names and model slots as this PUT.
    const renames = [...renamesRef.current].map(([from, to]) => ({ from, to }));
    const modelRenames = collectModelRenames(draft, savedModelIdsRef.current, renamesRef.current);
    try {
      await writeModelsConfig(draft);
      setSavedOk(true);
      setSavedConfigJson(draftSnapshot);
      setDefaultModelRevision((value) => value + 1);
      // models.json just changed under the switches: providers may have been
      // renamed, models added, deleted or renamed. Re-verify the stored
      // patterns against the new catalog and re-read.
      savedProvidersRef.current = new Set(Object.keys(draft.providers ?? {}));
      savedModelIdsRef.current = savedModelIds(draft);
      renamesRef.current.clear();
      // The fold moved with the provider here already; the model selector's follows once saved.
      moveProviderFolds("selector", renames);
      enabledModels.resync(renames, modelRenames);
      // Runtime names follow the saved ids and `name`s. Until they arrive, the old runtime
      // name still equals the old saved `name`, so both move together.
      const nextSavedNames = savedProviderNames(draft);
      void refreshAuthProviders().then((refreshed) => { if (refreshed) setSavedNames(nextSavedNames); });
    } catch (e) {
      const fail = (message: string, retryable = false) => setFailure({ draft, message, retryable });
      if (e instanceof ProviderEntryError) {
        fail(t(PROVIDER_ENTRY_MESSAGES[e.problem], { provider: e.provider }));
      } else if (e instanceof ContextWindowError) fail(t("models.contextInvalid", { model: e.model }));
      else if (e instanceof SamplingParamsError) {
        fail(t(e.field === "samplingParams" ? "models.samplingParamsInvalid" : "models.samplingByLevelInvalid", { model: e.model }));
      } else if (e instanceof ImageMaxBytesError) fail(t("models.imageMaxBytesInvalid", { model: e.model }));
      else fail(errorMessage(e), true);
    } finally {
      setSaving(false);
    }
  });

  const savedConfig = useMemo(() => savedConfigJson === null ? null : JSON.parse(savedConfigJson) as ModelsJson, [savedConfigJson]);
  const pendingRename = Boolean(providerNameDraft && providerNameDraft.name.trim() !== providerNameDraft.provider);
  const dirty = savedConfig !== null && (!sameModelsConfigDraft(config, savedConfig) || pendingRename);
  const showSaved = savedOk && !dirty;

  useEffect(() => {
    if (!savedOk) return;
    const timer = setTimeout(() => setSavedOk(false), 2000);
    return () => clearTimeout(timer);
  }, [savedOk, savedConfigJson]);

  // Publish the new baseline and write state together before Settings decides
  // whether an exit requested during the write would discard a later edit.
  useLayoutEffect(() => {
    onDirtyChange?.(dirty, saving);
  }, [dirty, saving, onDirtyChange]);

  // Save shortly after the last edit. A pending provider id waits for Rename,
  // and a model without an id waits until one is typed.
  const incomplete = Object.values(config.providers ?? {}).some((entry) => entry.models?.some((model) => !model.id.trim()));
  const readyToSave = dirty && !pauseAutosave && !saving && !loadError && !pendingRename && !incomplete && !saveError;
  useLayoutEffect(() => {
    if (!readyToSave) return;
    const timer = setTimeout(() => void saveDraft(), 700);
    return () => clearTimeout(timer);
  }, [config, readyToSave]);
  useEffect(() => () => {
    onDirtyChange?.(false, false);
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
      setEditError(null);
      setFailure(null);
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
  // Disabling one provider can block a different one above it. Keep this
  // changing reason next to the filter so it doesn't resize the earlier row.
  const scope = enabledModels.view;
  const lastProvider = scope?.editable && scope.enabledTotal > 0
    ? scope.providers.find(p => p.enabledCount === scope.enabledTotal && enabledModelsProviderToggle(scope, p).reason === "last-model")
    : undefined;
  const lastNoteId = `${switchPrefix}-last`;
  const providerNoteId = (id: string, key: string | number = id) =>
    id === lastProvider?.id ? lastNoteId : `${switchPrefix}-note-${key}`;
  const providerNote = (provider: string, noteId: string) => embedded && noteId !== lastNoteId && (
    <EnabledModelsProviderSwitchNote controller={enabledModels} providerId={provider} id={noteId} />
  );
  // A matching provider includes all its children. Keep original slots for a matching model.
  const visibleProviders = providers.flatMap(([name, entry]) => {
    const label = customProviderLabel(name, entry);
    const showAll = matches(name, label);
    const models = entry.models ?? [];
    const rows = models.flatMap((model, index) =>
      showAll || matches(model.id, model.name ?? "") ? [{ model, index }] : []);
    return showAll || rows.length ? [{ name, label, rows, entry }] : [];
  });

  // A quick setup is its own transaction. An unfinished edit in another provider
  // stays in the draft and must never be committed by the setup's Save button.
  const reservedIds = new Set([
    ...Object.keys(config.providers ?? {}), ...Object.keys(savedConfig?.providers ?? {}),
    ...Object.keys(providerNames), ...apiKeyProviders.map(p => p.id), ...oauthProviders.map(p => p.id),
    ...(enabledModels.view?.providers.map(p => p.id) ?? []),
    ...(providerNameDraft ? [providerNameDraft.name.trim()] : []),
  ]);
  function canAppend(id: string, entry: ProviderEntry) {
    return providerNameDraft?.provider !== id && !!savedConfig?.providers?.[id]
      && JSON.stringify(savedConfig.providers[id]) === JSON.stringify(entry);
  }

  async function saveSetup(id: string, entry: ProviderEntry, revealId?: string) {
    if (!savedConfig || loading || saving || loadError) throw new Error(loadError ?? t("i18n.loading"));
    const append = setup?.kind === "existing" && setup.id === id;
    if (append) {
      if (config.providers?.[id] !== setup.provider || !canAppend(id, setup.provider)) {
        throw new Error(t("config.unsavedChanges"));
      }
    } else if (reservedIds.has(id)) throw new Error(t("models.providerIdTaken", { name: id }));
    const next = { ...savedConfig, providers: { ...savedConfig.providers, [id]: entry } };
    setSaving(true);
    try {
      await writeModelsConfig(next);
      setSavedConfigJson(JSON.stringify(next));
      savedProvidersRef.current.add(id);
      savedModelIdsRef.current.set(id, (entry.models ?? []).map(model => model.id));
      setConfig(before => ({ ...before, providers: { ...before.providers, [id]: entry } }));
      setSavedNames(savedProviderNames(next));
      setSelection({ type: "provider", name: id });
      setDefaultModelRevision(value => value + 1);
      if (revealId) {
        setFilter("");
        setSetup(null);
        setAddedKey(choiceKey({ provider: id, id: revealId }));
      }
      if (append && enabledModels.view?.scope === "global") {
        enabledModels.resync([], []);
      } else if (!append && enabledModels.view?.scope === "global" && enabledModels.view.patterns?.length) {
        enabledModels.setProvider(id, true);
      } else enabledModels.refresh();
      void refreshAuthProviders();
    } finally {
      setSaving(false);
    }
  }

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
          saving={saving}
          onEditingNameChange={(n) => {
            setEditError(null);
            setProviderNameDraft(n === selection.name ? null : { provider: selection.name, name: n });
          }}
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
        saving={saving}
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
            <DefaultModelSetting key={cwd ?? ""} defaults={defaults} onConfigure={openPicker} />
            {defaults.error && (
              <div role="alert" className="config-sidebar-message is-error">
                {defaults.error}
                <ConfigButton size="small" onClick={defaults.reload}>{t("i18n.refresh")}</ConfigButton>
              </div>
            )}
            {hasAnyProvider && !modelSelection && (
              <div className="config-list-tools">
                <span>{t("i18n.provider")}</span>
                <ConfigSidebarFilter label={t("models.searchConfigured")} value={filter} onChange={setFilter} />
              </div>
            )}
            {(hasAnyProvider || enabledModels.failure) && (
              <ConfigListFeedback error={enabledModels.failure?.messageKey ? t(enabledModels.failure.messageKey) : enabledModels.failure?.message}>
                {lastProvider && <span id={lastNoteId}>{t("models.enabledLastModel")}</span>}
              </ConfigListFeedback>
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
                const noteId = providerNoteId(p.id);
                // Built-in providers share the custom rows' frame and switch.
                return (
                  <div key={p.id} className="models-sidebar-group">
                  <ConfigSidebarItem
                    active={isSelected}
                    icon="chip"
                    description="OAuth"
                    aria-label={p.name}
                    actions={<EnabledModelsProviderSwitch controller={enabledModels} providerId={p.id} noteId={noteId} compact />}
                    onClick={() => setSelection({ type: "oauth", providerId: p.id })}
                  >
                    <ConfigSidebarText className="is-grow">{p.name}</ConfigSidebarText>
                    {scopeBadge(p.id)}
                  </ConfigSidebarItem>
                  {providerNote(p.id, noteId)}
                  </div>
                );
              })}

              {/* Active API key providers */}
              {visibleApiKey.map((p) => {
                const isSelected = selection?.type === "apikey" && selection.providerId === p.id;
                const noteId = providerNoteId(p.id);
                // Built-in providers share the custom rows' frame and switch.
                return (
                  <div key={p.id} className="models-sidebar-group">
                  <ConfigSidebarItem
                    active={isSelected}
                    icon="chip"
                    description="API Key"
                    aria-label={p.displayName}
                    actions={<EnabledModelsProviderSwitch controller={enabledModels} providerId={p.id} noteId={noteId} compact />}
                    onClick={() => setSelection({ type: "apikey", providerId: p.id })}
                  >
                    <ConfigSidebarText className="is-grow">{p.displayName}</ConfigSidebarText>
                    {p.unresolved && (
                      <span role="img" aria-label={t("models.storedKeyUnresolved")} title={t("models.storedKeyUnresolved")}
                        style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--danger)", flexShrink: 0 }} />
                    )}
                    {scopeBadge(p.id)}
                  </ConfigSidebarItem>
                  {providerNote(p.id, noteId)}
                  </div>
                );
              })}

              {/* Custom providers */}
              {loading ? (
                 <div style={{ padding: "10px 8px", fontSize: 12, color: "var(--text-muted)" }}>{t("i18n.loading")}</div>
              ) : visibleProviders.map(({ name: pName, label, rows, entry }, providerIndex) => {
                const isProviderSelected = selection?.type === "provider" && selection.name === pName;
                const selecting = modelSelection?.providerName === pName;
                const selectedCount = selecting ? modelSelection.indices.size : 0;
                const expanded = selecting || Boolean(query) || !foldedProviders.has(pName);
                const noteId = providerNoteId(pName, providerIndex);
                const modelCount = entry.models?.length ?? 0;
                const canFetch = canAppend(pName, entry);
                const count = modelCount === 1 ? t("models.modelCountOne") : t("models.modelCount", { count: modelCount });
                return (
                  <div key={pName} className="models-sidebar-group">
                    {/* Provider row */}
                    {/* The row shows or hides its models; settings live in the row's menu. */}
                    <ConfigSidebarItem
                      onClick={(event) => {
                        event.preventDefault();
                        if (selecting || query) return;
                        toggleProviderModels(pName);
                      }}
                      active={isProviderSelected}
                      aria-label={label}
                      aria-expanded={expanded}
                      icon="chip"
                      description={[count, entry.api].filter(Boolean).join(" · ")}
                      actions={
                        <>
                          <EnabledModelsProviderSwitch controller={enabledModels} providerId={pName} noteId={noteId} compact />
                          <button
                            type="button"
                            className="models-more"
                            aria-label={`${t("sidebar.moreActions")} · ${label}`}
                            title={t("sidebar.moreActions")}
                            aria-haspopup="menu"
                            aria-expanded={providerMenu?.provider === pName}
                            onClick={(event) => setProviderMenu(providerMenu?.provider === pName ? null : {
                              provider: pName, trigger: event.currentTarget,
                              anchor: { kind: "rect", rect: event.currentTarget.getBoundingClientRect(), align: "end" },
                            })}
                          >
                            <MoreIcon size={18} />
                          </button>
                        </>
                      }
                      disclosure={
                        <span className="models-toggle" data-expanded={expanded} aria-hidden="true">
                          <ConfigIcon icon="right" />
                        </span>
                      }
                    >
                      <ConfigSidebarText className="is-grow">
                        {label}
                      </ConfigSidebarText>
                      {scopeBadge(pName)}
                    </ConfigSidebarItem>
                    {providerNote(pName, noteId)}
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
                      const key = choiceKey({ provider: pName, id: m.id });
                      const active = defaults.selected === key;
                      return (
                        <div className="models-quick-row" key={modelKey} data-added={addedKey === key || undefined}>
                          <ConfigSidebarItem
                            ref={addedKey === key ? addedRow : undefined}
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
                            <ModelSymbol id={m.id} />
                            <ConfigSidebarText className="is-grow" title={m.id}>
                              {modelSidebarLabel(m) || t("i18n.newModel")}
                            </ConfigSidebarText>
                            {isChecked && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: "var(--accent)", flexShrink: 0 }}>
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                            {addedKey === key ? <span role="status" className="models-added-label">{t("i18n.saved")}</span> : <ModelSpecs model={m} />}
                          </ConfigSidebarItem>
                          {!selecting && defaults.available.has(key) && (
                            <button type="button" className="models-default-star" aria-pressed={active}
                              aria-label={`${t("models.setDefault")} · ${m.id}`} title={t("models.setDefault")}
                              disabled={defaults.busy || !defaults.loaded}
                              onClick={() => defaults.choose(key)}>
                              <DefaultStar active={active} />
                            </button>
                          )}
                        </div>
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
                        {/* One way in: a saved provider fetches its list (manual entry is in the same dialog). */}
                        <ConfigSidebarItem
                          className="models-sidebar-indented-item models-sidebar-add-item"
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!canFetch) return addModel(pName);
                            event.preventDefault();
                            setSetup({ kind: "existing", id: pName, provider: entry, fetch: true });
                          }}
                        >
                          <ConfigSidebarText>+ {t("models.addModel")}</ConfigSidebarText>
                        </ConfigSidebarItem>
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
        {(!embedded || !navigation || navigation.detailOpen || dirty || showSaved || saving || saveError || editError || loadError) && (
          <ConfigFooter status={(loadError || editError || saveError) ? (
            <span style={{ color: "var(--danger)" }}>
              {loadError ? t("models.configUnreadable", { error: loadError }) : editError ?? saveError?.message}
            </span>
          ) : <span role="status">{t(saving || readyToSave ? "i18n.saving" : dirty ? "config.unsavedChanges" : showSaved ? "i18n.saved" : "models.defaultInstant")} · {t("models.applyHelp")}</span>}>
            {saveError?.retryable && !pendingRename && (
              <ConfigButton onClick={() => setFailure(null)} disabled={saving}>{t("overview.retry")}</ConfigButton>
            )}
            {dirty && (saveError || editError || pendingRename || incomplete) && (
              <ConfigButton onClick={discardChanges} disabled={saving}>{t("models.discardChanges")}</ConfigButton>
            )}
            {!embedded && <ConfigButton onClick={onClose}>{t("i18n.close")}</ConfigButton>}
          </ConfigFooter>
        )}
      </div>
    </ConfigPanelShell>
    {(() => {
      const menuEntry = providerMenu ? config.providers?.[providerMenu.provider] : undefined;
      const name = providerMenu?.provider ?? "";
      const count = menuEntry?.models?.length ?? 0;
      const busy = saving || loadError !== null;
      return <SidebarMenu open={Boolean(menuEntry)} anchor={providerMenu?.anchor ?? null} sheet={mobile} width={220}
        ariaLabel={t("sidebar.moreActions")} cancelLabel={t("i18n.cancel")} returnFocusTo={providerMenu?.trigger ?? null}
        onClose={() => setProviderMenu(null)} items={[
          { type: "item", id: "settings", label: t("common.settings"), icon: <ConfigIcon icon="config" />,
            onSelect: () => { exitModelSelection(); setSelection({ type: "provider", name }); openDetail(); } },
          // A filtered list hides part of the order, so sorting and selection wait for the full list.
          { type: "item", id: "sort", label: t("models.sortByName"), disabled: busy || count < 2 || Boolean(query),
            onSelect: () => sortModels(name) },
          { type: "item", id: "select", label: t("models.select"), disabled: busy || count === 0 || Boolean(query),
            onSelect: () => startModelSelection(name) },
        ]} />;
    })()}
    {pickerOpen && (
      <AddProviderPicker
        oauthProviders={oauthProviders}
        apiKeyProviders={apiKeyProviders}
        onSelectOAuth={(id) => { setSelection({ type: "oauth", providerId: id }); openDetail(); }}
        onSelectApiKey={(id) => { setSelection({ type: "apikey", providerId: id }); openDetail(); }}
        onAddCustom={(provider, fetch) => setSetup({ kind: "new", provider, fetch })}
        onClose={() => setPickerOpen(false)}
      />
    )}
    {setup && (
      <CustomProviderSetup
        start={setup}
        taken={reservedIds}
        blocked={loadError ?? (loading || saving ? t("i18n.loading") : null)}
        enabledModels={enabledModels}
        onSave={saveSetup}
        onDefault={async (id, modelId) => {
          await setNewChatModel(cwd, id, modelId);
          setDefaultModelRevision(value => value + 1);
        }}
        onClose={() => setSetup(null)}
      />
    )}
    </>
  );
}
