import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { buildSkillInstallArgs, loadSkillsWithInstallInfo, runProjectSkillWrite } = await jiti.import("./skills-service.ts");
const { getProjectTrustStatus } = await jiti.import("./project-trust.ts");

function writeFixtureSkill(dir, name) {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} fixture\n---\nBody\n`);
}

test("management includes shadowed installations while the runtime catalog keeps one winner", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-management-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  const agent = path.join(root, "agent"), cwd = path.join(root, "project");
  process.env.PI_CODING_AGENT_DIR = agent;
  t.after(() => { if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; fs.rmSync(root, { recursive: true, force: true }); });
  const winner = path.join(agent, "skills", "scope-fixture"), loser = path.join(cwd, ".agents", "skills", "scope-fixture");
  for (const dir of [winner, loser]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: scope-fixture\ndescription: Fixture\n---\nBody\n"); }
  fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ skills: [loser] }));
  const runtime = await loadSkillsWithInstallInfo(cwd);
  assert.equal(runtime.skills.filter(skill => skill.name === "scope-fixture").length, 1);
  const management = await loadSkillsWithInstallInfo(cwd, { includeShadowed: true });
  const both = management.skills.filter(skill => skill.name === "scope-fixture");
  assert.equal(both.length, 2);
  assert.equal(both.filter(skill => skill.loaded).length, 1);
  assert.equal(both.find(skill => skill.loaded).filePath, runtime.skills.find(skill => skill.name === "scope-fixture").filePath);
  assert.equal(both.find(skill => skill.loaded === false).filePath, management.diagnostics.find(item => item.collision?.name === "scope-fixture").collision.loserPath);
});

test("buildSkillInstallArgs passes explicit scope flags for both global and project installs", () => {
  assert.deepEqual(buildSkillInstallArgs("owner/repo@demo", "global"), [
    "skills", "add", "owner/repo@demo", "-y", "--agent", "pi", "-g",
  ]);
  assert.deepEqual(buildSkillInstallArgs(" owner/repo@demo ", "project"), [
    "skills", "add", "owner/repo@demo", "-y", "--agent", "pi", "-p",
  ]);
});

test("runProjectSkillWrite trusts a fresh folder atomically so installed project skills load immediately", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skill-fresh-trust-")));
  const previous = process.env.PI_CODING_AGENT_DIR;
  const agent = path.join(root, "agent");
  const freshProject = path.join(root, "fresh");
  const rollbackProject = path.join(root, "rollback");
  const broadContainer = path.join(root, "broad");
  const nestedUntrusted = path.join(broadContainer, "nested-repo");
  const untrustedProject = path.join(root, "untrusted");
  fs.mkdirSync(agent, { recursive: true });
  fs.mkdirSync(freshProject, { recursive: true });
  fs.mkdirSync(rollbackProject, { recursive: true });
  fs.mkdirSync(path.join(nestedUntrusted, ".pi", "extensions"), { recursive: true });
  fs.mkdirSync(path.join(untrustedProject, ".pi", "skills"), { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agent;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });

  // 1. Fresh safe folder: trusted atomically and the newly written skill loads immediately.
  assert.equal(getProjectTrustStatus(freshProject, agent).requiresTrust, false);
  const installed = await runProjectSkillWrite({
    cwd: freshProject,
    agentDir: agent,
    knownFolders: [freshProject],
    write: async () => {
      writeFixtureSkill(path.join(freshProject, ".agents", "skills"), "fresh-project-skill");
      return "installed";
    },
  });
  assert.equal(installed.ok, true);
  assert.equal(installed.trustedFolder, true);
  assert.equal(installed.trust?.requiresTrust, true);
  assert.equal(installed.trust?.trusted, true);
  const listed = await loadSkillsWithInstallInfo(freshProject);
  assert.equal(listed.projectResourcesLoaded, true);
  assert.equal(listed.projectTrust?.trusted, true);
  assert.ok(listed.skills.some((skill) => skill.name === "fresh-project-skill"));

  // 2. Failed write in a fresh folder rolls back trust.
  const failed = await runProjectSkillWrite({
    cwd: rollbackProject,
    agentDir: agent,
    knownFolders: [rollbackProject],
    write: async () => {
      throw new Error("install failed");
    },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, "write-failed");
  assert.equal(getProjectTrustStatus(rollbackProject, agent).decision, null);

  // 3. Broad container holding an untrusted nested project is never auto-trusted,
  //    but returns the refreshed untrusted status so the UI offers the Trust action.
  const broad = await runProjectSkillWrite({
    cwd: broadContainer,
    agentDir: agent,
    knownFolders: [broadContainer],
    write: async () => {
      writeFixtureSkill(path.join(broadContainer, ".agents", "skills"), "container-skill");
      return "installed";
    },
  });
  assert.equal(broad.ok, true);
  assert.equal(broad.trustedFolder, false);
  assert.equal(broad.trust?.requiresTrust, true);
  assert.equal(broad.trust?.trusted, false);
  assert.equal(getProjectTrustStatus(broadContainer, agent).decision, null);
  assert.equal(getProjectTrustStatus(nestedUntrusted, agent).trusted, false);

  // 4. Already-untrusted project is refused before any write runs.
  let ran = false;
  const refused = await runProjectSkillWrite({
    cwd: untrustedProject,
    agentDir: agent,
    knownFolders: [untrustedProject],
    write: async () => {
      ran = true;
      return "nope";
    },
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "project-untrusted");
  assert.equal(ran, false);
});
