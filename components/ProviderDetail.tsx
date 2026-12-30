import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { DiscoveredModel } from "@/lib/model-discovery";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import {
  ConfigButton,
  ConfigConfirmDialog,
  ConfigDetailActions,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigField,
} from "./SettingsUi";
import {
  EnabledModelsProviderSwitch,
  EnabledModelsProviderSwitchNote,
  type EnabledModelsController,
} from "./EnabledModelsSection";
import { setProviderDisplayName } from "./models-config-helpers";
import { HeaderListEditor, SecretTextInput, Select, TextInput, inputStyle } from "./model-config-fields";
import { ConfigIcon } from "./ConfigIcon";
import { API_OPTIONS, type ModelDiscoveryState, type ProviderEntry } from "./model-config-types";

export function ProviderDetail({ name, editingName, fallbackLabel, provider, onChange, onEditingNameChange, onRename, onDelete, onAddModel, onAddModels, enabledModels }: {
  name: string; editingName: string; fallbackLabel: string; provider: ProviderEntry;
  onChange: (p: ProviderEntry) => void; onEditingNameChange: (n: string) => void;
  onRename: (n: string) => void; onDelete: () => void;
  onAddModel: () => void;
  onAddModels: (models: DiscoveredModel[]) => void; enabledModels: EnabledModelsController;
}) {
  const { t } = useI18n();
  const fieldId = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [discoveryState, setDiscoveryState] = useState<ModelDiscoveryState>({ phase: "idle" });
  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([]);
  const discoveryRequestIdRef = useRef(0);
  const selectShownRef = useRef<HTMLInputElement>(null);
  const switchNoteId = useId();
  const set = <K extends keyof ProviderEntry>(k: K, v: ProviderEntry[K]) => onChange({ ...provider, [k]: v });

  useEffect(() => {
    discoveryRequestIdRef.current += 1;
    setDiscoveryState({ phase: "idle" });
    setDiscoveryQuery("");
    setSelectedModelIds([]);
  }, [name, provider.baseUrl, provider.api, provider.apiKey, provider.headers]);

  const handleDiscoverModels = useCallback(async () => {
    if (discoveryState.phase === "loading") return;
    const requestId = ++discoveryRequestIdRef.current;
    setDiscoveryState({ phase: "loading" });
    setSelectedModelIds([]);
    try {
      const res = await fetch("/api/models-config/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerName: name, provider: { ...provider, models: undefined } }),
      });
      const data = await readJsonOrThrow<{ models?: DiscoveredModel[]; endpoint?: string }>(res);
      if (requestId !== discoveryRequestIdRef.current) return;
      if (!data.models) {
        setDiscoveryState({ phase: "error", message: `HTTP ${res.status}` });
        return;
      }
      setDiscoveryState({ phase: "success", models: data.models, endpoint: data.endpoint ?? provider.baseUrl ?? "" });
    } catch (error) {
      if (requestId !== discoveryRequestIdRef.current) return;
      setDiscoveryState({ phase: "error", message: errorMessage(error) });
    }
  }, [discoveryState.phase, name, provider]);

  const existingModelIds = new Set((provider.models ?? []).map((model) => model.id));
  const discoveredModels = discoveryState.phase === "success" ? discoveryState.models : [];
  const normalizedDiscoveryQuery = discoveryQuery.trim().toLocaleLowerCase();
  const filteredDiscoveredModels = discoveredModels.filter((model) => !normalizedDiscoveryQuery
    || model.id.toLocaleLowerCase().includes(normalizedDiscoveryQuery)
    || model.name?.toLocaleLowerCase().includes(normalizedDiscoveryQuery));
  const shownDiscoveredModels = filteredDiscoveredModels.slice(0, 300);
  const selectableShownIds = shownDiscoveredModels
    .filter((model) => !existingModelIds.has(model.id))
    .map((model) => model.id);
  const selectedCount = selectedModelIds.filter((id) => !existingModelIds.has(id)).length;
  const allShownSelected = selectableShownIds.length > 0
    && selectableShownIds.every((id) => selectedModelIds.includes(id));
  const someShownSelected = !allShownSelected
    && selectableShownIds.some((id) => selectedModelIds.includes(id));

  useEffect(() => {
    if (selectShownRef.current) selectShownRef.current.indeterminate = someShownSelected;
  }, [someShownSelected]);

  const toggleDiscoveredModel = (id: string) => {
    setSelectedModelIds((current) => current.includes(id)
      ? current.filter((entry) => entry !== id)
      : [...current, id]);
  };

  const toggleShownModels = () => {
    const shownIds = new Set(selectableShownIds);
    setSelectedModelIds((current) => allShownSelected
      ? current.filter((id) => !shownIds.has(id))
      : Array.from(new Set([...current, ...selectableShownIds])));
  };

  const addSelectedModels = () => {
    if (discoveryState.phase !== "success") return;
    const selected = new Set(selectedModelIds);
    const additions = discoveryState.models.filter((model) => selected.has(model.id) && !existingModelIds.has(model.id));
    if (additions.length === 0) return;
    onAddModels(additions);
    setSelectedModelIds([]);
  };

  const displayName = provider.name?.trim() || fallbackLabel;
  const headerCount = Object.keys(provider.headers ?? {}).length;
  const modelCount = provider.models?.length ?? 0;
  const canRename = editingName.trim() && editingName.trim() !== name;
  const importing = discoveryState.phase === "success";

  return (
    <div className="provider-editor">
      <ConfigDetailHeader>
        <ConfigDetailHeaderInfo>
          <ConfigIcon icon="chip" />
          <h3>{displayName}</h3>
        </ConfigDetailHeaderInfo>
        <ConfigButton variant="danger" size="small" onClick={() => setConfirmDelete(true)}>{t("i18n.delete")}</ConfigButton>
      </ConfigDetailHeader>

      <div className="model-field-pair">
        <ConfigField label={t("i18n.providerId")} htmlFor={fieldId}>
          <div className="provider-id-control">
            <TextInput id={fieldId} value={editingName} onChange={onEditingNameChange} placeholder="provider-id" mono
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Enter" && canRename) onRename(editingName.trim());
                if (event.key === "Escape" && editingName !== name) {
                  event.preventDefault();
                  onEditingNameChange(name);
                }
              }} />
            {canRename && (
              <ConfigButton size="small" onClick={() => onRename(editingName.trim())}>{t("i18n.rename")}</ConfigButton>
            )}
          </div>
        </ConfigField>
        <ConfigField label={t("models.providerDisplayName")} htmlFor={fieldId + "-name"}>
          <TextInput id={fieldId + "-name"} value={provider.name ?? ""} onChange={(v) => onChange(setProviderDisplayName(provider, v))}
            placeholder={fallbackLabel} />
        </ConfigField>
      </div>

      <section className="provider-section">
        <h4>{t("models.connectionSettings")}</h4>
        <div className="model-field-pair provider-endpoint">
          <ConfigField label="Base URL" htmlFor={fieldId + "-url"}>
            <TextInput id={fieldId + "-url"} value={provider.baseUrl ?? ""} onChange={(v) => set("baseUrl", v || undefined)}
              placeholder="https://api.example.com/v1" inputMode="url" mono />
          </ConfigField>
          <ConfigField label="API" htmlFor={fieldId + "-api"}>
            <Select id={fieldId + "-api"} value={provider.api ?? ""} onChange={(v) => set("api", v || undefined)} options={API_OPTIONS} />
          </ConfigField>
        </div>
        <ConfigField label="API Key" htmlFor={fieldId + "-key"}>
          <SecretTextInput id={fieldId + "-key"} value={provider.apiKey ?? ""} onChange={(v) => set("apiKey", v || undefined)}
            placeholder={t("models.apiKeyPlaceholder")} mono />
        </ConfigField>
        <details className="provider-headers">
          <summary>{headerCount ? t("models.headersSummary", { count: headerCount }) : t("models.headers")}</summary>
          <HeaderListEditor headers={provider.headers} onChange={(headers) => set("headers", headers)} />
        </details>
      </section>

      <section className="provider-section">
        <ConfigDetailHeader>
          <h4>{modelCount === 1 ? t("models.modelCountOne") : t("models.modelCount", { count: modelCount })}</h4>
          <ConfigDetailActions>
            <ConfigButton onClick={onAddModel}>{t("models.addModel")}</ConfigButton>
            <ConfigButton
              aria-expanded={importing}
              onClick={() => {
                if (importing) {
                  setDiscoveryState({ phase: "idle" });
                  setDiscoveryQuery("");
                } else void handleDiscoverModels();
              }}
              disabled={discoveryState.phase === "loading"}
            >
              {importing ? t("i18n.cancel") : discoveryState.phase === "loading" ? t("models.discoveryFetching") : t("models.discoveryFetch")}
            </ConfigButton>
          </ConfigDetailActions>
        </ConfigDetailHeader>
        {discoveryState.phase === "error" && <div className="config-add-source-error" role="alert">{discoveryState.message}</div>}
        {importing && (
          <div className="provider-discovery">
            <input
              type="search"
              value={discoveryQuery}
              onChange={(event) => setDiscoveryQuery(event.target.value)}
              placeholder={t("models.discoveryFilterPlaceholder", { count: discoveryState.models.length })}
              aria-label={t("models.discoveryFilter")}
              style={inputStyle}
            />
            <div className="provider-discovery-list">
              <label>
                <input ref={selectShownRef} type="checkbox" checked={allShownSelected}
                  disabled={selectableShownIds.length === 0} onChange={toggleShownModels} />
                {t("models.discoverySelectShown")}
              </label>
              {shownDiscoveredModels.length === 0 ? (
                <div className="config-sidebar-message">{t("models.discoveryNoMatches")}</div>
              ) : shownDiscoveredModels.map((model) => {
                const alreadyAdded = existingModelIds.has(model.id);
                return (
                  <label key={model.id}>
                    <input type="checkbox" checked={selectedModelIds.includes(model.id) || alreadyAdded}
                      disabled={alreadyAdded} onChange={() => toggleDiscoveredModel(model.id)} />
                    <span>
                      {model.name ?? model.id}
                      {model.name && <code>{model.id}</code>}
                    </span>
                    {alreadyAdded && <small>{t("models.discoveryAdded")}</small>}
                  </label>
                );
              })}
            </div>
            <div className="provider-discovery-actions">
              <span title={discoveryState.endpoint}>
                {filteredDiscoveredModels.length > shownDiscoveredModels.length
                  ? t("models.discoveryShowing", { shown: shownDiscoveredModels.length, total: filteredDiscoveredModels.length })
                  : t("models.discoveryFetched", { count: discoveryState.models.length })}
              </span>
              <ConfigButton variant="primary" onClick={addSelectedModels} disabled={selectedCount === 0}>
                {selectedCount ? t("models.discoveryAddSelectedCount", { count: selectedCount }) : t("models.discoveryAddSelected")}
              </ConfigButton>
            </div>
          </div>
        )}

        <div className="provider-switch-row">
          <div>
            {t("models.enableAll")}
            <EnabledModelsProviderSwitchNote providerId={name} controller={enabledModels} id={switchNoteId} />
          </div>
          <EnabledModelsProviderSwitch providerId={name} controller={enabledModels} noteId={switchNoteId} />
        </div>
      </section>
      {confirmDelete && (
        <ConfigConfirmDialog
          heading={t("models.deleteProviderTitle", { provider: displayName })}
          body={t("models.deleteProviderBody")}
          cancelLabel={t("i18n.cancel")}
          confirmLabel={t("i18n.delete")}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={onDelete}
        />
      )}
    </div>
  );
}
