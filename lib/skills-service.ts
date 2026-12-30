import { DefaultPackageManager, DefaultResourceLoader, SettingsManager, getAgentDir, loadSkills, loadSkillsFromDir } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import path from "node:path";
import type { ProjectTrustStatus, SkillInfo, SkillsResponse } from "@/lib/api-types";
import { invalidateModelsCache } from "@/lib/models-cache";
import { annotateSkillsWithInstallInfo } from "@/lib/skill-lock";
import { getProjectTrustStatus, projectTrustReloadOptions, trustFreshFolderAndWrite } from "@/lib/project-trust";

function isWithinDir(filePath: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(filePath));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function inferShadowedSkillSource(filePath: string, cwd: string, agentDir: string): string {
  const globalRoots = [
    path.join(agentDir, "skills"),
    path.join(homedir(), ".agents", "skills"),
    ...(process.env.HOME ? [path.join(process.env.HOME, ".agents", "skills")] : []),
  ];
  if (globalRoots.some((root) => isWithinDir(filePath, root))) return "user";
  const projectRoots = [path.join(cwd, ".pi", "skills"), path.join(cwd, ".agents", "skills")];
  if (projectRoots.some((root) => isWithinDir(filePath, root))) return "project";
  return "path";
}

/**
 * CLI arguments for `npx skills add` for Pi. Passing `-p` explicitly for project
 * installs overrides any global `scope: global` setting in the user's skills CLI config.
 */
export function buildSkillInstallArgs(pkg: string, scope: "global" | "project"): string[] {
  return ["skills", "add", pkg.trim(), "-y", "--agent", "pi", scope === "global" ? "-g" : "-p"];
}

type PreviewSkills = (skills: SkillInfo[]) => Promise<void>;

async function discoverSkills(cwd: string, agentDir: string, preview?: PreviewSkills) {
  // No extensions run during listing (#1226). Resolve the decision directly
  // instead of doing an extra full discovery for the SDK's pre-trust pass.
  const trust = projectTrustReloadOptions(cwd, agentDir);
  const projectTrusted = trust ? await trust.resolveProjectTrust() : true;
  const settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted });
  const settings = [settingsManager.getGlobalSettings(), settingsManager.getProjectSettings()];
  if (settings.every(s => !s.skills?.length && !s.packages?.length)) {
    // With only auto-discovered files the SDK has already resolved aliases,
    // precedence and ignores. There are no CLI paths or package directories
    // to merge. Avoid canonicalizing each file again in mergePaths().
    const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager });
    const { skills } = await manager.resolve();
    const files = new Map(skills.filter(s => s.enabled).map(s => [s.path, s.metadata]));
    function read(skillPaths: string[]) {
      const result = loadSkills({ cwd, agentDir, skillPaths, includeDefaults: false });
      for (const skill of result.skills) {
        const metadata = files.get(skill.filePath);
        if (metadata) skill.sourceInfo = { path: skill.filePath, ...metadata };
      }
      return result;
    }

    const paths = [...files.keys()];
    if (preview && paths.length > 100) {
      // Use the same ordered paths and parser. The final pass still sees the
      // entire set so aliases, collision diagnostics and winners stay exact.
      const first = read(paths.slice(0, 24)).skills;
      if (first.length) await preview(annotateSkillsWithInstallInfo(first, { cwd, agentDir }));
    }
    return read(paths);
  }

  const loader = new DefaultResourceLoader({
    cwd, agentDir, settingsManager, noExtensions: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
  });
  await loader.reload();
  return loader.getSkills();
}

