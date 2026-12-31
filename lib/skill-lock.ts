import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { isAbsolute, join, relative, resolve, sep } from "path";
import type { SkillInfo, SkillInstallInfo, SkillInstallScope } from "@/lib/api-types";

interface SkillLockEntry {
  source?: unknown;
  sourceType?: unknown;
  skillPath?: unknown;
  ref?: unknown;
  skillFolderHash?: unknown;
  computedHash?: unknown;
  piWebVersionHash?: unknown;
}

interface SkillLockFile {
  skills?: Record<string, SkillLockEntry>;
}

interface GlobalLockPathOptions {
  homeDir?: string;
  xdgStateHome?: string;
}

interface AnnotateSkillOptions {
  cwd: string;
  agentDir: string;
  homeDir?: string;
  globalLockPath?: string;
  projectLockPath?: string;
}

export function getGlobalSkillsLockPath({
  homeDir = homedir(),
  xdgStateHome = process.env.XDG_STATE_HOME,
}: GlobalLockPathOptions = {}): string {
  return xdgStateHome
    ? join(xdgStateHome, "skills", ".skill-lock.json")
    : join(homeDir, ".agents", ".skill-lock.json");
}

function readSkillLock(path: string): Record<string, SkillLockEntry> {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as SkillLockFile;
    return parsed.skills && typeof parsed.skills === "object" ? parsed.skills : {};
  } catch {
    return {};
  }
}

function isWithin(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// Prefer the exact spelling. The CLI's case-insensitive fallback takes the
// first match in file order, even when several spellings share a key.
function indexSkillLock(entries: Record<string, SkillLockEntry>) {
  const folded = new Map<string, SkillLockEntry>();
  for (const [name, entry] of Object.entries(entries)) {
    const key = name.toLowerCase();
    if (!folded.has(key)) folded.set(key, entry);
  }
  return (name: string) => (Object.hasOwn(entries, name) && entries[name]) || folded.get(name.toLowerCase());
}

function normalizeSource(source: string, sourceType?: string): string {
  if (sourceType !== "github") return source.replace(/\/$/, "");
  return source
    .replace(/^git\+/, "")
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/^git@github\.com:/, "")
    .replace(/\.git$/, "")
    .replace(/\/$/, "");
}

function buildSkillsShUrl(source: string, skillName: string): string | undefined {
  if (!source || source.includes("://") || source.startsWith("git@")) return undefined;
  const sourcePath = source
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  if (!sourcePath) return undefined;
  return `https://skills.sh/${sourcePath}/${encodeURIComponent(skillName)}`;
}

function getInstallInfo(
  lookup: ReturnType<typeof indexSkillLock>,
  skillName: string,
  scope: SkillInstallScope,
): SkillInstallInfo | undefined {
  const entry = lookup(skillName);
  if (!entry || typeof entry.source !== "string" || !entry.source.trim()) return undefined;

  const sourceType = typeof entry.sourceType === "string" ? entry.sourceType : undefined;
  const source = normalizeSource(entry.source.trim(), sourceType);
  if (!source) return undefined;
  const skillPath = typeof entry.skillPath === "string" ? entry.skillPath : undefined;
  const ref = typeof entry.ref === "string" ? entry.ref : undefined;
  const rawVersionHash = (scope === "global" ? entry.skillFolderHash : entry.computedHash) ?? entry.piWebVersionHash;
  const versionHash = typeof rawVersionHash === "string" && rawVersionHash
    ? rawVersionHash
    : undefined;
  const isGitHubSource =
    sourceType === "github" && /^[\w.-]+\/[\w.-]+$/.test(source);
  const hasComparableVersion = scope === "global" || !ref;

  return {
    package: `${source}@${skillName}`,
    scope,
    source,
    sourceType,
    skillsShUrl: sourceType === "local" ? undefined : buildSkillsShUrl(source, skillName),
    ...(skillPath && { skillPath }),
    ...(ref && { ref }),
    ...(versionHash && { versionHash }),
    canCheckForUpdates: Boolean(
      isGitHubSource && skillPath && versionHash && hasComparableVersion && !entry.piWebVersionHash,
    ),
  };
}

export function annotateSkillsWithInstallInfo(
  skills: SkillInfo[],
  {
    cwd,
    agentDir,
    homeDir = homedir(),
    globalLockPath = getGlobalSkillsLockPath({ homeDir }),
    projectLockPath = join(cwd, "skills-lock.json"),
  }: AnnotateSkillOptions,
): SkillInfo[] {
  const globalEntries = indexSkillLock(readSkillLock(globalLockPath));
  const projectEntries = indexSkillLock(readSkillLock(projectLockPath));
  // The skills CLI installs for pi into its own dirs up to 1.5.x and into the
  // Agent Skills dirs (.agents/skills) since 1.7; pi loads both.
  const globalSkillsRoots = [join(agentDir, "skills"), join(homeDir, ".agents", "skills")];
  const projectSkillsRoots = [join(cwd, ".pi", "skills"), join(cwd, ".agents", "skills")];
  const isWithinAny = (path: string, roots: string[]) => roots.some((root) => isWithin(path, root));

  return skills.map((skill) => {
    const inGlobal = isWithinAny(skill.filePath, globalSkillsRoots);
    const inProject = isWithinAny(skill.filePath, projectSkillsRoots);
    const fromGlobal = () => (inGlobal ? getInstallInfo(globalEntries, skill.name, "global") : undefined);
    const fromProject = () => (inProject ? getInstallInfo(projectEntries, skill.name, "project") : undefined);
    const install = skill.sourceInfo?.scope === "project"
      ? (fromProject() ?? fromGlobal())
      : (fromGlobal() ?? fromProject());

    return install && existsSync(skill.filePath) ? { ...skill, install } : skill;
  });
}
