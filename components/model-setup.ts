import { errorMessage } from "@/lib/errors";
import { parseContextWindow } from "@/lib/model-context";
import { readJsonBody, readJsonOrThrow } from "@/lib/fetch-json";
import type { DiscoveredModel } from "@/lib/model-discovery";
import type { ModelEntry, ModelTestState, ProviderEntry } from "./model-config-types";

/** Derive a new id from the host only. Do not inherit a built-in provider's credentials. */
export function suggestProviderId(address: string, taken: ReadonlySet<string>): string {
  let host: string;
  try {
    host = new URL(address).hostname;
  } catch {
    return "";
  }
  const stem = host.replace(/^api\./, "").replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "");
  if (!stem) return "";
  const base = `custom-${stem}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function validProviderAddress(address: string): boolean {
  try {
    const url = new URL(address);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

type TokenField = "contextWindow" | "maxTokens";
export type ManualModelDraft = Omit<ModelEntry, TokenField> & Partial<Record<TokenField, number | string>>;

/** Keep raw token counts editable. Only validated numbers reach either a probe or models.json. */
export function readManualModel(draft: ManualModelDraft): { model: ModelEntry; invalid: TokenField[] } {
  const { contextWindow, maxTokens, ...rest } = draft;
  const model: ModelEntry = { ...rest, id: draft.id.trim() };
  if (model.name !== undefined) model.name = model.name.trim() || undefined;
  const invalid: TokenField[] = [];
  const limits = { contextWindow, maxTokens };
  for (const key of ["contextWindow", "maxTokens"] as const) {
    const value = String(limits[key] ?? "").trim();
    if (!value) continue;
    const count = parseContextWindow(value);
    if (count === undefined) invalid.push(key);
    else model[key] = count;
  }
  return { model, invalid };
}

export interface ManualModelRow {
  key: number;
  draft: ManualModelDraft;
}

/** Manual entries keep their input order and override a matching catalog row only once. */
export function setupSelection(
  models: ModelEntry[], selected: ReadonlySet<string>, manual: ManualModelRow[], existingIds: ReadonlySet<string>,
) {
  const byId = new Map(models.map(model => [model.id, model]));
  const additions = new Map<string, ModelEntry>();
  const rows = manual.map(({ key, draft }) => {
    const parsed = readManualModel(draft);
    const { id } = parsed.model;
    const duplicate = !!id && (existingIds.has(id) || additions.has(id));
    // An untouched extra row can be left blank. Never discard a partly filled model.
    const missing = !id && Object.entries(draft).some(([field, value]) =>
      field !== "id" && (typeof value === "string" ? value.trim() !== "" : value !== undefined));
    if (id && !duplicate) additions.set(id, { ...byId.get(id), ...parsed.model });
    return { key, draft, parsed, duplicate, missing };
  });
  const chosen = models.filter(model => selected.has(model.id) && !additions.has(model.id));
  chosen.push(...additions.values());
  const invalid = rows.some(row => row.duplicate || row.missing || row.parsed.invalid.length > 0);
  return { rows, chosen, invalid };
}

/** Refresh advertised capabilities without losing explicit edits or manual additions. */
export function mergeSetupModels(fetched: ModelEntry[], edited: ReadonlyMap<string, ModelEntry>): ModelEntry[] {
  const byId = new Map(fetched.map(model => [model.id, model]));
  for (const [id, model] of edited) byId.set(id, model);
  return [...byId.values()];
}

export async function fetchProviderModels(providerName: string, provider: ProviderEntry, signal?: AbortSignal) {
  const response = await fetch("/api/models-config/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerName, provider: { ...provider, models: undefined } }),
    signal,
  });
  const data = await readJsonOrThrow<{ models?: DiscoveredModel[]; endpoint?: string }>(response);
  if (!Array.isArray(data.models)) throw new Error(`HTTP ${response.status}`);
  return { models: data.models, endpoint: data.endpoint ?? provider.baseUrl ?? "" };
}

export type ModelProbe = Extract<ModelTestState, { phase: "success" | "error" }>;

export async function probeModel(providerName: string, provider: ProviderEntry, model: ModelEntry, signal?: AbortSignal): Promise<ModelProbe> {
  try {
    const response = await fetch("/api/models-config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerName, provider, model }),
      signal,
    });
    const data = await readJsonBody<{
      ok?: boolean; error?: string; latencyMs?: number; status?: number; responseText?: string;
    }>(response);
    const meta = { latencyMs: data.latencyMs, status: data.status };
    return response.ok && data.ok
      ? { phase: "success", ...meta, responseText: data.responseText }
      : { phase: "error", ...meta, message: data.error ?? `HTTP ${response.status}` };
  } catch (error) {
    return { phase: "error", message: errorMessage(error) };
  }
}

/** Sequential to keep user-triggered probes bounded, including command-backed keys. */
export async function probeSelection(
  providerName: string, provider: ProviderEntry, selected: ModelEntry[],
  signal: AbortSignal, onResult: (id: string, result: ModelProbe) => void,
): Promise<boolean> {
  let passed = true;
  for (const model of selected) {
    if (signal.aborted) return false;
    const result = await probeModel(providerName, provider, model, signal);
    if (signal.aborted) return false;
    if (result.phase === "error") passed = false;
    onResult(model.id, result);
  }
  return passed;
}

export async function setNewChatModel(cwd: string | null, provider: string, modelId: string) {
  const response = await fetch("/api/models/default", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(cwd ? { cwd } : {}), provider, modelId }),
  });
  await readJsonOrThrow(response);
}
