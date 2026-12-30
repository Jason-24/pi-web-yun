"use client";

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useBackToClose } from "@/hooks/useBackToClose";
import { errorMessage } from "@/lib/errors";
import { listenForStackedDialogEscape } from "@/lib/stacked-dialog";
import { checkImageMaxBytes, ImageMaxBytesError } from "@/lib/model-image-limits";
import { checkSamplingParams, SamplingParamsError } from "@/lib/model-sampling-params";
import { ConfigButton, ConfigConfirmDialog, ConfigField } from "./SettingsUi";
import { ConfigIcon } from "./ConfigIcon";
import { CheckIcon, CloseIcon, PlusIcon, RefreshIcon, SearchIcon } from "./SidebarIcons";
import { Check, HeaderListEditor, SecretTextInput, TextInput } from "./model-config-fields";
import { API_OPTIONS, type ModelEntry, type ProviderEntry } from "./model-config-types";
import type { EnabledModelsController } from "./EnabledModelsSection";
import { ModelDetail, ModelSettingsFields } from "./ModelDetail";
import { ProviderIcon } from "./ProviderIcon";
import {
  fetchProviderModels, mergeSetupModels, probeSelection, setupSelection, suggestProviderId, validProviderAddress,
  type ManualModelDraft, type ManualModelRow, type ModelProbe,
} from "./model-setup";

export type SetupStart =
  | { kind: "new"; provider?: ProviderEntry; fetch?: boolean; advanced?: boolean }
  | { kind: "existing"; id: string; provider: ProviderEntry; fetch: boolean };

export function QuickConnect({ disabled, onOpen }: { disabled: boolean; onOpen: (start: SetupStart) => void }) {
  const { t } = useI18n();
  const uid = useId();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [invalid, setInvalid] = useState(false);

  function open(fetch: boolean) {
    if (disabled) return;
    if (fetch && !validProviderAddress(url.trim())) {
      setInvalid(true);
      document.getElementById(uid + "-url")?.focus();
      return;
    }
    const provider = { api: API_OPTIONS[0], baseUrl: url.trim(), apiKey: key.trim() || undefined };
    onOpen({ kind: "new", provider, fetch, advanced: !fetch });
    setUrl("");
    setKey("");
    setInvalid(false);
  }

  return (
    <section className="model-connect" aria-labelledby={uid}>
      <div className="model-connect-heading">
        <ConfigIcon icon="plug" />
        <h3 id={uid}>{t("setup.quick")}</h3>
        <ConfigButton size="small" variant="ghost" disabled={disabled} onClick={() => open(false)}>
          {t("setup.more")}<ConfigIcon icon="right" />
        </ConfigButton>
      </div>
      <div className="model-connect-fields" onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
          event.preventDefault();
          open(true);
        }
      }}>
        <div>
          <label htmlFor={uid + "-url"}>{t("setup.address")}</label>
          <TextInput id={uid + "-url"} value={url} placeholder="https://api.example.com/v1" inputMode="url"
            onChange={value => { setUrl(value); setInvalid(false); }} />
        </div>
        <div>
          <label htmlFor={uid + "-key"}>API Key</label>
          <SecretTextInput id={uid + "-key"} value={key} placeholder="sk-••••••••" onChange={setKey} />
        </div>
        <ConfigButton variant="primary" disabled={disabled} onClick={() => open(true)}>{t("setup.fetch")}</ConfigButton>
      </div>
      {invalid && <p role="alert" className="setup-error">{t("setup.invalidUrl")}</p>}
    </section>
  );
}

export function DefaultStar({ active }: { active: boolean }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"
    fill={active ? "currentColor" : "none"} aria-hidden="true"><path d="m12 2 3 6.4 7 .9-5.1 4.9 1.4 7L12 18l-6.3 3.2 1.4-7L2 9.3l7-.9Z" /></svg>;
}

interface SetupProps {
  start: SetupStart;
  taken: ReadonlySet<string>;
  blocked: string | null;
  enabledModels: EnabledModelsController;
  onSave: (providerId: string, provider: ProviderEntry, revealId?: string) => Promise<void>;
  onDefault: (providerId: string, modelId: string) => Promise<void>;
  onClose: () => void;
}

const protocolLabels = ["OpenAI · Chat Completions", "OpenAI · Responses", "Anthropic · Messages", "Google · Gemini"];

