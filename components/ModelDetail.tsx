import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { ModelCatalogPreset, ModelCatalogRecommendation } from "@/lib/model-catalog";
import { DEFAULT_IMAGE_MAX_BYTES, formatImageBytes, imageMaxBytes, parseImageMaxBytes, withImageMaxBytes } from "@/lib/model-image-limits";
import { samplingParamsApply } from "@/lib/model-sampling-params";
import { isRecord } from "@/lib/is-record";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { probeModel } from "./model-setup";
import { errorMessage } from "@/lib/errors";
import {
  ConfigButton,
  ConfigDetailActions,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigField,
} from "./SettingsUi";
import {
  hasModelCostDraftValue,
  modelCostToDraft,
  parseCompleteModelCost,
  setCompatBool,
  setCompatFlag,
  type ModelCostDraft,
  type ModelCostKey,
} from "./models-config-helpers";
import { Check, HeaderListEditor, NumInput, Select, SectionTitle, TextInput } from "./model-config-fields";
import { ThinkingLevelMapEditor } from "./ThinkingLevelMapEditor";
import { SamplingParamsEditor } from "./SamplingParamsEditor";
import { API_OPTIONS, type ModelCatalogState, type ModelEntry, type ModelTestState, type ProviderEntry } from "./model-config-types";

const DEEPSEEK_COMPAT = {
  thinkingFormat: "deepseek",
  requiresReasoningContentOnAssistantMessages: true,
} as const;

function hasDeepseekCompat(model: ModelEntry): boolean {
  return model.compat?.thinkingFormat === "deepseek";
}

function setDeepseekCompat(model: ModelEntry, enabled: boolean): ModelEntry {
  if (enabled) {
    return { ...model, compat: { ...(model.compat ?? {}), ...DEEPSEEK_COMPAT } };
  }
  if (!model.compat) return model;
  const rest = { ...model.compat };
  delete rest.thinkingFormat;
  delete rest.requiresReasoningContentOnAssistantMessages;
  return { ...model, compat: Object.keys(rest).length ? rest : undefined };
}

// Compat can be configured at the provider or model level; provider-composer
// merges them (model wins) at runtime. The UI reads the effective value so
// hand-edited models.json settings are reflected correctly, while toggles
// write to the model entry so a per-model override is explicit.
function effectiveCompat(provider: ProviderEntry, model: ModelEntry): Record<string, unknown> {
  return { ...(provider.compat ?? {}), ...(model.compat ?? {}) };
}

function fillEmptyModelFields(
  model: ModelEntry,
  preset: ModelCatalogPreset,
): { model: ModelEntry; appliedCount: number } {
  const next = { ...model };
  let appliedCount = 0;
  if (!model.name?.trim() && preset.name) {
    next.name = preset.name;
    appliedCount += 1;
  }
  if (model.reasoning === undefined && preset.reasoning === true) {
    next.reasoning = true;
    appliedCount += 1;
  }
  if (!model.input?.length && preset.input?.length) {
    next.input = [...preset.input];
    appliedCount += 1;
  }
  if (model.contextWindow === undefined && preset.contextWindow !== undefined) {
    next.contextWindow = preset.contextWindow;
    appliedCount += 1;
  }
  if (model.maxTokens === undefined && preset.maxTokens !== undefined) {
    next.maxTokens = preset.maxTokens;
    appliedCount += 1;
  }

  if (preset.cost) {
    const cost = { ...(model.cost ?? {}) };
    let filledCostCount = 0;
    for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) {
      if (cost[key] === undefined && preset.cost[key] !== undefined) {
        cost[key] = preset.cost[key];
        filledCostCount += 1;
      }
    }
    const completeCost = parseCompleteModelCost(modelCostToDraft(cost));
    if (filledCostCount > 0 && completeCost) {
      next.cost = { ...cost, ...completeCost };
      appliedCount += filledCostCount;
    }
  }
  return { model: next, appliedCount };
}

interface ModelFieldsProps {
  providerName: string;
  provider: ProviderEntry;
  model: ModelEntry;
  onChange: (model: ModelEntry) => void;
}

