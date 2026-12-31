"use client";

import { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { ConfigIcon } from "./ConfigIcon";
import { ConfigListRows } from "./ConfigListRows";
import { useI18n } from "@/hooks/useI18n";
import type {
  SkillContentResponse,
  SkillInfo as Skill,
  SkillInstallScope,
  SkillSearchResult,
  SkillsResponse,
  SkillToggleResult,
  SkillUpdateResult,
  ProjectTrustStatus,
} from "@/lib/api-types";
import { displayPathWithin, shortenPath } from "@/lib/display-path";
import { parseFrontmatter } from "@/lib/frontmatter";
import { scrollToMarkdownFragment } from "@/lib/markdown";
import {
  getLastSettingsSelection,
  setLastSettingsSelection,
} from "@/lib/settings-navigation";
import {
  ConfigAddSourceHeading,
  ConfigButton,
  ConfigConfirmDialog,
  ConfigDetail,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigDetailStack,
  ConfigEmptyState,
  ConfigField,
  ConfigFooter,
  ConfigFooterStatus,
  ConfigListAction,
  ConfigListFeedback,
  ConfigPanelShell,
  ConfigSaveTarget,
  ConfigScopeTag,
  ConfigSidebar,
  ConfigSidebarFilter,
  ConfigSidebarGroupLabel,
  ConfigSidebarGroupStatus,
  ConfigSidebarGroupSwitch,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSplitView,
  ConfigSwitch,
  ConfigTrustNotice,
} from "./SettingsUi";
import { itemsToSwitch, projectTrustReloadKey } from "./settings-ui-helpers";
import { MarkdownBody } from "./MarkdownBody";
import { SkillScopeTransfer, type SkillTransferResult } from "./SkillScopeTransfer";
import type { Translate } from "@/lib/i18n/types";
import { readJsonOrThrow } from "@/lib/fetch-json";
import { errorMessage } from "@/lib/errors";

async function readSkillListing(response: Response, onPreview: (skills: Skill[]) => void): Promise<Partial<SkillsResponse>> {
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
    return readJsonOrThrow(response);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const pending: string[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Incomplete skill listing");
      // Search only the new chunk. A large final catalog can span many reads.
      const lines = decoder.decode(value, { stream: true }).split("\n");
      pending.push(lines[0]);
      for (let i = 1; i < lines.length; i++) {
        const message = JSON.parse(pending.join("")) as Partial<SkillsResponse> & { preview?: Skill[]; error?: string };
        pending.length = 0;
        pending.push(lines[i]);
        if (message.error) throw new Error(message.error);
        if (message.skills) return message;
        if (message.preview) onPreview(message.preview);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

type SkillScope = "global" | "project" | "path";
function sourceLabel(skill: Skill): SkillScope {
  if (skill.install) return skill.install.scope;
  const src = skill.sourceInfo?.source;
  const scope = skill.sourceInfo?.scope;
  if (scope === "user" || src === "user") return "global";
  if (scope === "project" || src === "project") return "project";
  return "path";
}

function scopeLabel(scope: SkillScope, t: Translate): string {
  if (scope === "project") return t("skills.scope.project");
  if (scope === "global") return t("skills.scope.global");
  return t("skills.scope.path");
}

export function orderSkillsByDormancy<
  T extends Pick<Skill, "disableModelInvocation">,
>(skills: T[]): T[] {
  return [
    ...skills.filter((skill) => !skill.disableModelInvocation),
    ...skills.filter((skill) => skill.disableModelInvocation),
  ];
}

/**
 * The skills a group switch would change: those of the group not already in
 * the requested state.
 */
export function skillsToSwitch<
  T extends Pick<Skill, "disableModelInvocation">,
>(skills: T[], enabled: boolean): T[] {
  return itemsToSwitch(skills, enabled, (skill) => !skill.disableModelInvocation);
}

/** Applies a bulk toggle's results; a skill whose file reported an error keeps its state. */
export function applySkillToggleResults<
  T extends Pick<Skill, "filePath" | "disableModelInvocation">,
>(skills: T[], results: SkillToggleResult[], disableModelInvocation: boolean): T[] {
  const changed = new Set(results.filter((result) => !result.error).map((result) => result.filePath));
  return skills.map((skill) =>
    changed.has(skill.filePath) ? { ...skill, disableModelInvocation } : skill,
  );
}

/** What a refused toggle shows: a read-only file in the page's language, any other refusal as the route words it. */
export function skillToggleError(result: Pick<SkillToggleResult, "error" | "code">, t: Translate): string | undefined {
  return result.code === "read_only" ? t("skills.readOnly") : result.error;
}

/**
 * One line of the footer's diagnostics, worded as the Plugins panel words its
 * own. A name collision's `path` is the file pi skipped, with nothing wrong in
 * it, so that line names both copies: the one kept and the one skipped.
 */
export function skillDiagnosticText(
  { type, message, path, collision }: SkillsResponse["diagnostics"][number],
  cwd: string,
  t: Translate,
): string {
  if (collision) {
    return t("skills.nameCollision", {
      name: collision.name,
      kept: displayPathWithin(collision.winnerPath, cwd),
      skipped: displayPathWithin(collision.loserPath, cwd),
    });
  }
  return `${type}: ${path ? `${displayPathWithin(path, cwd)}: ` : ""}${message}`;
}

/** A failed action's message and the skill it was about; a `null` key is about every skill. */
export interface SkillError {
  key: string | null;
  message: string;
}

/** The message to show in one skill's detail: another skill's failure is not its own. */
export function skillErrorFor(error: SkillError | null, key: string | null): string | null {
  return error && (error.key === null || error.key === key) ? error.message : null;
}

function updateKey(skill: Skill): string | null {
  return skill.install
    ? `${skill.install.scope}\0${skill.install.package}`
    : null;
}

function shortVersion(version: string | undefined, unknown: string): string {
  return version ? version.slice(0, 8) : unknown;
}

/**
 * The Markdown under a skill's frontmatter. Given the skill's name, a first
 * heading that only repeats it is dropped: the pane already shows the name.
 */
export function skillInstructionsBody(content: string, name?: string): string {
  const body = parseFrontmatter(content).rest.trim();
  if (!name) return body;
  const firstLine = body.match(/^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*(?:\r?\n|$)/);
  if (!firstLine || firstLine[1].trim().toLowerCase() !== name.trim().toLowerCase()) return body;
  return body.slice(firstLine[0].length).trim();
}

/**
 * A link in a skill document: a path in the skill folder, from the linking
 * document's folder as pi resolves a skill's relative paths, and a heading.
 * An absolute path or a `..` past the folder stays, for the route to refuse.
 */
export function resolveSkillLink(href: string, fromDocument: string): { document: string; anchor: string } {
  const hash = href.indexOf("#");
  const [linkPath, anchor] = [hash < 0 ? href : href.slice(0, hash), hash < 0 ? "" : href.slice(hash + 1)]
    .map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  if (!linkPath) return { document: fromDocument, anchor };
  if (linkPath.startsWith("/")) return { document: linkPath, anchor };
  const parts = fromDocument.split("/").slice(0, -1);
  for (const part of linkPath.split("/")) {
    if (part === ".." && parts.length && parts[parts.length - 1] !== "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return { document: parts.join("/"), anchor };
}

/** Brings `anchor` inside a skill document's `root` into view, or `root`'s top when `anchor` is empty or missing. */
export function scrollSkillInstructions(root: Pick<Element, "querySelector" | "scrollIntoView">, anchor: string): void {
  if (!scrollToMarkdownFragment(root, anchor)) root.scrollIntoView({ block: "start" });
}

function SkillDetail({
  skill,
  cwd,
  onToggle,
  toggling,
  saveError,
  saved,
  updateStatus,
  checkingUpdate,
  updating,
  updateError,
  onCheckUpdate,
  onUpdate,
  onRemove,
  removing,
  collisions,
  projectResourcesLoaded,
  transferBusy,
  onTransferBusy,
  onTransferApplied,
}: {
  skill: Skill;
  cwd: string;
  onToggle: (skill: Skill) => void;
  toggling: boolean;
  saveError: string | null;
  saved: boolean;
  updateStatus?: SkillUpdateResult;
  checkingUpdate: boolean;
  updating: boolean;
  updateError: string | null;
  onCheckUpdate: () => void;
  onUpdate: () => void;
  onRemove: () => void;
  removing: boolean;
  collisions: { winnerPath: string; loserPath: string }[];
  projectResourcesLoaded: boolean;
  transferBusy: boolean;
  onTransferBusy: (busy: boolean) => void;
  onTransferApplied: (result: SkillTransferResult) => Promise<void>;
}) {
  const { t } = useI18n();
  const label = sourceLabel(skill);
  const enabled = !skill.disableModelInvocation;
  const [instructions, setInstructions] = useState<string | null>(null);
  const [instructionsError, setInstructionsError] = useState<string | null>(null);
  // Documents opened from the instructions' links; the last one shows.
  const rootDocument = skill.filePath.split(/[\\/]/).pop()!;
  const [documents, setDocuments] = useState<string[]>([]);
  const documentPath = documents.at(-1) ?? rootDocument;
  const instructionsRef = useRef<HTMLDivElement>(null);
  // The heading to bring into view once its document shows; "" is the top.
  const pendingAnchor = useRef<string | null>(null);
  const [anchorRequest, setAnchorRequest] = useState(0);

  const openLink = useCallback((href: string) => {
    const link = resolveSkillLink(href, documentPath);
    pendingAnchor.current = link.anchor;
    if (link.document === documentPath) setAnchorRequest((request) => request + 1);
    else setDocuments((open) => [...open, link.document]);
  }, [documentPath]);

  useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    const root = instructionsRef.current;
    if (anchor === null || (instructions === null && !instructionsError) || !root) return;
    pendingAnchor.current = null;
    scrollSkillInstructions(root, anchor);
  }, [instructions, instructionsError, anchorRequest]);

  useEffect(() => {
    const controller = new AbortController();
    setInstructions(null);
    setInstructionsError(null);

    const load = async () => {
      try {
        const params = new URLSearchParams({ cwd, filePath: skill.filePath, management: "1" });
        if (documentPath !== rootDocument) params.set("document", documentPath);
        const response = await fetch(`/api/skills/content?${params}`, { signal: controller.signal });
        const data = await readJsonOrThrow<Partial<SkillContentResponse>>(response);
        if (typeof data.content !== "string") throw new Error(`HTTP ${response.status}`);
        setInstructions(skillInstructionsBody(data.content, documentPath === rootDocument ? skill.name : undefined));
      } catch (error) {
        if (controller.signal.aborted) return;
        setInstructionsError(errorMessage(error));
      }
    };

    queueMicrotask(() => { if (!controller.signal.aborted) void load(); });
    return () => controller.abort();
  }, [cwd, skill.filePath, skill.name, documentPath, rootDocument]);

  return (
    <ConfigDetailStack className="skills-detail">
      <header className="skills-hero">
        <div className="skills-heroTitle">
          <span className="skills-skillIcon"><ConfigIcon icon="spark" name={skill.name} /></span>
          <div className="skills-heroIdentity">
            <div className="skills-eyebrow">{t("common.skills")} <ConfigScopeTag scope={label}>{scopeLabel(label, t)}</ConfigScopeTag>{skill.loaded === false && <span className="skills-shadowBadge">{t("skills.transfer.shadowed")}</span>}</div>
            <h2>{skill.name}</h2>
          </div>
        </div>
        {skill.description && <p className="skills-description">{skill.description}</p>}
      </header>

      <section className="skills-visibility" aria-label={t("skills.visibilityTitle")}>
        <div>
          <div className="skills-visibilityTitle">{t("skills.visibilityTitle")} <span className={enabled ? "skills-enabled" : "skills-hidden"}>{t(enabled ? "skills.visible" : "skills.hidden")}</span></div>
          <p>{t("skills.visibilityHelp")}</p>
        </div>
        <ConfigSwitch checked={enabled} loading={toggling} disabled={removing || transferBusy} label={enabled ? t("i18n.visibleInPrompt") : t("i18n.hiddenFromPrompt")} onChange={() => onToggle(skill)} />
      </section>
      <p className="skills-save-status" role="status">{t(toggling ? "i18n.saving" : saved ? "i18n.saved" : "config.switchAutoSave")}</p>
      {saveError && <p role="alert" className="skills-error">{saveError}</p>}

      {collisions.length > 0 && <div className="skills-collision">
        <ConfigField label={t("skills.collisionTitle")}>
          <p>{t("skills.collisionHelp")}</p>
          {collisions.map((collision) => <div key={collision.loserPath}>
            <div>{t("skills.collisionWinner")}: <code>{collision.winnerPath}</code></div>
            <div>{t("skills.collisionLoser")}: <code>{collision.loserPath}</code></div>
          </div>)}
        </ConfigField>
      </div>}

      <div className="skills-metadata">
        <ConfigField label={t("config.source")}>
          {skill.install?.skillsShUrl ? <a href={skill.install.skillsShUrl} target="_blank" rel="noreferrer" className="skill-source-link">
            <span className="skill-source-link-text">{skill.install.source} ↗</span>
          </a> : <span>{skill.install?.source ?? skill.sourceInfo?.source ?? scopeLabel(label, t)}</span>}
        </ConfigField>
      {skill.install && (
        <ConfigField label={t("i18n.version")}>
          <div className="skill-version-row">
            <span className="skill-version-value">
              {shortVersion(updateStatus?.currentVersion ?? skill.install.versionHash, t("i18n.unknown"))}
            </span>
            {skill.install.canCheckForUpdates && (
              <ConfigButton
                size="small"
                onClick={onCheckUpdate}
                disabled={checkingUpdate || updating || transferBusy}
              >
                 {t("i18n.check")}
              </ConfigButton>
            )}
            {updateStatus?.state === "update-available" && (
              <span className="skill-version-value is-update">
                {shortVersion(updateStatus.latestVersion, t("i18n.unknown"))}
              </span>
            )}
            {(checkingUpdate ||
              (updateStatus && updateStatus.state !== "update-available")) && (
              <span
                className={`skill-update-status ${checkingUpdate
                  ? "is-checking"
                  : updateStatus?.state === "up-to-date"
                    ? "is-success"
                    : updateStatus?.state === "error"
                      ? "is-error"
                      : "is-muted"}`}
              >
                {checkingUpdate
                   ? t("i18n.checking")
                  : updateStatus?.state === "up-to-date"
                     ? t("i18n.upToDate")
                    : updateStatus?.state === "unsupported"
                         ? t("i18n.automaticChecksUnavailable")
                         : updateStatus?.message || t("i18n.checkFailed")}
              </span>
            )}
            {updateStatus?.state === "update-available" && (
              <ConfigButton
                variant="primary"
                size="small"
                onClick={onUpdate}
                disabled={updating || checkingUpdate || transferBusy}
              >
                 {updating ? t("i18n.updating") : t("i18n.update")}
              </ConfigButton>
            )}
          </div>
          {updateError && (
            <span style={{ fontSize: 12, color: "var(--danger)" }}>{updateError}</span>
          )}
        </ConfigField>
      )}

        <div className="skills-pathField">
          <ConfigField label={t("skills.location")}><code>{skill.filePath}</code></ConfigField>
          <SkillScopeTransfer skill={skill} cwd={cwd} projectResourcesLoaded={projectResourcesLoaded} busy={transferBusy || removing || updating || toggling} onBusy={onTransferBusy} onApplied={onTransferApplied} />
        </div>
      </div>

      <section className="skills-instructionsCard">
      <ConfigField label={t("skills.instructions")} ref={instructionsRef}>
        {documents.length > 0 && (
          <ConfigDetailHeader>
            <ConfigDetailHeaderInfo>
              <ConfigButton size="small" onClick={() => { pendingAnchor.current = ""; setDocuments((open) => open.slice(0, -1)); }}>
                {t("skills.documentBack")}
              </ConfigButton>
              <span className="config-detail-path" title={documentPath}>{documentPath}</span>
            </ConfigDetailHeaderInfo>
          </ConfigDetailHeader>
        )}
        {instructionsError ? (
          <span role="alert" className="skill-instructions-status is-error">{instructionsError}</span>
        ) : instructions === null ? (
          <span role="status" className="skill-instructions-status">{t("i18n.loading")}</span>
        ) : instructions ? (
          <MarkdownBody className="skill-instructions" cwd={[skill.baseDir, ...documentPath.split("/").slice(0, -1)].join("/")} onNavigateLink={openLink}>
            {instructions}
          </MarkdownBody>
        ) : (
          <span className="skill-instructions-status">{t("skills.noInstructions")}</span>
        )}
      </ConfigField>
      </section>

      {skill.install && <section className="skills-uninstall" aria-label={t("skills.removeTitle")}>
        <div><h3>{t("skills.removeTitle")}</h3><p>{t("skills.removeHelp")}</p></div>
        <ConfigButton variant="danger" size="small" onClick={onRemove} disabled={removing || toggling || updating || transferBusy}>{removing ? t("skills.removing") : t("skills.remove")}</ConfigButton>
      </section>}
    </ConfigDetailStack>
  );
}

/** Where `skills add --agent pi` writes: the folder pi shares with other agents. */
export function skillInstallLocation(scope: SkillInstallScope, cwd: string): string {
  return scope === "global" ? "~/.agents/skills/" : `${shortenPath(cwd)}/.agents/skills/`;
}

export function AddSkillPanel({
  cwd,
  installedPackages,
  projectResourcesLoaded,
  onInstalled,
}: {
  cwd: string;
  installedPackages: Record<SkillInstallScope, ReadonlySet<string>>;
  projectResourcesLoaded: boolean;
  onInstalled: (trust?: ProjectTrustStatus) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SkillSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [newlyInstalledPkgs, setNewlyInstalledPkgs] = useState<Set<string>>(
    new Set(),
  );
  const [scope, setScope] = useState<"global" | "project">("global");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) return;
    setSearching(true);
    setSearched(true);
    setSearchError(null);
    setResults([]);
    try {
      const res = await fetch("/api/skills/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q.trim() }),
      });
      const d = (await res.json()) as {
        results?: SkillSearchResult[];
        error?: string;
      };
      if (d.error) {
        setSearchError(d.error);
        return;
      }
      setResults(d.results ?? []);

    } catch (e) {
      setSearchError(String(e));
    } finally {
      setSearching(false);
    }
  }, []);

  const install = useCallback(
    async (pkg: string) => {
      setInstalling(pkg);
      setInstallError(null);
      try {
        const res = await fetch("/api/skills/install", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ package: pkg, scope, cwd }),
        });
        const d = (await res.json()) as { success?: boolean; error?: string; trust?: ProjectTrustStatus };
        if (!res.ok || d.error) {
          if (d.trust) onInstalled(d.trust);
          setInstallError(d.error ?? `HTTP ${res.status}`);
          return;
        }
        setNewlyInstalledPkgs((prev) =>
          new Set(prev).add(`${scope}:${pkg}`),
        );
        onInstalled(d.trust);
      } catch (e) {
        setInstallError(String(e));
      } finally {
        setInstalling(null);
      }
    },
    [onInstalled, scope, cwd],
  );

  const installPath = skillInstallLocation(scope, cwd);

  return (
    <ConfigDetailStack className="is-full-height skills-addPanel">
      {/* ── Header area ── */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <ConfigAddSourceHeading
          title={t("i18n.addSkill")}
          catalogs={[{ href: "https://skills.sh", label: "skills.sh" }]}
          target={
            <ConfigSaveTarget
              value={scope}
              label={t("config.saveTo")}
              options={[
                { value: "global", label: scopeLabel("global", t) },
                { value: "project", label: scopeLabel("project", t), disabled: !projectResourcesLoaded },
              ]}
              path={installPath}
              disabledReason={t("trust.projectScopeUnavailable")}
              onChange={setScope}
            />
          }
        />

        <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>{t("skills.onlineSearchHelp")}</p>
        {/* Search row */}
        <div style={{ display: "flex", gap: 8 }}>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter" && !searching) void search(query);
            }}
             aria-label={t("skills.onlineSearch")}
             placeholder={t("skills.onlineSearchPlaceholder")}
            style={{
              flex: 1,
              padding: "7px 10px",
              fontSize: 12,
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              color: "var(--text)",
              outline: "none",
            }}
          />
          <ConfigButton
            variant="primary"
            onClick={() => search(query)}
            disabled={searching || !query.trim()}
          >
             {searching ? t("i18n.searching") : t("skills.onlineSearch")}
          </ConfigButton>
        </div>

        <p className="skills-installHint">{t("skills.customInstallHint")}</p>

        {/* Errors */}
        {searchError && (
          <div role="alert" style={{ fontSize: 12, color: "var(--danger)" }}>{t("skills.searchFailed")}<details><summary>{t("skills.errorDetails")}</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{searchError}</pre></details></div>
        )}
        {installError && (
          <div
            style={{ fontSize: 12, color: "var(--danger)", wordBreak: "break-word" }}
          >
            {installError}
          </div>
        )}
      </div>

      {searched && !searching && !searchError && results.length === 0 && <ConfigEmptyState>{t("i18n.noSkills")}</ConfigEmptyState>}
      {/* ── Results list ── */}
      {results.length > 0 && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          {results.map((r) => {
            const isInstalled =
              installedPackages[scope].has(r.package) ||
              newlyInstalledPkgs.has(`${scope}:${r.package}`);
            const otherScope = scope === "global" ? "project" : "global";
            const installedElsewhere = installedPackages[otherScope].has(r.package) || newlyInstalledPkgs.has(`${otherScope}:${r.package}`);
            const isInstalling = installing === r.package;
            // split "owner/repo@skill" for cleaner display
            const atIdx = r.package.indexOf("@");
            const repopart = atIdx > -1 ? r.package.slice(0, atIdx) : r.package;
            const skillpart = atIdx > -1 ? r.package.slice(atIdx + 1) : null;
            return (
              <div
                key={r.package}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  padding: "12px 0",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* skill name prominent */}
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: "var(--text)",
                      marginBottom: 3,
                    }}
                  >
                    {skillpart ?? repopart}
                  </div>
                  {installedElsewhere && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("skills.installedElsewhere", { scope: scopeLabel(otherScope, t) })}</div>}
                  {/* repo + installs + link row */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--text-dim)",
                      }}
                    >
                      {repopart}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        color: "var(--text-muted)",
                        fontWeight: 500,
                      }}
                    >
                      {r.installs}
                    </span>
                    {r.url && (
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          fontSize: 12,
                          color: "var(--accent)",
                          textDecoration: "none",
                        }}
                      >
                        skills.sh ↗
                      </a>
                    )}
                  </div>
                </div>
                <ConfigButton
                  size="small"
                  onClick={() =>
                    !isInstalled && !isInstalling && install(r.package)
                  }
                  disabled={isInstalled || isInstalling || installing !== null}
                  style={{
                    flexShrink: 0,
                    background: isInstalled ? "rgba(34,197,94,0.1)" : "none",
                    color: isInstalled
                      ? "var(--success)"
                      : isInstalling
                        ? "var(--accent)"
                        : "var(--text-muted)",
                  }}
                >
                  {isInstalled
                     ? `✓ ${t("i18n.installed")}`
                    : isInstalling
                       ? t("i18n.installing")
                       : t("i18n.install")}
                </ConfigButton>
              </div>
            );
          })}
        </div>
      )}
    </ConfigDetailStack>
  );
}