export function ModelSymbol({ id }: { id: string }) {
  const family = id.toLowerCase().split("/").pop() ?? "";
  const provider = family.startsWith("claude") ? "anthropic"
    : family.startsWith("gemini") ? "google"
    : family.startsWith("gpt") ? "openai"
    : family.startsWith("deepseek") ? "deepseek"
    : family.startsWith("mistral") ? "mistral" : "";
  return provider ? <ProviderIcon id={provider} size={20} /> : <ConfigIcon icon="chip" />;
}

function ProbeLabel({ result }: { result?: ModelProbe }) {
  const { t } = useI18n();
  if (!result) return null;
  if (result.phase === "error") return <small className="setup-error">{result.message}</small>;
  return <small className="setup-ok">
    {t("models.testPassed")}{result.latencyMs !== undefined && ` · ${result.latencyMs} ms`}
  </small>;
}

export function ModelSpecs({ model }: { model: ModelEntry }) {
  const { t } = useI18n();
  const n = model.contextWindow;
  return (
    <span className="setup-specs">
      {model.reasoning && <span>{t("setup.reason")}</span>}
      {model.input?.includes("image") && <span>{t("setup.image")}</span>}
      {n !== undefined && n > 0 && <code title={`${t("models.contextWindow")} · ${n}`}>
        {n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : n}
      </code>}
    </span>
  );
}

function ManualModelFields({ providerName, provider, draft, parsed, idError, showInvalid, onChange, onSubmit }: {
  providerName: string;
  provider: ProviderEntry;
  draft: ManualModelDraft;
  parsed: ReturnType<typeof setupSelection>["rows"][number]["parsed"];
  idError: string;
  showInvalid: boolean;
  onChange: (draft: ManualModelDraft) => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const uid = useId();
  const { model, invalid } = parsed;
  const [expanded, setExpanded] = useState(true);
  const [fullOpen, setFullOpen] = useState(false);
  const fullFields = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!fullOpen) return;
    const region = fullFields.current;
    if (showInvalid) {
      region?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const container = region?.closest(".setup-content");
    if (!region || !container) return;
    // On short screens reveal the beginning of the new fields, keeping the trigger in view.
    const room = container.getBoundingClientRect().bottom - region.getBoundingClientRect().top;
    const preview = Math.min(200, container.clientHeight / 2);
    if (room < preview) container.scrollTop += preview - room;
  }, [fullOpen, showInvalid]);

  useEffect(() => {
    if (showInvalid) setFullOpen(true);
  }, [showInvalid]);

  function changeSettings(next: ModelEntry) {
    // Keep the raw input, even an unfinished token count, when a different field changes.
    onChange({
      ...next,
      id: draft.id,
      name: next.name === model.name ? draft.name : next.name,
      contextWindow: next.contextWindow === model.contextWindow ? draft.contextWindow : next.contextWindow,
      maxTokens: next.maxTokens === model.maxTokens ? draft.maxTokens : next.maxTokens,
    });
  }

  const showParams = expanded || invalid.length > 0;

  return (
    <div className="setup-manual">
      <div className="model-field-pair">
        <ConfigField label="Model ID" htmlFor={uid + "-id"}>
          <input id={uid + "-id"} autoFocus value={draft.id} placeholder="model-id" autoComplete="off" spellCheck={false}
            aria-invalid={!!idError} aria-describedby={idError ? uid + "-id-error" : undefined}
            onChange={e => onChange({ ...draft, id: e.target.value })}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.id.trim()) {
                e.preventDefault();
                onSubmit();
              }
            }} />
          {idError && <small role="alert" className="setup-error" id={uid + "-id-error"}>{idError}</small>}
        </ConfigField>
        <ConfigField label={t("models.providerDisplayName")} htmlFor={uid + "-name"}>
          <TextInput id={uid + "-name"} value={draft.name ?? ""} placeholder={draft.id.trim() || t("models.displayNamePlaceholder")}
            onChange={name => onChange({ ...draft, name: name || undefined })} />
        </ConfigField>
      </div>
      <div className="setup-actions setup-params-bar">
        <ConfigButton variant="ghost" size="small" aria-expanded={showParams} aria-controls={uid + "-params"}
          onClick={() => setExpanded(!expanded)} disabled={invalid.length > 0}>
          <ConfigIcon icon="right" />{t("setup.params")}
        </ConfigButton>
        <ConfigButton variant="ghost" size="small" aria-expanded={fullOpen} aria-controls={uid + "-full"}
          onClick={() => setFullOpen(open => !open)}>
          <ConfigIcon icon="config" />{t("setup.fullSettings")}<ConfigIcon icon="right" />
        </ConfigButton>
      </div>
      <div id={uid + "-params"} hidden={!showParams}>
        <div className="model-field-pair">
          {(["contextWindow", "maxTokens"] as const).map(key => (
            <ConfigField key={key} label={t(key === "contextWindow" ? "models.contextWindow" : "models.maxOutputTokens")} htmlFor={uid + key}>
              <input id={uid + key} inputMode="numeric" autoComplete="off" value={draft[key] ?? ""}
                placeholder={key === "contextWindow" ? "128000" : "16384"}
                aria-invalid={invalid.includes(key)} aria-describedby={invalid.includes(key) ? uid + key + "-error" : undefined}
                onChange={e => onChange({ ...draft, [key]: e.target.value })} />
              {invalid.includes(key) && <small className="setup-error" id={uid + key + "-error"} role="alert">{t("setup.invalidTokens")}</small>}
            </ConfigField>
          ))}
        </div>
        <div className="setup-capabilities">
          <Check label={t("models.reasoning")} checked={draft.reasoning ?? false}
            onChange={checked => onChange({ ...draft, reasoning: checked || undefined })} />
          <Check label={t("models.imageInput")} checked={draft.input?.includes("image") ?? false}
            onChange={checked => onChange({ ...draft, input: checked ? ["text", "image"] : undefined })} />
        </div>
      </div>
      <div ref={fullFields} className="setup-full-settings" id={uid + "-full"} hidden={!fullOpen}>
        <ModelSettingsFields inline providerName={providerName} provider={provider} model={model} onChange={changeSettings} />
      </div>
    </div>
  );
}

