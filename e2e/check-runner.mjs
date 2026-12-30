import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

async function bestEffort(action) {
  try { await action(); }
  catch (error) { console.warn(error); }
}

// Capture the live tabs before the context closes, including tabs opened by
// the app. A closed tab or a crashed browser must not hide the original error.
export async function inContext(context, artifacts, check, onFailure) {
  try {
    await context.tracing.start({ screenshots: true, snapshots: true });
    await check();
    await context.tracing.stop();
  } catch (error) {
    await Promise.all(context.pages().map((page, index) => bestEffort(async () => {
      const path = join(artifacts, `failure-${page.viewportSize()?.width ?? "page"}-${index + 1}.png`);
      await page.screenshot({ path, timeout: 5000 });
    })));
    await bestEffort(() => context.tracing.stop({ path: join(artifacts, "trace.zip") }));
    if (onFailure) await bestEffort(onFailure);
    await bestEffort(() => context.close());
    throw error;
  }
  await context.close();
}

// Run in order: some scenarios use the same fixture files. Only independent
// scenarios may continue after a failure. Never re-run a failing assertion.
export function createCheckRunner({ browser, base, artifacts, summaryFile = process.env.GITHUB_STEP_SUMMARY }) {
  const results = [];
  async function run(name, check, options = {}) {
    const dir = join(artifacts, name);
    mkdirSync(dir, { recursive: true });
    const start = Date.now();
    console.log(`RUN: ${name}`);
    const result = { name, status: "passed" };
    try {
      await check({ ...options, browser, base, artifacts: dir });
    } catch (error) {
      result.status = "failed";
      result.error = error?.stack ?? String(error);
      console.error(`FAIL: ${name} (artifacts: ${dir})`, error);
    } finally {
      // Also clean up if a fixture failed during setup, before its own try.
      for (const context of browser.contexts()) {
        try { await context.close(); }
        catch (error) {
          result.status = "failed";
          result.error ??= error?.stack ?? String(error);
          console.error(`FAIL: ${name} context cleanup`, error);
        }
      }
      result.durationMs = Date.now() - start;
      results.push(result);
      writeFileSync(join(artifacts, "results.json"), JSON.stringify(results, null, 2) + "\n");
    }
    if (!browser.isConnected()) throw new Error(`Browser disconnected during ${name}`);
  }

  function page(name, viewport, check) {
    return run(`${name}-${viewport.width}`, async ({ artifacts: dir }) => {
      const context = await browser.newContext({ viewport, locale: "en-US" });
      await inContext(context, dir, async () => {
        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", event => { if (event.type() === "error") errors.push(event.text()); });
        page.on("response", response => {
          if (response.url().startsWith(base) && response.status() >= 500) errors.push(`${response.status()} ${response.url()}`);
        });
        await check(page, dir);
        assert.deepEqual(errors, [], `Browser errors in ${name} at width ${viewport.width}`);
      });
    });
  }

  function finish() {
    const failed = results.filter(result => result.status === "failed");
    const summary = `${results.length - failed.length}/${results.length} E2E scenarios passed`;
    console.log(summary);
    if (summaryFile) {
      const rows = results.map(({ name, status, durationMs }) => `| ${name} | ${status} | ${(durationMs / 1000).toFixed(1)}s |`);
      appendFileSync(summaryFile, `## ${summary}\n\n| Scenario | Result | Time |\n|---|---|---:|\n${rows.join("\n")}\n`);
    }
    if (failed.length) throw new Error(`Failed E2E scenarios: ${failed.map(result => result.name).join(", ")}`);
  }

  return { run, page, finish };
}
