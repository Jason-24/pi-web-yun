import { NextResponse } from "next/server";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { stripAnsi } from "@/lib/ansi";
import { runNpx } from "@/lib/npx";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { buildSkillInstallArgs, runProjectSkillWrite } from "@/lib/skills-service";

export const dynamic = "force-dynamic";

class SkillInstallOutputError extends Error {
  constructor(message: string) {
    super(message);
  }
}

// POST /api/skills/install  body: { package: string; scope: "global" | "project"; cwd?: string }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  try {
    const { package: pkg, scope, cwd } = await req.json() as { package?: string; scope?: string; cwd?: string };
    if (!pkg?.trim()) return NextResponse.json({ error: "package required" }, { status: 400 });

    const isGlobal = scope !== "project";
    let allowedRoots: Set<string> | undefined;
    if (!isGlobal) {
      if (!cwd) return NextResponse.json({ error: "cwd required for project install" }, { status: 400 });
      allowedRoots = await getAllowedFileRoots();
      if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
        return NextResponse.json({ error: "Access denied" }, { status: 403 });
      }
      if (!getProjectTrustStatus(cwd, getAgentDir()).trusted) {
        return NextResponse.json(
          { error: "Project resources must be trusted before installing project skills" },
          { status: 403 },
        );
      }
    }
    const args = buildSkillInstallArgs(pkg, isGlobal ? "global" : "project");
    const runInstall = async (): Promise<string> => {
      console.log(`[skills/install] running: npx ${args.join(" ")}`);
      const { stdout, stderr } = await runNpx(args, {
        timeout: 60000,
        cwd: !isGlobal && cwd ? cwd : undefined,
      });

      const output = stripAnsi(stdout + stderr);
      const success = /Installation complete|Installed \d+ skill/.test(output);
      if (!success) {
        throw new SkillInstallOutputError(output.slice(-300) || "Install failed");
      }
      return output;
    };

    if (isGlobal) {
      const output = await runInstall();
      return NextResponse.json({ success: true, output });
    }

    const writeResult = await runProjectSkillWrite({
      cwd: cwd!,
      knownFolders: allowedRoots!,
      write: runInstall,
    });
    if (!writeResult.ok) {
      if (writeResult.reason === "project-untrusted") {
        return NextResponse.json(
          {
            error: "Project resources must be trusted before installing project skills",
            ...(writeResult.trust ? { trust: writeResult.trust } : {}),
          },
          { status: 403 },
        );
      }
      if (writeResult.reason === "trust-unreadable") {
        return NextResponse.json({ error: writeResult.error }, { status: 409 });
      }
      throw writeResult.error;
    }

    return NextResponse.json({
      success: true,
      output: writeResult.value,
      ...(writeResult.trust ? { trust: writeResult.trust } : {}),
      ...(writeResult.trustedFolder ? { trustedFolder: true } : {}),
    });
  } catch (e: unknown) {
    if (e instanceof SkillInstallOutputError) {
      return NextResponse.json({ error: e.message }, { status: 500 });
    }
    const err = e as { stdout?: string; stderr?: string; message?: string };
    const output = stripAnsi((err.stdout ?? "") + (err.stderr ?? ""));
    return NextResponse.json({ error: output || (err.message ?? String(e)) }, { status: 500 });
  }
}