export async function loadSkillsWithInstallInfo(cwd: string, options: { includeShadowed?: boolean; preview?: PreviewSkills } = {}): Promise<SkillsResponse> {
  const agentDir = getAgentDir();
  const { skills, diagnostics } = await discoverSkills(cwd, agentDir, options.preview);
  const listed = (skills as SkillInfo[]).map((skill) => ({ ...skill, loaded: true }));
  if (options.includeShadowed) {
    // Only inspect paths already reported by the trusted SDK loader. Keep the
    // runtime catalog unchanged; this superset is solely for management.
    const seen = new Set(listed.map(skill => skill.filePath));
    for (const diagnostic of diagnostics) {
      const collision = diagnostic.collision;
      if (collision?.resourceType !== "skill" || seen.has(collision.loserPath)) continue;
      seen.add(collision.loserPath);
      const source = collision.loserSource ?? inferShadowedSkillSource(collision.loserPath, cwd, agentDir);
      const found = loadSkillsFromDir({ dir: path.dirname(collision.loserPath), source }).skills.find((skill) => skill.filePath === collision.loserPath);
      if (found) listed.push({ ...found, loaded: false });
    }
  }
  const projectTrust = getProjectTrustStatus(cwd, agentDir);
  return {
    skills: annotateSkillsWithInstallInfo(listed, { cwd, agentDir }),
    diagnostics,
    projectResourcesLoaded: projectTrust.trusted,
    projectTrust,
  };
}

export type ProjectSkillWriteResult<T> =
  | { ok: true; value: T; trust?: ProjectTrustStatus; trustedFolder: boolean }
  | { ok: false; reason: "project-untrusted"; trust?: ProjectTrustStatus }
  | { ok: false; reason: "trust-unreadable"; error: string }
  | { ok: false; reason: "write-failed"; error: unknown; trust?: ProjectTrustStatus };

function readTrustSafely(cwd: string, agentDir: string): ProjectTrustStatus | undefined {
  try {
    return getProjectTrustStatus(cwd, agentDir);
  } catch {
    return undefined;
  }
}

/**
 * Runs a project-scoped skill write (install or transfer into `<cwd>/.agents/skills`).
 *
 * Creating `.agents/skills` in a fresh folder makes `cwd` require trust on the
 * very next listing; without recording trust for a safe fresh folder, the skill
 * just written would disappear immediately behind Restricted mode. Safe fresh
 * folders are trusted atomically with rollback on failure (`trustFreshFolderAndWrite()`).
 * Broad folders (home, root, containers holding untrusted repos) are never
 * auto-trusted: the write still runs and returns the refreshed trust status so
 * the UI shows the Trust action explicitly.
 */
export async function runProjectSkillWrite<T>(options: {
  cwd: string;
  agentDir?: string;
  knownFolders: Iterable<string>;
  home?: string;
  write: () => Promise<T>;
}): Promise<ProjectSkillWriteResult<T>> {
  const { cwd, knownFolders, home, write } = options;
  const agentDir = options.agentDir ?? getAgentDir();
  const current = getProjectTrustStatus(cwd, agentDir);
  if (!current.trusted) {
    return { ok: false, reason: "project-untrusted", trust: current };
  }

  const isFresh = !current.requiresTrust && current.decision === null && current.decisionError === undefined;
  if (isFresh) {
    const result = await trustFreshFolderAndWrite(cwd, agentDir, write, { knownFolders, home });
    if (result.ok) {
      invalidateModelsCache();
      return { ok: true, value: result.value, trust: result.status, trustedFolder: true };
    }
    if (result.reason === "trust-unreadable") {
      return { ok: false, reason: "trust-unreadable", error: result.error };
    }
    if (result.reason === "write-failed") {
      return { ok: false, reason: "write-failed", error: result.writeError, trust: result.status };
    }
    if (result.reason === "folder-not-fresh") {
      const nextTrust = result.status ?? readTrustSafely(cwd, agentDir);
      if (!nextTrust?.trusted) {
        return { ok: false, reason: "project-untrusted", trust: nextTrust };
      }
    }
    // `trust-too-broad` (e.g. home or a container with nested untrusted repos) or
    // a folder concurrently trusted/containing only a dangling link: never auto-trust,
    // proceed with the write and return the refreshed trust status for the UI.
  }

  try {
    const value = await write();
    return { ok: true, value, trust: readTrustSafely(cwd, agentDir) ?? current, trustedFolder: false };
  } catch (error) {
    return { ok: false, reason: "write-failed", error, trust: readTrustSafely(cwd, agentDir) };
  }
}