export function ModelDetail({
  providerName,
  providerLabel,
  onOpenProvider,
  provider,
  model,
  onChange,
  onDelete,
  saving = false,
}: ModelFieldsProps & {
  providerLabel: string;
  onOpenProvider: () => void;
  onDelete?: () => void;
  saving?: boolean;
}) {
  const [testState, setTestState] = useState<ModelTestState>({ phase: "idle" });
  const fieldId = useId();
  const { t } = useI18n();
  const testRequestIdRef = useRef(0);
  const set = <K extends keyof ModelEntry>(k: K, v: ModelEntry[K]) => onChange({ ...model, [k]: v });
  const testSummary = (() => {
    if (testState.phase === "idle") return null;
     if (testState.phase === "testing") return t("i18n.testingModel");
    const meta = [
      testState.latencyMs !== undefined ? `${testState.latencyMs}ms` : null,
      testState.status !== undefined ? `HTTP ${testState.status}` : null,
    ].filter(Boolean);
    if (testState.phase === "success") {
       return [t("i18n.connected"), ...meta, testState.responseText || null].filter(Boolean).join(" · ");
    }
     return [t("i18n.failed"), ...meta, testState.message].filter(Boolean).join(" · ");
  })();

  useEffect(() => {
    testRequestIdRef.current += 1;
    setTestState({ phase: "idle" });
    // An in-flight result belongs to the old draft, including after unmount.
    return () => { testRequestIdRef.current += 1; };
  }, [providerName, provider, model]);

  const handleTest = useCallback(async () => {
    if (!model.id.trim() || testState.phase === "testing") return;
    const requestId = ++testRequestIdRef.current;
    setTestState({ phase: "testing" });
    const result = await probeModel(providerName, provider, model);
    if (requestId === testRequestIdRef.current) setTestState(result);
  }, [model, provider, providerName, testState.phase]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <ConfigDetailHeader>
        <ConfigDetailHeaderInfo>
          <div className="model-detail-identity">
            <button type="button" className="model-provider-link" onClick={onOpenProvider}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="m12.5 4-6 6 6 6" />
              </svg>
              {providerLabel}
            </button>
            <h3>{model.name?.trim() || model.id || t("i18n.newModel")}</h3>
          </div>
        </ConfigDetailHeaderInfo>
        <ConfigDetailActions>
          <ConfigButton
            size="small"
            variant={testState.phase === "success" ? "primary" : "secondary"}
            onClick={testState.phase === "success" ? () => setTestState({ phase: "idle" }) : handleTest}
            disabled={!model.id.trim() || testState.phase === "testing"}
            title={t("i18n.testConnection")}
            className={testState.phase === "success" ? "is-success" : undefined}
          >
            {testState.phase === "success" && (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
             {testState.phase === "testing" ? t("i18n.checking") : testState.phase === "success" ? t("models.testPassed") : t("i18n.test")}
          </ConfigButton>
          {onDelete && <ConfigButton variant="danger" size="small" disabled={saving} onClick={onDelete}>{t("i18n.remove")}</ConfigButton>}
        </ConfigDetailActions>
      </ConfigDetailHeader>
      {testSummary && (
        <div
          role={testState.phase === "error" ? "alert" : "status"}
          style={{
            padding: "8px 11px",
            border: `1px solid ${testState.phase === "error" ? "color-mix(in srgb, var(--ansi-red) 40%, var(--border))" : testState.phase === "success" ? "color-mix(in srgb, var(--ansi-green) 40%, var(--border))" : "var(--border)"}`,
            borderRadius: 6,
            background: testState.phase === "error"
              ? "color-mix(in srgb, var(--ansi-red) 10%, var(--bg-panel))"
              : testState.phase === "success"
                ? "color-mix(in srgb, var(--ansi-green) 10%, var(--bg-panel))"
                : "var(--bg-panel)",
            color: testState.phase === "error" ? "var(--ansi-red)" : testState.phase === "success" ? "var(--ansi-green)" : "var(--text-muted)",
            fontSize: 12,
            lineHeight: 1.45,
            overflowWrap: "anywhere",
          }}
        >
          {testSummary}
        </div>
      )}

      <div className="model-field-pair">
        <ConfigField label="ID *" htmlFor={fieldId}><TextInput id={fieldId} value={model.id} onChange={(v) => set("id", v)} placeholder="model-id" mono /></ConfigField>
        <ConfigField label={t("models.providerDisplayName")} htmlFor={fieldId + "-name"}><TextInput id={fieldId + "-name"} value={model.name ?? ""} onChange={(v) => set("name", v || undefined)} placeholder={t("models.displayNamePlaceholder")} /></ConfigField>
      </div>

      <ModelSettingsFields providerName={providerName} provider={provider} model={model} onChange={onChange} />
    </div>
  );
}

/** Manual setup already presents the identity, limits and capabilities above these fields. */
export function ModelSettingsFields({ providerName, provider, model, onChange, inline = false }: ModelFieldsProps & {
  inline?: boolean;
}) {
  const { t } = useI18n();
  const advancedId = useId();
  const [catalogState, setCatalogState] = useState<ModelCatalogState>({ phase: "idle" });
  const [costEditing, setCostEditing] = useState(false);
  const [costDraft, setCostDraft] = useState<ModelCostDraft>(() => modelCostToDraft(model.cost));
  const costDraftRef = useRef(costDraft);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const effectiveBaseUrl = model.baseUrl ?? provider.baseUrl;
  const catalogRequestIdRef = useRef(0);
  const catalogUndoRef = useRef<ModelEntry | null>(null);
  const costTemplateRef = useRef(model.cost);
  const set = <K extends keyof ModelEntry>(k: K, v: ModelEntry[K]) => onChange({ ...model, [k]: v });
  const setCost = (key: ModelCostKey, value: string) => {
    const nextDraft = { ...costDraftRef.current, [key]: value };
    const completeCost = parseCompleteModelCost(nextDraft);
    const nextModel = { ...model };
    costDraftRef.current = nextDraft;
    setCostDraft(nextDraft);
    if (completeCost) {
      nextModel.cost = { ...(costTemplateRef.current ?? {}), ...completeCost };
      costTemplateRef.current = nextModel.cost;
    } else {
      delete nextModel.cost;
    }
    onChange(nextModel);
  };
  const toggleCostEditing = () => {
    if (costEditing) {
      setCostEditing(false);
      return;
    }
    costTemplateRef.current = model.cost;
    const nextDraft = modelCostToDraft(model.cost);
    costDraftRef.current = nextDraft;
    setCostDraft(nextDraft);
    setCostEditing(true);
  };

  useEffect(() => {
    catalogRequestIdRef.current += 1;
    setCatalogState({ phase: "idle" });
    catalogUndoRef.current = null;
  }, [providerName, effectiveBaseUrl, model.id]);

  const handleCatalogFill = useCallback(async () => {
    const query = model.id.trim();
    if (!query || catalogState.phase === "loading") return;
    const requestId = ++catalogRequestIdRef.current;
    setCatalogState({ phase: "loading" });
    try {
      const params = new URLSearchParams({ q: query, provider: providerName, limit: "50" });
      if (effectiveBaseUrl?.trim()) params.set("baseUrl", effectiveBaseUrl.trim());
      const res = await fetch(`/api/models-config/catalog?${params}`);
      const data = await readJsonOrThrow<{ recommendation?: ModelCatalogRecommendation }>(res);
      if (requestId !== catalogRequestIdRef.current) return;
      if (!data.recommendation) {
        setCatalogState({ phase: "error", message: `HTTP ${res.status}` });
        return;
      }
      const filled = fillEmptyModelFields(model, data.recommendation.preset);
      if (filled.appliedCount > 0) {
        catalogUndoRef.current = model;
        onChange(filled.model);
      }
      setCostEditing(false);
      setCatalogState({
        phase: "success",
        recommendation: data.recommendation,
        appliedCount: filled.appliedCount,
      });
    } catch (error) {
      if (requestId !== catalogRequestIdRef.current) return;
      setCatalogState({ phase: "error", message: errorMessage(error) });
    }
  }, [catalogState.phase, model, onChange, effectiveBaseUrl, providerName]);

  const undoCatalogFill = () => {
    const previous = catalogUndoRef.current;
    if (!previous) return;
    catalogUndoRef.current = null;
    onChange(previous);
    setCatalogState({ phase: "idle" });
  };

  const catalogResultSummary = (() => {
    if (catalogState.phase !== "success") return null;
    const { recommendation, appliedCount } = catalogState;
    const applied = appliedCount > 0
      ? t("models.catalogFilled", { count: appliedCount })
      : t("models.catalogNoEmptyFields");
    if (recommendation.price.status === "unreliable") {
      const price = recommendation.price.reason === "no-exact-match"
        ? t("models.catalogNoExactMatch")
        : t("models.catalogPriceUnreliable");
      return `${applied} · ${price}`;
    }
    const price = recommendation.price.method === "provider"
      ? t("models.catalogPriceProvider", { provider: recommendation.price.providerName ?? recommendation.price.providerId ?? providerName })
      : recommendation.price.method === "base-url"
        ? t("models.catalogPriceBaseUrl", { provider: recommendation.price.providerName ?? recommendation.price.providerId ?? providerName })
        : t("models.catalogPriceConsensus", {
            support: recommendation.price.support,
            total: recommendation.price.total,
          });
    return `${applied} · ${price}`;
  })();
  const catalogStatusText = catalogState.phase === "error"
    ? catalogState.message
    : catalogResultSummary;
  const catalogStatusColor = catalogState.phase === "error"
    ? "var(--danger)"
    : catalogState.phase === "success" && catalogState.recommendation.price.status === "unreliable"
      ? "var(--warning)"
      : "var(--text-dim)";
  const costFields = [
    { key: "input", label: t("models.costInput") },
    { key: "output", label: t("models.costOutput") },
    { key: "cacheRead", label: t("models.costCacheRead") },
    { key: "cacheWrite", label: t("models.costCacheWrite") },
  ] as const;
  const formatCost = (key: ModelCostKey): string => {
    const value = model.cost?.[key];
    return value === undefined ? t("models.notProvided") : `$${String(value)}`;
  };
  const remainingCompatKeys = new Set(Object.keys(model.compat ?? {}));
  let compatibilityOverrideCount = 0;
  if (hasDeepseekCompat(model)) {
    compatibilityOverrideCount += 1;
    remainingCompatKeys.delete("thinkingFormat");
    remainingCompatKeys.delete("requiresReasoningContentOnAssistantMessages");
  }
  if (Object.prototype.hasOwnProperty.call(model.compat ?? {}, "supportsDeveloperRole")) {
    compatibilityOverrideCount += 1;
    remainingCompatKeys.delete("supportsDeveloperRole");
  }
  compatibilityOverrideCount += remainingCompatKeys.size;
  const imageLimit = imageMaxBytes(model);
  const parsedImageLimit = parseImageMaxBytes(imageLimit);
  const advancedSummaryParts = [
    model.baseUrl ? t("models.baseUrlOverride") : null,
    model.api ? `API: ${model.api}` : null,
    Object.keys(model.headers ?? {}).length
      ? t("models.headersSummary", { count: Object.keys(model.headers ?? {}).length })
      : null,
    compatibilityOverrideCount
      ? t("models.compatSummary", { count: compatibilityOverrideCount })
      : null,
    Object.keys(model.thinkingLevelMap ?? {}).length
      ? t("models.thinkingSummary", { count: Object.keys(model.thinkingLevelMap ?? {}).length })
      : null,
    parsedImageLimit !== undefined
      ? t("models.imageMaxBytesSummary", { size: formatImageBytes(parsedImageLimit) })
      : null,
    isRecord(model.samplingParams) && Object.keys(model.samplingParams).length
      ? t("models.samplingSummary", { count: Object.keys(model.samplingParams).length })
      : null,
    isRecord(model.samplingParamsByThinkingLevel) && Object.keys(model.samplingParamsByThinkingLevel).length
      ? t("models.samplingByLevelSummary", { count: Object.keys(model.samplingParamsByThinkingLevel).length })
      : null,
  ].filter((part): part is string => Boolean(part));
  // pi sends sampling params only on OpenAI-compatible APIs; a value already set stays editable.
  // The per-level overrides show only once models.json sets them, so the section keeps one field.
  const showSampling = samplingParamsApply(model.api ?? provider.api) || model.samplingParams !== undefined;
  const showSamplingByLevel = model.samplingParamsByThinkingLevel !== undefined;
  const advancedSummary = advancedSummaryParts.length
    ? advancedSummaryParts.join(" · ")
    : t("models.providerDefaults");

  return (
    <>
      <div style={{ padding: "2px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={() => void handleCatalogFill()}
            disabled={!model.id.trim() || catalogState.phase === "loading"}
            style={{
              height: 28, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 5,
              background: "var(--bg-panel)",
              color: !model.id.trim() || catalogState.phase === "loading" ? "var(--text-dim)" : "var(--text-muted)",
              cursor: !model.id.trim() || catalogState.phase === "loading" ? "not-allowed" : "pointer",
              fontSize: 11,
            }}
          >
            {catalogState.phase === "loading" ? t("models.catalogFilling") : t("models.catalogFill")}
          </button>
          <a
            href="https://github.com/anomalyco/models.dev"
            target="_blank"
            rel="noreferrer"
            style={{ marginLeft: "auto", color: "var(--text-dim)", fontSize: 10, textDecoration: "none" }}
          >
            {t("models.catalogSource")}
          </a>
        </div>

        {catalogStatusText && (
          <div
            aria-live="polite"
            style={{
              marginTop: 8, display: "flex", alignItems: "center",
              justifyContent: "space-between", gap: 8, color: catalogStatusColor, fontSize: 10,
            }}
          >
            <span
              title={catalogStatusText}
              style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {catalogStatusText}
            </span>
            {catalogUndoRef.current && (
              <button
                onClick={undoCatalogFill}
                style={{ flexShrink: 0, padding: "0 2px", border: "none", background: "none", color: "var(--accent)", cursor: "pointer", fontSize: 10 }}
              >
                {t("models.catalogUndo")}
              </button>
            )}
          </div>
        )}
      </div>

      {!inline && (
        <div>
          <SectionTitle>{t("models.capabilities")}</SectionTitle>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", marginTop: 8 }}>
            <Check label={t("models.reasoning")} checked={model.reasoning ?? false} onChange={(v) => set("reasoning", v || undefined)} />
            <Check label={t("models.imageInput")} checked={model.input?.includes("image") ?? false}
              onChange={(v) => set("input", v ? ["text", "image"] : undefined)} />
          </div>
        </div>
      )}

      <section>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <SectionTitle>{t(inline ? "models.costPerMillion" : "models.modelSpecs")}</SectionTitle>
          <button
            type="button"
            onClick={toggleCostEditing}
            aria-expanded={costEditing}
            style={{ padding: "2px 4px", border: "none", background: "transparent", color: "var(--accent)", cursor: "pointer", fontSize: 10 }}
          >
            {costEditing ? t("models.finishEditingCosts") : t("models.editCosts")}
          </button>
        </div>

        {!inline && (
          <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            <ConfigField label={t("models.contextWindow")}>
              <NumInput value={model.contextWindow !== undefined ? String(model.contextWindow) : ""}
                onChange={(v) => set("contextWindow", v ? parseInt(v) : undefined)} placeholder="128000" />
            </ConfigField>
            <ConfigField label={t("models.maxOutputTokens")}>
              <NumInput value={model.maxTokens !== undefined ? String(model.maxTokens) : ""}
                onChange={(v) => set("maxTokens", v ? parseInt(v) : undefined)} placeholder="16384" />
            </ConfigField>
          </div>
        )}

        <div style={{ marginTop: inline ? 8 : 16 }}>
          {!inline && (
            <div style={{ fontSize: 10, color: "var(--text-dim)", fontWeight: 600, textTransform: "uppercase" }}>
              {t("models.costPerMillion")}
            </div>
          )}
          {costEditing ? (
            <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
              {costFields.map(({ key, label }) => (
                <ConfigField key={key} label={label}>
                  <NumInput value={costDraft[key]} onChange={(v) => setCost(key, v)} placeholder="0" />
                </ConfigField>
              ))}
              {hasModelCostDraftValue(costDraft) && !parseCompleteModelCost(costDraft) && (
                <div aria-live="polite" style={{ gridColumn: "1 / -1", color: "var(--warning)", fontSize: 10 }}>
                  {t("models.costAllRequired")}
                </div>
              )}
            </div>
          ) : (
            <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: "8px 16px" }}>
              {costFields.map(({ key, label }) => {
                const missing = model.cost?.[key] === undefined;
                return (
                  <div key={key} style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: "var(--text-dim)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
                    <div style={{ marginTop: 3, color: missing ? "var(--text-dim)" : "var(--text)", fontSize: 12, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
                      {formatCost(key)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section style={{ borderTop: "1px solid var(--border)", paddingTop: 4 }}>
        {!inline && (
          <button
            type="button"
            onClick={() => setAdvancedOpen((open) => !open)}
            aria-expanded={advancedOpen}
            aria-controls={advancedId}
            style={{
              width: "100%", minHeight: 48, padding: "8px 0", border: "none", background: "transparent",
              display: "grid", gridTemplateColumns: "minmax(0, 1fr) 18px", alignItems: "center", gap: 10,
              color: "var(--text)", cursor: "pointer", textAlign: "left",
            }}
          >
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 11, fontWeight: 600 }}>{t("models.advancedSettings")}</span>
              <span style={{ display: "block", marginTop: 3, color: "var(--text-dim)", fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {advancedSummary}
              </span>
            </span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ color: "var(--text-dim)", transform: advancedOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        )}

        {(inline || advancedOpen) && (
          <div id={advancedId} style={{ display: "flex", flexDirection: "column", gap: 14, padding: "4px 0 16px" }}>
            <div className={inline ? "model-field-pair" : undefined} style={inline ? undefined : { display: "contents" }}>
              <ConfigField label={t("models.baseUrlOverride")} htmlFor={advancedId + "-url"}>
                <TextInput id={advancedId + "-url"} value={model.baseUrl ?? ""} onChange={(v) => set("baseUrl", v.trim() || undefined)}
                  placeholder={provider.baseUrl ?? t("models.providerDefaults")} inputMode="url" mono />
              </ConfigField>

              <ConfigField label={t("models.apiOverride")} htmlFor={advancedId + "-api"}>
                <Select id={advancedId + "-api"} value={model.api ?? ""} onChange={(v) => set("api", v || undefined)} options={API_OPTIONS} />
              </ConfigField>
            </div>

            <ConfigField label={t("models.headers")}>
              <HeaderListEditor
                headers={model.headers}
                onChange={(headers) => set("headers", headers)}
              />
              <span style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                {t("models.headersHelp")}
              </span>
            </ConfigField>

            {(model.input?.includes("image") || imageLimit !== undefined) && (
              <ConfigField label={t("models.imageMaxBytes")}>
                <NumInput
                  value={imageLimit === undefined ? "" : String(imageLimit)}
                  onChange={(v) => onChange(withImageMaxBytes(model, v.trim() || undefined))}
                  placeholder={String(DEFAULT_IMAGE_MAX_BYTES)}
                  invalid={parsedImageLimit === undefined && imageLimit !== undefined}
                />
                <span style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                  {parsedImageLimit !== undefined && `${formatImageBytes(parsedImageLimit)} · `}
                  {t("models.imageMaxBytesHelp", { size: formatImageBytes(DEFAULT_IMAGE_MAX_BYTES) })}
                </span>
                <code style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>
                  inputLimits.images.resize.maxBytes
                </code>
              </ConfigField>
            )}

            {model.reasoning && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <SectionTitle>{t("models.compatibility")}</SectionTitle>
                <Check
                  label={t("models.deepSeekThinkingCompat")}
                  checked={hasDeepseekCompat(model)}
                  onChange={(v) => onChange(setDeepseekCompat(model, v))}
                />
                <Check
                  label={t("models.developerRole")}
                  checked={effectiveCompat(provider, model)["supportsDeveloperRole"] !== false}
                  onChange={(v) => onChange(setCompatBool(model, "supportsDeveloperRole", v))}
                />
                {(model.api ?? provider.api) === "anthropic-messages" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <Check
                      label={t("models.adaptiveThinking")}
                      checked={effectiveCompat(provider, model)["forceAdaptiveThinking"] === true}
                      onChange={(v) => onChange(setCompatFlag(model, "forceAdaptiveThinking", v, provider.compat?.["forceAdaptiveThinking"] === true))}
                    />
                    <code style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)", paddingLeft: 19 }}>
                      compat.forceAdaptiveThinking
                    </code>
                  </div>
                )}
                <div style={{ marginTop: 4 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
                    <SectionTitle>{t("models.thinkingLevelMap")}</SectionTitle>
                    {model.thinkingLevelMap && (
                      <button
                        type="button"
                        onClick={() => set("thinkingLevelMap", undefined)}
                        style={{ fontSize: 10, padding: "2px 5px", background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                      >
                        {t("models.clearAll")}
                      </button>
                    )}
                  </div>
                  <ThinkingLevelMapEditor
                    value={model.thinkingLevelMap}
                    onChange={(v) => set("thinkingLevelMap", v)}
                  />
                </div>
              </div>
            )}

            {showSampling && (
              <SamplingParamsEditor
                field="samplingParams"
                label={t("models.samplingParams")}
                placeholder={'{ "temperature": 0.7, "top_p": 0.8 }'}
                value={model.samplingParams}
                onChange={(v) => set("samplingParams", v)}
              />
            )}
            {showSamplingByLevel && (
              <SamplingParamsEditor
                field="samplingParamsByThinkingLevel"
                label={t("models.samplingByLevel")}
                placeholder={'{ "off": { "temperature": 0.7 }, "high": { "top_k": 20 } }'}
                value={model.samplingParamsByThinkingLevel}
                onChange={(v) => set("samplingParamsByThinkingLevel", v)}
              />
            )}
          </div>
        )}
      </section>
    </>
  );
}
