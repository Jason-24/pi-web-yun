import { useId, useLayoutEffect, useRef, useState } from "react";
import { LLAMA_CPP_PROVIDER_ID } from "@/lib/provider-listing";
import { useBackToClose } from "@/hooks/useBackToClose";
import { useI18n } from "@/hooks/useI18n";
import { openStackedDialog } from "@/lib/stacked-dialog";
import { providerMatchesSearch } from "./models-config-helpers";
import { ProviderIcon } from "./ProviderIcon";
import { API_OPTIONS, type ApiKeyProvider, type OAuthProvider, type ProviderEntry } from "./model-config-types";
import { validProviderAddress } from "./model-setup";
import { SecretTextInput, TextInput } from "./model-config-fields";
import { ConfigButton } from "./SettingsUi";

interface AddProviderPickerProps {
  oauthProviders: OAuthProvider[];
  apiKeyProviders: ApiKeyProvider[];
  onSelectOAuth: (id: string) => void;
  onSelectApiKey: (id: string) => void;
  /** With a connection, setup starts by fetching its models; without, on the full form. */
  onAddCustom: (connection?: ProviderEntry) => void;
  onClose: () => void;
}

export function AddProviderPicker({
  oauthProviders, apiKeyProviders,
  onSelectOAuth, onSelectApiKey, onAddCustom, onClose,
}: AddProviderPickerProps) {
  const [search, setSearch] = useState("");
  const uid = useId();
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [invalid, setInvalid] = useState(false);
  const fetchCustom = () => {
    if (!validProviderAddress(url.trim())) {
      setInvalid(true);
      document.getElementById(uid + "-url")?.focus();
      return;
    }
    onAddCustom({ api: API_OPTIONS[0], baseUrl: url.trim(), apiKey: key.trim() || undefined });
    onClose();
  };
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropPressRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    const stopDialog = openStackedDialog(document, dialogRef.current, () => onCloseRef.current());
    if (!coarse) inputRef.current?.focus({ preventScroll: true });
    return stopDialog;
  }, []);
  useBackToClose(true, onClose);

  const q = search.trim().toLowerCase();
  const customLabel = t("models.customCompatible");

  const availableOAuth = oauthProviders.filter((p) => !p.loggedIn && providerMatchesSearch(q, p.id, p.name));
  const availableApiKey = apiKeyProviders.filter((p) => !p.configured && !p.unresolved && providerMatchesSearch(q, p.id, p.displayName));
  const showCustom = !q
    || "custom".includes(q)
    || "openai-compatible".includes(q)
    || "anthropic-compatible".includes(q)
    || customLabel.toLowerCase().includes(q)
    || t("i18n.custom").toLowerCase().includes(q)
    || t("i18n.customEndpoint").toLowerCase().includes(q);

  const totalCount = availableOAuth.length + availableApiKey.length + (showCustom ? 1 : 0);

  const cardStyle: React.CSSProperties = {
    display: "flex", flexDirection: "row", alignItems: "center", gap: 8,
    padding: "10px 12px",
    background: "var(--bg-panel)",
    border: "1px solid var(--border)",
    borderRadius: 7,
    boxSizing: "border-box",
    cursor: "pointer",
    minWidth: 0,
    textAlign: "left",
    width: "100%",
  };

  return (
    <div
      className="motion-open-backdrop"
      style={{ position: "fixed", top: 0, left: 0, right: 0, height: "var(--app-viewport-height, 100dvh)", zIndex: 1100, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center" }}
      onPointerDown={(e) => { backdropPressRef.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        const pressedBackdrop = backdropPressRef.current;
        backdropPressRef.current = false;
        if (pressedBackdrop && e.target === e.currentTarget) onClose();
      }}
      onPointerCancel={() => { backdropPressRef.current = false; }}
    >
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("i18n.addProvider")} style={{ width: 820, maxWidth: "calc(100vw - 32px)", maxHeight: "min(72vh, calc(var(--app-viewport-height, 100dvh) - 32px))", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, display: "flex", flexDirection: "column", boxShadow: "0 8px 32px rgba(0,0,0,0.22)", overflow: "hidden", outline: "none" }}>
        {/* Search */}
        <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", flexShrink: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: "var(--text-dim)", flexShrink: 0 }} aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t("i18n.searchProviders")}
            placeholder={t("i18n.searchProviders")}
            style={{ flex: 1, minWidth: 0, background: "none", border: "none", outline: "none", color: "var(--text)", fontSize: 13, boxSizing: "border-box" }}
          />
          <button
            type="button"
            className="config-close-button"
            onClick={onClose}
            aria-label={t("i18n.close")}
            title={t("i18n.close")}
          >
            ×
          </button>
        </div>

        {/* Card grid */}
        <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
          {totalCount === 0 ? (
            <div style={{ padding: "20px 0", fontSize: 12, color: "var(--text-dim)", textAlign: "center" }}>{t("i18n.noProviders")}</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: 8 }}>
              {showCustom && (
                 <div style={{ gridColumn: "1 / -1", fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.07em" }}>{t("i18n.custom")}</div>
              )}
              {showCustom && (
                // The endpoint form is right here: fill it in and fetch, no second screen.
                <div className="provider-picker-custom" style={{ gridColumn: "1 / -1" }} onKeyDown={(event) => {
                  if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    fetchCustom();
                  }
                }}>
                  <div className="provider-picker-custom-fields">
                    <div>
                      <label htmlFor={uid + "-url"}>Base URL</label>
                      <TextInput id={uid + "-url"} value={url} placeholder="https://api.example.com/v1" inputMode="url" mono
                        onChange={(value) => { setUrl(value); setInvalid(false); }} />
                    </div>
                    <div>
                      <label htmlFor={uid + "-key"}>API Key</label>
                      <SecretTextInput id={uid + "-key"} value={key} placeholder="sk-••••••••" mono onChange={setKey} />
                    </div>
                    <ConfigButton variant="primary" onClick={fetchCustom}>{t("setup.fetch")}</ConfigButton>
                  </div>
                  <div className="provider-picker-custom-actions">
                    {invalid ? <p role="alert" className="setup-error">{t("setup.invalidUrl")}</p> : <span />}
                    <ConfigButton size="small" variant="ghost" onClick={() => { onAddCustom(); onClose(); }}>{t("setup.more")}</ConfigButton>
                  </div>
                </div>
              )}

              {availableOAuth.length > 0 && (
                 <div style={{ gridColumn: "1 / -1", paddingTop: showCustom ? 6 : 0, fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.07em" }}>{t("i18n.subscriptions")}</div>
              )}
              {availableOAuth.map((p) => (
                <button key={p.id} onClick={() => { onSelectOAuth(p.id); onClose(); }}
                  style={cardStyle}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; e.currentTarget.style.background = "var(--bg-hover)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.background = "var(--bg-panel)"; }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text)", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                    <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>OAuth</div>
                  </div>
                  <ProviderIcon id={p.id} size={28} />
                </button>
              ))}

              {availableApiKey.length > 0 && (
                <div style={{ gridColumn: "1 / -1", paddingTop: availableOAuth.length > 0 ? 6 : 0, fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.07em" }}>API Key</div>
              )}
              {availableApiKey.map((p) => (
                <button key={p.id} onClick={() => { onSelectApiKey(p.id); onClose(); }}
                  style={cardStyle}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; e.currentTarget.style.background = "var(--bg-hover)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.background = "var(--bg-panel)"; }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text)", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.displayName}</div>
                    <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                      {p.id === LLAMA_CPP_PROVIDER_ID
                        ? t("models.optionalApiKey")
                        : t(p.modelCount === 1 ? "models.modelCountOne" : "models.modelCount", { count: p.modelCount })}
                    </div>
                  </div>
                  <ProviderIcon id={p.id} size={28} />
                </button>
              ))}

            </div>
          )}
        </div>
      </div>
    </div>
  );
}
