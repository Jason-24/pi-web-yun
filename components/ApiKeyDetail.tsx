import { useCallback, useState } from "react";
import { isEnvironmentVariableLabel, LLAMA_CPP_PROVIDER_ID } from "@/lib/provider-listing";
import { useI18n } from "@/hooks/useI18n";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";
import {
  ConfigButton,
  ConfigConfirmDialog,
  ConfigDetailActions,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
} from "./SettingsUi";
import {
  EnabledModelsSection,
  type EnabledModelsController,
} from "./EnabledModelsSection";
import { ProviderUsageSummary } from "./ProviderUsageSummary";
import type { ModelContextSettings } from "./ModelContextWindow";
import { SecretTextInput, SectionTitle, inputStyle } from "./model-config-fields";
import type { ApiKeyProvider } from "./model-config-types";

// pi's default router address (`/login llama.cpp`, docs/llama-cpp.md).
const DEFAULT_LLAMA_ROUTER_URL = "http://127.0.0.1:9931";

export function ApiKeyDetail({ provider, onRefresh, enabledModels, contextSettings }: {
  provider: ApiKeyProvider; onRefresh: () => void; enabledModels: EnabledModelsController;
  contextSettings: ModelContextSettings;
}) {
  const llama = provider.id === LLAMA_CPP_PROVIDER_ID;
  const [serverUrl, setServerUrl] = useState(llama && !provider.configured ? DEFAULT_LLAMA_ROUTER_URL : "");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);
  const { t } = useI18n();
  const canSave = Boolean(llama ? serverUrl.trim() : apiKey.trim());
  const hasKey = provider.configured || Boolean(provider.unresolved);
  // Delete removes the key in auth.json. One from the server's environment is not there.
  const hasStoredKey = provider.source === "stored" || Boolean(provider.unresolved);
  const configuredText = !provider.sourceLabel
    ? t("i18n.configured")
    : isEnvironmentVariableLabel(provider.sourceLabel)
      ? t("models.keyFromEnvironment", { name: provider.sourceLabel })
      : provider.sourceLabel;
  const statusColor = provider.configured ? "var(--success)" : provider.unresolved ? "var(--danger)" : undefined;

  async function handleSave() {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    setSavedOk(false);
    try {
      const res = await fetch(`/api/auth/api-key/${encodeURIComponent(provider.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim(), ...(llama ? { serverUrl: serverUrl.trim() } : {}) }),
      });
      const d = await readJsonOrThrow<{ catalog?: { completed: boolean; reason?: string } }>(res);
      setApiKey("");
      if (llama) {
        setServerUrl("");
        if (!d.catalog?.completed) setError(t(d.catalog?.reason === "offline" ? "models.catalogOffline" : "models.catalogUnreachable"));
      }
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 2000);
      onRefresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const handleRemove = useCallback(async () => {
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/api-key/${encodeURIComponent(provider.id)}`, { method: "DELETE" });
      await readJsonOrThrow(res);
      onRefresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRemoving(false);
    }
  }, [provider.id, onRefresh]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <ConfigDetailHeader>
        <ConfigDetailHeaderInfo>
          <SectionTitle>{llama ? provider.displayName : "API Key"}</SectionTitle>
        </ConfigDetailHeaderInfo>
        <ConfigDetailActions>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: statusColor ?? "var(--border)", display: "inline-block" }} />
            <span style={{ fontSize: 11, color: statusColor ?? "var(--text-dim)" }}>
               {provider.configured ? configuredText : provider.unresolved ? t("models.storedKeyUnresolved") : t("i18n.notConfigured")}
            </span>
          </div>
          {hasStoredKey && (
            <ConfigButton
              variant="danger"
              size="small"
              onClick={() => setConfirmDisconnect(true)}
              disabled={removing}
            >
               {removing ? t("i18n.removing") : t("i18n.delete")}
            </ConfigButton>
          )}
        </ConfigDetailActions>
      </ConfigDetailHeader>

      {llama && (
        <label style={{ display: "grid", gap: 6 }}>
          {t("models.llamaRouterUrl")}
          <input type="url" style={inputStyle} value={serverUrl} placeholder={DEFAULT_LLAMA_ROUTER_URL}
            onChange={(event) => setServerUrl(event.target.value)} spellCheck={false} />
        </label>
      )}
      {!llama && !hasKey && (
        <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
          {provider.modelCount === 1
            ? t("models.apiKeyEnableOne", { provider: provider.displayName })
            : t("models.apiKeyEnable", { provider: provider.displayName, count: provider.modelCount })}
        </p>
      )}

      <div style={{ display: "flex", gap: 6 }}>
        <SecretTextInput
          value={apiKey}
          onChange={setApiKey}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") handleSave();
          }}
          enterKeyHint="done"
          placeholder={llama ? t("models.optionalApiKey") : hasKey ? t("models.replaceApiKey") : "sk-…"}
          style={{ flex: 1 }}
          autoComplete="off"
          spellCheck={false}
          mono
        />
        <button
          onClick={handleSave}
          disabled={saving || !canSave || savedOk}
          style={{
            padding: "6px 12px",
            background: savedOk ? "#16a34a" : canSave ? "var(--accent)" : "var(--bg-panel)",
            border: "none", borderRadius: 5,
            color: savedOk ? "#fff" : canSave ? "var(--accent-contrast)" : "var(--text-dim)",
            cursor: (saving || !canSave || savedOk) ? "not-allowed" : "pointer",
            fontSize: 12, fontWeight: 600, flexShrink: 0,
            display: "flex", alignItems: "center", gap: 5,
          }}
        >
          {savedOk && (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
           {savedOk ? t("i18n.saved") : saving ? t("i18n.saving") : t("i18n.save")}
        </button>
      </div>

      {error && <p style={{ margin: 0, fontSize: 12, color: "var(--danger)" }}>{error}</p>}

      <ProviderUsageSummary providerId={provider.id} enabled={provider.configured} />

      {provider.configured && (
        <EnabledModelsSection
          providerId={provider.id}
          controller={enabledModels}
          contextSettings={contextSettings}
          emptyCatalogHint={llama ? t("models.llamaEmptyCatalog") : undefined}
        />
      )}
      {confirmDisconnect && (
        <ConfigConfirmDialog
          heading={t("models.disconnectConfirmTitle", { provider: provider.displayName })}
          body={t("models.disconnectConfirmBody", { provider: provider.displayName })}
          cancelLabel={t("i18n.cancel")}
          confirmLabel={t("i18n.delete")}
          onCancel={() => setConfirmDisconnect(false)}
          onConfirm={() => {
            setConfirmDisconnect(false);
            void handleRemove();
          }}
        />
      )}
    </div>
  );
}