function SetupList({ models, selected, setSelected, results, edit }: {
  models: ModelEntry[];
  selected: Set<string>;
  setSelected: (ids: Set<string>) => void;
  results: Map<string, ModelProbe>;
  edit: (model: ModelEntry) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const q = query.trim().toLowerCase();
  const filtered = models.filter(m => (!onlySelected || selected.has(m.id))
    && (!q || m.id.toLowerCase().includes(q) || m.name?.toLowerCase().includes(q)));
  const shown = filtered.slice(0, 300);
  const checked = shown.filter(m => selected.has(m.id)).length;

  function toggle(items: ModelEntry[], on: boolean) {
    const next = new Set(selected);
    for (const m of items) {
      if (on) next.add(m.id);
      else next.delete(m.id);
    }
    setSelected(next);
    if (!next.size) setOnlySelected(false);
  }

  return (
    <div className="setup-list">
      <div className="setup-search">
        <input type="checkbox" checked={checked > 0 && checked === shown.length} disabled={!shown.length}
          ref={node => { if (node) node.indeterminate = checked > 0 && checked < shown.length; }}
          aria-label={t("models.discoverySelectShown")} onChange={event => toggle(shown, event.target.checked)} />
        <label><SearchIcon size={15} />
          <input type="search" value={query} placeholder={t("setup.search")} aria-label={t("setup.search")} onChange={e => setQuery(e.target.value)} />
        </label>
        <ConfigButton size="small" variant="ghost" aria-pressed={onlySelected} onClick={() => setOnlySelected(!onlySelected)}>
          {onlySelected ? t("overview.showAll", { count: models.length }) : t("setup.only", { count: selected.size })}
        </ConfigButton>
      </div>
      {!shown.length && <p className="setup-empty">{t("models.discoveryNoMatches")}</p>}
      {shown.map(m => (
        <div key={m.id} className="setup-row">
          <label>
            <input type="checkbox" checked={selected.has(m.id)} aria-label={m.id} onChange={event => toggle([m], event.target.checked)} />
            <ModelSymbol id={m.id} />
            <span className="setup-name">
              {m.name || m.id}{m.name && m.name !== m.id && <small>{m.id}</small>}
              <ProbeLabel result={results.get(m.id)} />
            </span>
            <ModelSpecs model={m} />
          </label>
          <ConfigButton variant="ghost" size="small" aria-label={`${t("common.settings")} · ${m.id}`} onClick={() => edit(m)}>
            <ConfigIcon icon="config" />
          </ConfigButton>
        </div>
      ))}
      {filtered.length > shown.length && <p className="setup-empty">{t("models.discoveryShowing", { shown: shown.length, total: filtered.length })}</p>}
    </div>
  );
}

type SetupSave = { id: string; models: ModelEntry[] };

function SetupSaved({ saved, enabledModels, results, onDefault, pending, active }: {
  saved: SetupSave;
  enabledModels: EnabledModelsController;
  results: Map<string, ModelProbe>;
  onDefault: (id: string) => void;
  pending: boolean;
  active: string;
}) {
  const { t } = useI18n();
  const { loading, view, failure } = enabledModels;
  const busy = loading || enabledModels.pending !== null;
  const available = view?.providers.find(p => p.id === saved.id);
  const enabled = new Set(available?.models.filter(m => m.enabled).map(m => m.id));
  return (
    <>
      <h2 className="setup-saved"><CheckIcon size={21} />{t("setup.saved", { count: saved.models.length })}</h2>
      <p>{t("setup.starHint")}</p>
      <div className="setup-list">
        {saved.models.map(m => (
          <div key={m.id} className="setup-row">
            <ModelSymbol id={m.id} />
            <span className="setup-name">{m.name || m.id}<ProbeLabel result={results.get(m.id)} /></span>
            <ConfigButton variant="ghost" size="small" aria-label={`${t("models.setDefault")} · ${m.id}`} title={t("models.setDefault")}
              aria-pressed={active === m.id} disabled={busy || pending || !enabled.has(m.id)} onClick={() => onDefault(m.id)}>
              <DefaultStar active={active === m.id} />
            </ConfigButton>
          </div>
        ))}
      </div>
      <p role="status">{busy ? t("i18n.loading") : failure ? (failure.messageKey ? t(failure.messageKey) : failure.message)
        : saved.models.some(m => !enabled.has(m.id)) ? t(view?.scope === "project" ? "models.enabledProjectScope" : "models.enabledCustomEmpty")
        : active ? t("models.defaultSaved") : t("setup.available", { count: saved.models.length })}</p>
    </>
  );
}

export function CustomProviderSetup({ start, taken, blocked, enabledModels, onSave, onDefault, onClose }: SetupProps) {
  const { t } = useI18n();
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const existing = start.kind === "existing";
  const title = existing ? t("models.addModel") + " · " + start.id : t("i18n.addProvider");
  const [provider, setProvider] = useState<ProviderEntry>(start.provider ?? { api: API_OPTIONS[0] });
  const existingIds = useMemo(() => new Set(provider.models?.map(m => m.id)), [provider]);
  const [idOverride, setIdOverride] = useState<string>();
  const [details, setDetails] = useState(!existing && !!start.advanced);
  const [showConnection, setShowConnection] = useState(!start.fetch);
  const [fetched, setFetched] = useState<ModelEntry[] | null>(null);
  const [edited, setEdited] = useState(new Map<string, ModelEntry>());
  const [selected, setSelected] = useState(new Set<string>());
  // A row key is independent of its editable ID and its position after another row is removed.
  const nextManualKey = useRef(1);
  const [manual, setManual] = useState<ManualModelRow[]>(existing && !start.fetch ? [{ key: 0, draft: { id: "" } }] : []);
  const [activeManual, setActiveManual] = useState<number | null>(0);
  const [invalidSettings, setInvalidSettings] = useState<number | null>(null);
  const [editor, setEditor] = useState<{ initial: ModelEntry; model: ModelEntry } | null>(null);
  const [results, setResults] = useState(new Map<string, ModelProbe>());
  const [action, setAction] = useState<"fetch" | "test" | "write" | "default" | null>(null);
  const [saved, setSaved] = useState<SetupSave | null>(null);
  const [defaultId, setDefaultId] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [dirty, setDirty] = useState(!existing && !!(provider.baseUrl || provider.apiKey));
  const address = provider.baseUrl?.trim() ?? "";
  const id = existing ? start.id : idOverride?.trim() || suggestProviderId(address, taken);
  const entry = useMemo(() => existing ? provider : ({ ...provider, baseUrl: address, name: provider.name?.trim() || undefined }), [existing, provider, address]);
  const models = useMemo(() => mergeSetupModels(fetched ?? [], edited), [fetched, edited]);
  const { rows, chosen, invalid: invalidManual } = useMemo(
    () => setupSelection(models, selected, manual, existingIds), [models, selected, manual, existingIds],
  );
  const passed = chosen.filter(m => results.get(m.id)?.phase === "success");
  const failed = chosen.filter(m => results.get(m.id)?.phase === "error").length;
  const busy = action !== null;
  const locked = action === "write" || action === "default";

  const onEscape = useEffectEvent(() => {
    // ConfigConfirmDialog registers its own stacked-dialog Escape handler.
    if (!confirm) dismiss();
  });

  useLayoutEffect(() => {
    const node = dialog.current!;
    if (!node.open) node.showModal();
    const stopEscape = listenForStackedDialogEscape(document, onEscape);
    return () => {
      stopEscape();
      request.current?.abort();
      if (node.open) node.close();
    };
  }, []);

  function cancelRequest() {
    request.current?.abort();
    request.current = null;
    setAction(null);
    setResults(new Map());
  }

  function dismiss() {
    if (locked) return;
    if (busy) return cancelRequest();
    if (confirm) return setConfirm(false);
    if (editor && editor.initial === editor.model) {
      setEditor(null);
      setError("");
    } else if (!saved && (dirty || editor)) setConfirm(true);
    else onClose();
  }
  useBackToClose(true, dismiss);

  function changeConnection(next: ProviderEntry) {
    setDirty(true);
    setProvider(next);
    setError("");
    setResults(new Map());
    setFetched(null);
    // Keep choices already made, even when the new endpoint cannot list models.
    setEdited(previous => {
      const keep = new Map(previous);
      for (const m of models) if (selected.has(m.id)) keep.set(m.id, m);
      return keep;
    });
  }

  function validConnection() {
    if (existing) return true;
    if (!validProviderAddress(address)) {
      setShowConnection(true);
      setError(t("setup.invalidUrl"));
      return false;
    }
    if (taken.has(id) || !id || /[\s/]/.test(id) || id in Object.prototype || id === "prototype") {
      setShowConnection(true);
      setDetails(true);
      setError(t(taken.has(id) ? "models.providerIdTaken" : "setup.invalidId", { name: id }));
      return false;
    }
    return true;
  }

  // Only an explicit Fetch click requests discovery. Cancel the scheduled
  // call on unmount, including React's development-only remount.
  const loadOnOpen = useEffectEvent(() => { void discover(); });
  useEffect(() => {
    if (!start.fetch) return;
    const timer = window.setTimeout(loadOnOpen, 0);
    return () => window.clearTimeout(timer);
  }, [start]);

  async function discover() {
    if (busy || blocked || !validConnection()) return;
    const controller = new AbortController();
    request.current = controller;
    setAction("fetch");
    setError("");
    try {
      const data = await fetchProviderModels(id, entry, controller.signal);
      if (controller.signal.aborted) return;
      const additions = data.models.filter(m => !existingIds.has(m.id));
      setFetched(additions);
      const retained = new Set(mergeSetupModels(additions, edited).map(m => m.id));
      setSelected(new Set([...selected].filter(key => retained.has(key))));
      setResults(new Map());
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(errorMessage(err));
        if (!existing) setShowConnection(true);
      }
    } finally {
      if (!controller.signal.aborted) setAction(null);
    }
  }

  function addManual() {
    const key = nextManualKey.current++;
    setManual(current => [...current, { key, draft: { id: "" } }]);
    setActiveManual(key);
    setError("");
  }

  function removeManual(key: number) {
    const next = manual.filter(row => row.key !== key);
    if (activeManual === key || next.length === 1) {
      const index = manual.findIndex(row => row.key === key);
      setActiveManual(next[Math.min(index, next.length - 1)]?.key ?? null);
    }
    setManual(next);
    setError("");
    setResults(new Map());
  }

  function changeManual(key: number, next: ManualModelDraft) {
    setManual(current => current.map(row => row.key === key ? { key, draft: next } : row));
    setDirty(true);
    setError("");
    setResults(new Map());
  }

  function edit(model: ModelEntry) {
    setEditor({ initial: model, model });
    setError("");
  }

  function applyEditor() {
    if (!editor) return;
    const model = { ...editor.model, id: editor.model.id.trim() };
    if (!model.id) return;
    if (existingIds.has(model.id) || (editor.initial.id !== model.id && models.some(m => m.id === model.id))) {
      setError(t("setup.duplicate", { name: model.id }));
      return;
    }
    try {
      const draft = { providers: { [id]: { ...entry, models: [model] } } };
      checkImageMaxBytes(draft);
      checkSamplingParams(draft);
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    const updates = new Map(edited);
    const picked = new Set(selected);
    if (editor.initial.id !== model.id) {
      updates.delete(editor.initial.id);
      picked.delete(editor.initial.id);
    }
    updates.set(model.id, model);
    picked.add(model.id);
    setEdited(updates);
    setSelected(picked);
    setResults(new Map());
    setDirty(true);
    setError("");
    setEditor(null);
  }

  async function submit(kind: "test" | "save" | "passed") {
    const items = kind === "passed" ? passed : chosen;
    if (busy || invalidManual || !items.length || blocked || !validConnection()) return;
    setInvalidSettings(null);
    const controller = new AbortController();
    request.current = controller;
    setError("");
    try {
      const draft = { providers: { [id]: { ...entry, models: items } } };
      checkImageMaxBytes(draft);
      checkSamplingParams(draft);
      if (kind === "test") {
        setAction("test");
        setResults(new Map());
        const success = await probeSelection(id, entry, items, controller.signal, (modelId, result) => {
          setResults(previous => new Map(previous).set(modelId, result));
        });
        if (!success || controller.signal.aborted) return;
      }
      setAction("write");
      // A plain add returns directly to the new row. Explicit probes keep
      // their results available, including any partial successes.
      await onSave(id, { ...entry, models: [...(provider.models ?? []), ...items] }, kind === "save" ? items[0].id : undefined);
      if (kind !== "save") setSaved({ id, models: items });
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ImageMaxBytesError || err instanceof SamplingParamsError) {
        const row = rows.find(item => id + "/" + item.parsed.model.id === err.model);
        if (row) {
          setActiveManual(row.key);
          setInvalidSettings(row.key);
        }
      }
      setError(errorMessage(err));
    } finally {
      if (!controller.signal.aborted) setAction(null);
    }
  }

  async function makeDefault(modelId: string) {
    if (!saved || busy) return;
    setAction("default");
    setError("");
    try {
      await onDefault(saved.id, modelId);
      setDefaultId(modelId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAction(null);
    }
  }

  return (
    <dialog ref={dialog} className="provider-setup" aria-label={title}
      onCancel={event => { event.preventDefault(); dismiss(); }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}>
      <div className="setup-shell">
        <header className="setup-head">
          <span><ConfigIcon icon="chip" /></span>
          <h2>{title}</h2>
          <ConfigButton size="small" variant="ghost" disabled={locked} onClick={dismiss} aria-label={t("i18n.close")}>
            <CloseIcon size={18} />
          </ConfigButton>
        </header>
        <div key={saved ? "saved" : editor ? "model" : "setup"} className="setup-content">
          {saved ? (
            <SetupSaved saved={saved} enabledModels={enabledModels} results={results}
              onDefault={makeDefault} pending={busy} active={defaultId} />
          ) : editor ? (
            <ModelDetail providerName={id} providerLabel={provider.name || id || t("i18n.addProvider")}
              provider={entry} model={editor.model} onOpenProvider={dismiss}
              onChange={model => { setEditor({ ...editor, model }); setError(""); }} />
          ) : (
            <fieldset disabled={busy}>
              {existing && !start.fetch ? null : existing || !showConnection ? (
                <div className="setup-actions setup-endpoint">
                  <small>{address || id}</small>
                  {!existing && <ConfigButton variant="ghost" size="small" onClick={() => setShowConnection(true)}>
                    {t("setup.more")}
                  </ConfigButton>}
                  <ConfigButton size="small" onClick={discover} disabled={Boolean(blocked)}>
                    <RefreshIcon size={15} />{t(action === "fetch" ? "i18n.loading" : "setup.refresh")}
                  </ConfigButton>
                </div>
              ) : (
                <>
                  <div className="model-field-pair">
                    <ConfigField label="Base URL" htmlFor={uid + "-url"}>
                      <TextInput id={uid + "-url"} value={provider.baseUrl ?? ""} placeholder="https://api.example.com/v1"
                        inputMode="url" mono onChange={baseUrl => changeConnection({ ...provider, baseUrl })} />
                    </ConfigField>
                    <ConfigField label="API Key" htmlFor={uid + "-key"}>
                      <SecretTextInput id={uid + "-key"} value={provider.apiKey ?? ""} mono placeholder={t("models.apiKeyPlaceholder")}
                        onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) void discover(); }}
                        onChange={apiKey => changeConnection({ ...provider, apiKey: apiKey || undefined })} />
                    </ConfigField>
                  </div>
                  <div className="setup-actions">
                    <ConfigButton variant="ghost" size="small" aria-expanded={details} onClick={() => setDetails(!details)}>
                      <ConfigIcon icon="right" />{t("setup.more")}
                    </ConfigButton>
                    <small>{protocolLabels[API_OPTIONS.findIndex(api => api === provider.api)]}{id && ` · ${id}`}</small>
                    <ConfigButton variant={fetched ? "secondary" : "primary"} onClick={discover} disabled={Boolean(blocked)}>
                      {fetched ? <RefreshIcon size={15} /> : <ConfigIcon icon="plug" />}
                      {t(action === "fetch" ? "i18n.loading" : fetched ? "setup.refresh" : "setup.fetch")}
                    </ConfigButton>
                  </div>
                  <div className="setup-advanced" hidden={!details}>
                    <div className="model-field-pair">
                      <ConfigField label={t("i18n.providerId")} htmlFor={uid + "-id"}>
                        <TextInput id={uid + "-id"} value={idOverride ?? id} mono placeholder={id || "custom-provider"}
                          onChange={value => { setIdOverride(value); setDirty(true); setError(""); setResults(new Map()); }} />
                      </ConfigField>
                      <ConfigField label={t("models.providerDisplayName")} htmlFor={uid + "-name"}>
                        <TextInput id={uid + "-name"} value={provider.name ?? ""} placeholder={id}
                          onChange={name => { setProvider({ ...provider, name }); setDirty(true); }} />
                      </ConfigField>
                    </div>
                    <ConfigField label="API" htmlFor={uid + "-api"}>
                      <select id={uid + "-api"} value={provider.api}
                        onChange={e => changeConnection({ ...provider, api: e.target.value })}>
                        {API_OPTIONS.map((api, i) => <option key={api} value={api}>{protocolLabels[i]}</option>)}
                      </select>
                    </ConfigField>
                    <details className="provider-headers">
                      <summary>{t("models.headers")}</summary>
                      <HeaderListEditor headers={provider.headers} onChange={headers => changeConnection({ ...provider, headers })} />
                    </details>
                  </div>
                </>
              )}
              <div className="setup-actions setup-title">
                <h3>{t(rows.length ? "setup.manual" : "setup.select")}</h3>
                {rows.length > 1 ? <span>{rows.length}</span> : !rows.length && models.length > 0 && <span>{models.length}</span>}
                <div className="setup-manual-actions">
                  <ConfigButton variant={rows.length ? "secondary" : "ghost"} size="small" onClick={addManual}>
                    <PlusIcon size={15} />{t(rows.length ? "setup.another" : "setup.manual")}
                  </ConfigButton>
                  {rows.length === 1 && (!existing || start.fetch) && (
                    <ConfigButton size="small" variant="ghost" aria-label={t("i18n.cancel") + " · " + t("setup.manual")}
                      onClick={() => removeManual(rows[0].key)}><CloseIcon size={16} /></ConfigButton>
                  )}
                </div>
              </div>
              {rows.map(({ key, draft, parsed, duplicate, missing }, index) => {
                const { model, invalid } = parsed;
                const multiple = rows.length > 1;
                const open = !multiple || activeManual === key;
                const label = model.name || model.id || `${t("i18n.newModel")} ${index + 1}`;
                const idError = duplicate ? t("setup.duplicate", { name: model.id }) : missing ? t("setup.missingModelId") : "";
                const issue = idError || (invalid.length ? t("setup.invalidTokens") : "");
                const result = results.get(model.id);
                const panelId = uid + "-manual-" + key;
                return (
                  <div key={key} className={multiple ? "setup-draft" : undefined}>
                    {multiple && (
                      <div className="setup-draft-head">
                        <button type="button" className="setup-draft-toggle" aria-expanded={open} aria-controls={panelId}
                          onClick={() => setActiveManual(open ? null : key)}>
                          <ConfigIcon icon="right" />
                          <ModelSymbol id={model.id} />
                          <span className="setup-name">
                            {label}
                            {model.name && model.id && <small>{model.id}</small>}
                            {!open && issue && <small className="setup-error">{issue}</small>}
                            <ProbeLabel result={result} />
                          </span>
                          {!open && !issue && <ModelSpecs model={model} />}
                        </button>
                        <ConfigButton size="small" variant="ghost" aria-label={`${t("i18n.remove")} · ${label}`}
                          title={t("i18n.remove")} onClick={() => removeManual(key)}><CloseIcon size={16} /></ConfigButton>
                      </div>
                    )}
                    <div id={panelId} hidden={!open}>
                      <ManualModelFields providerName={id} provider={entry} draft={draft} parsed={parsed}
                        idError={idError} showInvalid={open && !!error && invalidSettings === key}
                        onChange={next => changeManual(key, next)} onSubmit={() => void submit("save")} />
                      {!multiple && <ProbeLabel result={result} />}
                    </div>
                  </div>
                );
              })}
              {rows.length > 0 && models.length > 0 && (
                <div className="setup-actions setup-title"><h3>{t("setup.select")}</h3><span>{models.length}</span></div>
              )}
              {models.length > 0 ? (
                <SetupList models={models} results={results} selected={selected}
                  setSelected={ids => { setSelected(ids); setDirty(true); }}
                  edit={edit} />
              ) : rows.length ? null : (
                <div className="setup-empty setup-list"><ConfigIcon icon="chip" />
                  <p>{t(action === "fetch" ? "i18n.loading" : fetched ? "setup.noNew" : "setup.empty")}</p>
                </div>
              )}
            </fieldset>
          )}
        </div>
        {(error || (!saved && !locked && blocked)) && (
          <p className="setup-error" role="alert">{error || blocked}</p>
        )}
        {!busy && !editor && !saved && failed > 0 && (
          <div className="setup-partial">
            <span role="alert">{t("setup.failures", { count: failed })}</span>
            {passed.length > 0 && (
              <ConfigButton size="small" onClick={() => submit("passed")} disabled={Boolean(blocked)}>
                {t("setup.keep", { count: passed.length })}
              </ConfigButton>
            )}
          </div>
        )}
        <footer className="setup-foot">
          {saved ? (
            <ConfigButton variant="primary" disabled={busy} onClick={onClose}>{t("models.done")}</ConfigButton>
          ) : editor ? (
            <>
              <ConfigButton variant="ghost" onClick={dismiss}>{t("i18n.cancel")}</ConfigButton>
              <ConfigButton variant="primary" onClick={applyEditor} disabled={!editor.model.id.trim()}>{t("setup.apply")}</ConfigButton>
            </>
          ) : (
            <>
              <div role="status">
                {action === "test" ? `${t("i18n.testingModel")} ${results.size}/${chosen.length}` : t("setup.selected", { count: chosen.length })}
                <small>{t("setup.probeCost")}</small>
              </div>
              {busy ? (
                <ConfigButton disabled={locked} onClick={cancelRequest}>{t(locked ? "i18n.saving" : "i18n.cancel")}</ConfigButton>
              ) : (
                <>
                  <ConfigButton variant="ghost" disabled={invalidManual || !chosen.length || Boolean(blocked)} onClick={() => submit("test")}>
                    <ConfigIcon icon="plug" />{t("setup.test")}
                  </ConfigButton>
                  <ConfigButton variant="primary" disabled={invalidManual || !chosen.length || Boolean(blocked)} onClick={() => submit("save")}>
                    {rows.length === 1 && !models.length ? t("models.addModel") : t("models.discoveryAddSelectedCount", { count: chosen.length })}
                  </ConfigButton>
                </>
              )}
            </>
          )}
        </footer>
      </div>
      {confirm && <ConfigConfirmDialog
        heading={t("settings.discardChanges")} body={t("setup.discard")}
        cancelLabel={t("settings.keepEditing")} confirmLabel={t("models.discardChanges")}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          if (editor) { setEditor(null); setError(""); }
          else onClose();
        }}
      />}
    </dialog>
  );
}
