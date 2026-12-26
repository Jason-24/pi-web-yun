import { useId, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { parseSamplingParamsText, samplingParamsText, syncSamplingParamsText, validSamplingParams, type SamplingParamsField } from "@/lib/model-sampling-params";
import { inputStyle } from "./model-config-fields";

// JSON text for `samplingParams` / `samplingParamsByThinkingLevel`. The text
// stays local while it parses to the stored object, so typing is never
// reformatted; a change from outside (Clear, catalog undo) replaces it.
export function SamplingParamsEditor({ field, label, placeholder, value, onChange }: {
  field: SamplingParamsField;
  label: string;
  placeholder: string;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState(() => samplingParamsText(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(syncSamplingParamsText(text, value));
  }
  const invalid = !validSamplingParams(field, value);

  return (
    <div className="config-field">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <label htmlFor={id} className="config-field-label">{label}</label>
        {value !== undefined && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            style={{ fontSize: 10, padding: "2px 5px", background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
          >
            {t("models.clearAll")}
          </button>
        )}
      </div>
      <textarea
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseSamplingParamsText(e.target.value));
        }}
        placeholder={placeholder}
        spellCheck={false}
        rows={Math.min(10, Math.max(3, text.split("\n").length))}
        aria-invalid={invalid || undefined}
        style={{
          ...inputStyle,
          fontFamily: "var(--font-mono)",
          fontSize: 11,
          resize: "vertical",
          ...(invalid ? { borderColor: "var(--danger)" } : {}),
        }}
      />
      <code style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "var(--font-mono)" }}>{field}</code>
    </div>
  );
}