export function SkillsConfig({
  cwd,
  onClose,
  embedded = false,
  trust,
  onTrustProject,
  onProjectTrustChanged,
}: {
  cwd: string;
  onClose: () => void;
  embedded?: boolean;
  /** The page's trust status for `cwd`; a new decision loads the list again. */
  trust?: ProjectTrustStatus | null;
  onTrustProject?: () => void;
  /** Hands the page `cwd`'s fresh trust when project skills appear or are installed. */
  onProjectTrustChanged?: (cwd: string, status: ProjectTrustStatus) => void;
}) {
  const { t } = useI18n();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<Skill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => getLastSettingsSelection("skills", cwd));
  // A remembered selection highlights a card. Only opening it needs the
  // document, whose permission check performs another full skill discovery.
  const [inspectSkill, setInspectSkill] = useState(!embedded);
  const [toggling, setToggling] = useState<Set<string>>(new Set());
  /** Keyed by the skill's file. */
  const [saveError, setSaveError] = useState<SkillError | null>(null);
  const [savedSkillPath, setSavedSkillPath] = useState<string | null>(null);
  // The group switch that is running, and what the last one left undone.
  const [bulkGroup, setBulkGroup] = useState<string | null>(null);
  const [groupStatus, setGroupStatus] = useState<{ group: string; error: string } | null>(null);
  const [addMode, setAddMode] = useState(false);
  const [updateStatuses, setUpdateStatuses] = useState<Record<string, SkillUpdateResult>>({});
  const [checkingUpdates, setCheckingUpdates] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [updatingSkill, setUpdatingSkill] = useState<string | null>(null);
  /** Keyed by `updateKey()`. */
  const [updateError, setUpdateError] = useState<SkillError | null>(null);
  const [projectResourcesLoaded, setProjectResourcesLoaded] = useState(true);
  const [observedTrust, setObservedTrust] = useState<ProjectTrustStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<NonNullable<SkillsResponse["diagnostics"]>>([]);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removeDetails, setRemoveDetails] = useState<string | null>(null);
  const [removeSuccessful, setRemoveSuccessful] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);
  const [undoTransfer, setUndoTransfer] = useState<{ token: string; cwd: string } | null>(null);
  useEffect(() => {
    if (!undoTransfer) return;
    const timeout = setTimeout(() => setUndoTransfer(null), 5 * 60_000);
    return () => clearTimeout(timeout);
  }, [undoTransfer]);
  useEffect(() => { setUndoTransfer(null); setRemoveError(null); setRemoveDetails(null); }, [cwd]);

  const trustKey = projectTrustReloadKey(trust);
  const loadedTrustKeyRef = useRef(trustKey);
  const syncProjectTrust = useCallback((next?: ProjectTrustStatus | null) => {
    if (!next) return;
    const nextKey = projectTrustReloadKey(next);
    if (nextKey === loadedTrustKeyRef.current) return;
    loadedTrustKeyRef.current = nextKey;
    setObservedTrust(next);
    onProjectTrustChanged?.(cwd, next);
  }, [cwd, onProjectTrustChanged]);

  const listingRef = useRef<AbortController | null>(null);
  const loadSkills = useCallback(async (initial = false) => {
    listingRef.current?.abort();
    const controller = new AbortController();
    listingRef.current = controller;
    setLoading(true);
    setPreview(null);
    setError(null);
    try {
      const res = await fetch(`/api/skills?cwd=${encodeURIComponent(cwd)}&management=1`, {
        cache: "no-store",
        signal: controller.signal,
        headers: initial ? { Accept: "application/x-ndjson" } : undefined,
      });
      const d = await readSkillListing(res, (rows) => {
        if (!controller.signal.aborted) setPreview(rows);
      });
      if (controller.signal.aborted) return [];
      const list = d.skills ?? [];
      setSkills(list);
      setDiagnostics(d.diagnostics ?? []);
      setProjectResourcesLoaded(d.projectResourcesLoaded ?? true);
      syncProjectTrust(d.projectTrust);
      setSelected((current) => {
        if (current && list.some((skill) => skill.filePath === current)) return current;
        const initialSkill = list.find((skill) => !skill.disableModelInvocation) ?? list[0];
        return initialSkill?.filePath ?? null;
      });
      return list;
    } catch (e) {
      if (!controller.signal.aborted) setError(String(e));
      return [];
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setPreview(null);
      }
    }
  }, [cwd, syncProjectTrust]);

  useEffect(() => {
    setUpdateStatuses({});
    setUpdateError(null);
    setObservedTrust(null);
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void loadSkills(true); });
    return () => {
      cancelled = true;
      listingRef.current?.abort();
    };
  }, [cwd]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whether the project's skills load follows its trust, which can change while
  // this section stays mounted (hidden) in Settings: trusting from Settings ›
  // MCP. A new decision loads the list again in place, keeping the selection and
  // any update checks; the first load is the effect above.
  useEffect(() => {
    if (loadedTrustKeyRef.current === trustKey) return;
    loadedTrustKeyRef.current = trustKey;
    setObservedTrust(null);
    void loadSkills();
  }, [trustKey, loadSkills]);

  useEffect(() => {
    if (selected) setLastSettingsSelection("skills", selected, cwd);
  }, [cwd, selected]);

  const checkForUpdates = useCallback(async (skill?: Skill) => {
    const targets = skill
      ? [skill]
      : skills.filter((item) => Boolean(item.install));
    const keys = targets
      .map(updateKey)
      .filter((key): key is string => Boolean(key));
    if (keys.length === 0) return;

    setUpdateError(null);
    setCheckingUpdates((current) => new Set([...current, ...keys]));
    if (!skill) setCheckingAll(true);
    try {
      const res = await fetch("/api/skills/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          package: skill?.install?.package,
          scope: skill?.install?.scope,
        }),
      });
      const data = await readJsonOrThrow<{ updates?: SkillUpdateResult[] }>(res);
      setUpdateStatuses((current) => {
        const next = { ...current };
        for (const update of data.updates ?? []) {
          next[`${update.scope}\0${update.package}`] = update;
        }
        return next;
      });
    } catch (e) {
      setUpdateError({ key: skill ? updateKey(skill) : null, message: errorMessage(e) });
    } finally {
      setCheckingUpdates((current) => {
        const next = new Set(current);
        for (const key of keys) next.delete(key);
        return next;
      });
      if (!skill) setCheckingAll(false);
    }
  }, [cwd, skills]);

  const updateInstalledSkill = useCallback(async (skill: Skill) => {
    if (!skill.install) return;
    const key = updateKey(skill)!;
    setUpdatingSkill(key);
    setUpdateError(null);
    try {
      const res = await fetch("/api/skills/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          package: skill.install.package,
          scope: skill.install.scope,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        skill?: Skill;
        error?: string;
      };
      if (!res.ok || data.error || !data.success) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      await loadSkills();
      const versionHash = data.skill?.install?.versionHash;
      setUpdateStatuses((current) => ({
        ...current,
        [key]: {
          package: skill.install!.package,
          scope: skill.install!.scope,
          state: "up-to-date",
          currentVersion: versionHash,
          latestVersion: versionHash,
        },
      }));
    } catch (e) {
      setUpdateError({ key, message: errorMessage(e) });
    } finally {
      setUpdatingSkill(null);
    }
  }, [cwd, loadSkills]);

  const toggle = useCallback(async (skill: Skill) => {
    const next = !skill.disableModelInvocation;
    setToggling((s) => new Set(s).add(skill.filePath));
    setSaveError(null);
    setSavedSkillPath(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/skills", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd,
          filePath: skill.filePath,
          disableModelInvocation: next,
        }),
      });
      const d = (await res.json()) as { success?: boolean } & Pick<SkillToggleResult, "error" | "code">;
      if (!res.ok || d.error) {
        setSaveError({ key: skill.filePath, message: skillToggleError(d, t) ?? `HTTP ${res.status}` });
        return;
      }
      setSkills((prev) =>
        prev.map((s) =>
          s.filePath === skill.filePath
            ? { ...s, disableModelInvocation: next }
            : s,
        ),
      );
      setSavedSkillPath(skill.filePath);
    } catch (e) {
      setSaveError({ key: skill.filePath, message: String(e) });
    } finally {
      setToggling((s) => {
        const n = new Set(s);
        n.delete(skill.filePath);
        return n;
      });
    }
  }, [cwd, t]);

  // One PATCH for the whole group: each file is edited on its own and
  // reported separately, so the skills the route refuses keep their state and
  // are named under the group heading while the rest switch.
  const setGroupSkills = useCallback(async (group: string, groupSkills: Skill[], enabled: boolean) => {
    const targets = skillsToSwitch(groupSkills, enabled);
    if (targets.length === 0) return;
    const filePaths = targets.map((skill) => skill.filePath);
    const disableModelInvocation = !enabled;
    setToggling((current) => new Set([...current, ...filePaths]));
    setBulkGroup(group);
    setSavedSkillPath(null);
    setSaveError(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/skills", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, filePaths, disableModelInvocation }),
      });
      const d = await readJsonOrThrow<{ results?: SkillToggleResult[] }>(res);
      if (!d.results) throw new Error(`HTTP ${res.status}`);
      const results = d.results;
      setSkills((prev) => applySkillToggleResults(prev, results, disableModelInvocation));
      const failures = results.filter((result) => result.error);
      if (failures.length > 0) {
        const names = new Map(targets.map((skill) => [skill.filePath, skill.name]));
        setGroupStatus({
          group,
          error: [
            t("skills.bulkFailed", { count: failures.length, total: results.length }),
            ...failures.map((failure) => `${names.get(failure.filePath) ?? failure.filePath}: ${skillToggleError(failure, t)}`),
          ].join("\n"),
        });
      }
    } catch (e) {
      setGroupStatus({ group, error: errorMessage(e) });
    } finally {
      setBulkGroup(null);
      setToggling((current) => {
        const next = new Set(current);
        for (const filePath of filePaths) next.delete(filePath);
        return next;
      });
    }
  }, [cwd, t]);

  const [pendingRemoveSkill, setPendingRemoveSkill] = useState<Skill | null>(null);
  const selectedSkill = skills.find((s) => s.filePath === selected) ?? null;
  const performRemoveSkill = async (skill: Skill) => {
    if (!skill.install) return;
    setRemoving(true);
    setUndoTransfer(null);
    setRemoveError(null);
    setRemoveDetails(null);
    setRemoveSuccessful(false);
    try {
      const res = await fetch("/api/skills/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cwd, filePath: skill.filePath, package: skill.install.package, scope: skill.install.scope, sharedAcknowledged: true }) });
      const data = await res.json() as { error?: string; remains?: boolean | null; failed?: boolean; details?: string; backupPath?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      await loadSkills();
      if (data.remains === true) setRemoveError(t(data.failed ? "skills.removeFailedStillLoaded" : "skills.removeShared"));
      else if (data.remains === null) setRemoveError(t("skills.removeUnknown"));
      else if (data.failed) setRemoveError(t("skills.removeFailedGone"));
      else { setRemoveError(t("skills.removeDone", { name: skill.name })); setRemoveSuccessful(true); }
      if (data.backupPath) setRemoveDetails(t("skills.removeBackup", { path: data.backupPath }));
      else if (data.details) setRemoveDetails(data.details);
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : String(error));
    } finally { setRemoving(false); }
  };
  const removeSkill = (skill: Skill) => {
    if (!skill.install) return;
    setPendingRemoveSkill(skill);
  };

  const transferApplied = async (result: SkillTransferResult, skill: Skill) => {
    syncProjectTrust(result.trust);
    await loadSkills();
    setSelected(result.targetPath);
    setUpdateStatuses({});
    setRemoveSuccessful(true);
    setRemoveDetails(null);
    setRemoveError(t(result.mode === "move" ? "skills.transfer.moved" : "skills.transfer.copied", { name: skill.name, scope: scopeLabel(skill.install!.scope === "global" ? "project" : "global", t) }));
    setUndoTransfer({ token: result.undoToken, cwd });
  };
  const undoScopeTransfer = async () => {
    if (!undoTransfer) return;
    setTransferBusy(true);
    try {
      const response = await fetch("/api/skills/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "undo", cwd, undoToken: undoTransfer.token }) });
      const data = await response.json() as { code?: string; targetPath?: string; trust?: ProjectTrustStatus };
      if (!response.ok) {
        const known = ["conflict", "undo-expired", "undo-changed", "project-untrusted"] as const;
        throw new Error(t(`skills.transfer.error.${known.find(code => code === data.code) ?? "failed"}`));
      }
      syncProjectTrust(data.trust);
      await loadSkills();
      setSelected(data.targetPath ?? null);
      setUndoTransfer(null);
      setRemoveSuccessful(true);
      setRemoveError(t("skills.transfer.undone"));
      setRemoveDetails(null);
    } catch (error) { setRemoveSuccessful(false); setRemoveError(error instanceof Error ? error.message : String(error)); }
    finally { setTransferBusy(false); }
  };

  const bulkBusy = loading || toggling.size > 0 || updatingSkill !== null || removing || transferBusy;
  const query = filter.trim().toLocaleLowerCase();
  const displayedSkills = preview ?? skills;
  const groups = useMemo(() => {
    const byScope: Record<SkillScope, Skill[]> = { project: [], global: [], path: [] };
    for (const skill of displayedSkills) byScope[sourceLabel(skill)].push(skill);
    return (["project", "global", "path"] as const).map((scope) => {
      const all = byScope[scope];
      const ordered = orderSkillsByDormancy(all);
      const visible = all.filter((skill) => !skill.disableModelInvocation).length;
      const search = ordered.map((skill) => `${skill.name}\n${skill.description ?? ""}`.toLocaleLowerCase());
      return { scope, all, ordered, visible, search };
    });
  }, [displayedSkills]);
  const matchingGroups = useMemo(() => groups.flatMap(({ scope, all, ordered, visible, search }) => {
    const rows = query ? ordered.filter((_, index) => search[index].includes(query)) : ordered;
    return rows.length ? [{ scope, all, rows, visible }] : [];
  }), [groups, query]);
  const effectiveTrust = observedTrust ?? trust;

  return (
    <div className="skills-panel">
    <ConfigPanelShell
      embedded={embedded} title={t("common.skills")} subtitle={shortenPath(cwd)} closeLabel={t("i18n.close")} onClose={onClose}
      action={<ConfigListAction disabled={loading} onClick={() => setAddMode(true)} active={addMode}>{t("i18n.addSkill")}</ConfigListAction>}
    >

        {!projectResourcesLoaded && <ConfigTrustNotice
          message={t("trust.skillsNotLoaded")}
          trustLabel={t("mcp.trust.trustButton")}
          onTrust={effectiveTrust?.requiresTrust && !effectiveTrust.trusted ? onTrustProject : undefined}
        />}
        {removeError && <div className={`skills-notice ${removeSuccessful ? "skills-noticeSuccess" : "skills-noticeWarning"}`} role={removeSuccessful ? "status" : "alert"}>
          <span className="skills-noticeIcon" aria-hidden="true">{removeSuccessful ? "✓" : "!"}</span>
          <div className="skills-noticeBody">
            <div>{removeError}</div>
            {undoTransfer && <small className="skills-undoHint">{t("skills.transfer.undoWindow")}</small>}
            {removeDetails && <details><summary>{t("skills.removeDetails")}</summary><pre>{removeDetails}</pre></details>}
          </div>
          {undoTransfer && undoTransfer.cwd === cwd && <ConfigButton size="small" disabled={transferBusy} onClick={() => void undoScopeTransfer()}>{t("skills.transfer.undo")}</ConfigButton>}
          <button className="skills-dismiss" aria-label={t("skills.dismissNotice")} onClick={() => { setRemoveError(null); setRemoveDetails(null); setUndoTransfer(null); }}>×</button>
        </div>}

        {/* Body */}
        <ConfigSplitView>
          <ConfigSidebar>
            <div className="config-list-tools">
              <div className="skills-sidebarContext">
                <span>{t("skills.currentProject")}</span>
                <code title={cwd}>{shortenPath(cwd)}</code>
              </div>
              <ConfigSidebarFilter label={t("skills.filterInstalled")} value={filter} onChange={setFilter} />
            </div>
            <ConfigListFeedback error={saveError?.message} />
            <ConfigSidebarList query={query}>
              {loading && (!preview || !matchingGroups.length) ? (
                <div className="config-sidebar-message">
                   {t("i18n.loading")}
                </div>
              ) : error ? (
                <div className="config-sidebar-message is-error">
                  {error}
                </div>
              ) : !matchingGroups.length ? (
                <div className="config-sidebar-message is-empty">
                   {t(filter.trim() ? "skills.noMatch" : "i18n.noSkills")}
                </div>
              ) : (
                (() => {
                  const renderSkillRow = (skill: Skill) => {
                    const isSelected =
                      !addMode && selected === skill.filePath;
                    const disabled = skill.disableModelInvocation;
                    return (
                      <ConfigSidebarItem
                        key={skill.filePath}
                        active={isSelected}
                        icon="spark"
                        iconName={skill.name}
                        description={skill.description}
                        aria-label={skill.name}
                        actions={
                          <ConfigSwitch
                            checked={!disabled}
                            disabled={bulkBusy}
                            loading={toggling.has(skill.filePath)}
                            label={`${skill.name} · ${t(disabled ? "i18n.hiddenFromPrompt" : "i18n.visibleInPrompt")}`}
                            onChange={() => void toggle(skill)}
                          />
                        }
                        onClick={() => {
                          setSelected(skill.filePath);
                          setInspectSkill(true);
                          setAddMode(false);
                        }}
                      >
                        <ConfigSidebarText className={`is-grow${disabled ? " is-muted" : ""}`}>
                          {skill.name}
                        </ConfigSidebarText>
                        {skill.loaded === false && <span className="skills-shadowBadge">{t("skills.transfer.shadowed")}</span>}
                        {(() => {
                          const key = updateKey(skill);
                          const status = key ? updateStatuses[key] : undefined;
                          if (status?.state !== "update-available") return null;
                          return (
                            <span title={t("i18n.updateAvailable")} className="skill-update-indicator">
                              ↑
                            </span>
                          );
                        })()}
                      </ConfigSidebarItem>
                    );
                  };
                  return matchingGroups.map(
                    ({ scope, all: grpSkills, rows, visible }) => {
                      const grpLabel = scopeLabel(scope, t);
                      const allVisible = visible === grpSkills.length;
                      return (
                        <div key={scope} className="config-sidebar-group">
                          <ConfigSidebarGroupLabel
                            aside={
                              loading ? <span role="status">{t("i18n.loading")}</span> :
                              <ConfigSidebarGroupSwitch
                                enabled={visible}
                                total={grpSkills.length}
                                disabled={bulkBusy || Boolean(filter.trim())}
                                loading={bulkGroup === grpLabel}
                                label={t(allVisible ? "skills.groupSwitchOn" : "skills.groupSwitchOff", { group: grpLabel })}
                                onChange={(enabled) => void setGroupSkills(grpLabel, grpSkills, enabled)}
                              />
                            }
                          >
                            {grpLabel}
                          </ConfigSidebarGroupLabel>
                          {groupStatus?.group === grpLabel && <ConfigSidebarGroupStatus error={groupStatus.error} />}
                          <ConfigListRows items={rows} selectedIndex={rows.findIndex((skill) => skill.filePath === selected)}>
                            {renderSkillRow}
                          </ConfigListRows>
                        </div>
                      );
                    },
                  );
                })()
              )}
            </ConfigSidebarList>
          </ConfigSidebar>

          {/* Right: detail or add panel */}
          <ConfigDetail motionKey={addMode ? "add" : selected ?? ""}>
            <ConfigDetailStack className="is-fill">
              {addMode ? (
              <AddSkillPanel
                cwd={cwd}
                projectResourcesLoaded={projectResourcesLoaded}
                installedPackages={{
                  global: new Set(
                    skills
                      .filter((skill) => skill.install?.scope === "global")
                      .map((skill) => skill.install!.package),
                  ),
                  project: new Set(
                    skills
                      .filter((skill) => skill.install?.scope === "project")
                      .map((skill) => skill.install!.package),
                  ),
                }}
                onInstalled={(nextTrust) => {
                  syncProjectTrust(nextTrust);
                  void loadSkills();
                }}
              />
              ) : loading ? <ConfigEmptyState>{t("i18n.loading")}</ConfigEmptyState> : !inspectSkill ? null : selectedSkill ? (
              <SkillDetail
                key={selectedSkill.filePath}
                skill={selectedSkill}
                cwd={cwd}
                onToggle={toggle}
                toggling={toggling.has(selectedSkill.filePath)}
                saveError={skillErrorFor(saveError, selectedSkill.filePath)}
                saved={savedSkillPath === selectedSkill.filePath}
                updateStatus={
                  updateKey(selectedSkill)
                    ? updateStatuses[updateKey(selectedSkill)!]
                    : undefined
                }
                checkingUpdate={
                  updateKey(selectedSkill)
                    ? checkingUpdates.has(updateKey(selectedSkill)!)
                    : false
                }
                updating={updatingSkill === updateKey(selectedSkill)}
                updateError={skillErrorFor(updateError, updateKey(selectedSkill))}
                onCheckUpdate={() => void checkForUpdates(selectedSkill)}
                onUpdate={() => void updateInstalledSkill(selectedSkill)}
                onRemove={() => void removeSkill(selectedSkill)}
                removing={removing}
                collisions={diagnostics.flatMap((item) => item.collision?.resourceType === "skill" && (item.collision.winnerPath === selectedSkill.filePath || item.collision.loserPath === selectedSkill.filePath) ? [item.collision] : [])}
                projectResourcesLoaded={projectResourcesLoaded}
                transferBusy={transferBusy}
                onTransferBusy={setTransferBusy}
                onTransferApplied={(result) => transferApplied(result, selectedSkill)}
              />
              ) : (
                <ConfigEmptyState>{t("i18n.selectSkill")}</ConfigEmptyState>
              )}
            </ConfigDetailStack>
          </ConfigDetail>
        </ConfigSplitView>

        {/* Footer */}
        <ConfigFooter status={
            Object.values(updateStatuses).filter(
              (status) => status.state === "update-available",
            ).length > 0 ? (
              <span style={{ fontSize: 12, color: "var(--warning)" }}>
                {
                  Object.values(updateStatuses).filter(
                    (status) => status.state === "update-available",
                  ).length
                }{" "}
                {Object.values(updateStatuses).filter(
                  (status) => status.state === "update-available",
                ).length === 1
                   ? t("i18n.update")
                   : t("i18n.updates")}
              </span>
            ) : diagnostics.length > 0 && (
              <ConfigFooterStatus
                tone={diagnostics.some((d) => d.type === "error") ? "error" : "warning"}
                summary={diagnostics.length === 1
                  ? t("plugins.diagnostic")
                  : t("plugins.diagnostics", { count: diagnostics.length })}
                details={diagnostics.map((d) => skillDiagnosticText(d, cwd, t))}
              />
            )}
        >
          {!embedded && <ConfigButton onClick={onClose}>{t("i18n.close")}</ConfigButton>}
          {skills.some((skill) => Boolean(skill.install)) && (
            <ConfigButton variant="secondary" onClick={() => void checkForUpdates()} disabled={checkingAll || updatingSkill !== null || transferBusy || removing}>
              {checkingAll ? t("i18n.checking") : t("i18n.checkUpdates")}
            </ConfigButton>
          )}
        </ConfigFooter>
        {pendingRemoveSkill?.install && (
          <ConfigConfirmDialog
            heading={t("skills.removeConfirmTitle", { name: pendingRemoveSkill.name })}
            body={t("skills.removeConfirm", { name: pendingRemoveSkill.name, scope: scopeLabel(pendingRemoveSkill.install.scope, t), path: pendingRemoveSkill.filePath })}
            cancelLabel={t("i18n.cancel")}
            confirmLabel={t("skills.remove")}
            onCancel={() => setPendingRemoveSkill(null)}
            onConfirm={() => {
              const target = pendingRemoveSkill;
              setPendingRemoveSkill(null);
              void performRemoveSkill(target);
            }}
          />
        )}
    </ConfigPanelShell>
    </div>
  );
}
