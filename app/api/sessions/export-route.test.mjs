import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { promisify } from "node:util";
import { createJiti } from "jiti";

// Record any child process started the way `pi --export` used to be, so the
// "without starting a process" test can assert none was (upstream #2311).
const started = [];
const execFileAsync = promisify(childProcess.execFile);
childProcess.execFile = Object.assign(() => {}, {
  [promisify.custom]: (file, args, options) => { started.push(args); return execFileAsync(file, args, options); },
});
syncBuiltinESMExports();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true });
const { GET } = await jiti.import("./[id]/export/route.ts");
const { cacheSessionPath, invalidateSessionPathCache } = await jiti.import("../../../lib/session-reader.ts");

test("current SDK exports download as HTML, including deep sessions and Unicode filenames", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-web-export-test-"));
  const id = randomUUID();
  const file = join(dir, "历史会话.jsonl");
  t.after(async () => {
    invalidateSessionPathCache(id);
    await rm(dir, { recursive: true, force: true });
  });
  const timestamp = "2026-11-09T00:00:00Z";
  const entries = Array.from({ length: 6000 }, (_, index) => ({
    type: "message", id: `entry-${index}`, parentId: index ? `entry-${index - 1}` : null, timestamp,
    message: { role: "user", content: `历史记录 ${index}`, timestamp: Date.parse(timestamp) },
  }));
  const original = [{ type: "session", version: 3, id, timestamp, cwd: dir }, ...entries].map(JSON.stringify).join("\n") + "\n";
  await writeFile(file, original);
  cacheSessionPath(id, file);

  for (const inline of [false, true]) {
    const response = await GET(new Request(`http://localhost/api/sessions/${id}/export${inline ? "?inline=1" : ""}`), { params: Promise.resolve({ id }) });
    assert.equal(response.status, 200, await response.clone().text().then(text => text.slice(0, 200)));
    assert.equal(response.headers.get("Content-Type"), "text/html; charset=utf-8");
    const disposition = response.headers.get("Content-Disposition");
    assert.ok(disposition.startsWith(inline ? "inline;" : "attachment;"));
    assert.ok(disposition.includes(`filename*=UTF-8''${encodeURIComponent("pi-session-历史会话.html")}`));
    assert.equal(response.headers.get("X-Frame-Options"), "DENY");
    const html = await response.text();
    assert.match(html, /<!DOCTYPE html>/i);
    const encoded = html.match(/<script[^>]*id="session-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(encoded, "The export embeds its session data");
    const data = JSON.parse(Buffer.from(encoded.trim(), "base64").toString("utf8"));
    assert.equal(data.header.id, id);
    assert.equal(data.entries.length, entries.length);
    assert.equal(data.entries.at(-1).message.content, "历史记录 5999");
  }
  assert.equal(await readFile(file, "utf8"), original, "Export must not change the session file");
});

// Upstream #2311: the route exports in-process via the SDK's exportFromFile,
// never by spawning the pi CLI. A 5 MB message must still round-trip.
test("a session is exported without starting a process", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pi-web-export-noproc-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  started.length = 0;

  async function exported(content) {
    const id = randomUUID();
    const file = join(dir, `${id}.jsonl`);
    const at = "2026-12-01T00:00:00.000Z";
    await writeFile(file, [
      { type: "session", version: 3, id, timestamp: at, cwd: dir },
      { type: "message", id: "00000001", parentId: null, timestamp: at, message: { role: "user", content, timestamp: 1 } },
    ].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    cacheSessionPath(id, file);
    t.after(() => invalidateSessionPathCache(id));
    const response = await GET(new Request(`http://localhost/api/sessions/${id}/export`), { params: Promise.resolve({ id }) });
    const html = await response.text();
    assert.equal(response.status, 200, html.slice(0, 500));
    const encoded = html.match(/<script[^>]*id="session-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    return { id, data: JSON.parse(Buffer.from(encoded.trim(), "base64").toString("utf8")) };
  }

  const short = await exported("hello export");
  assert.equal(short.data.header.id, short.id);
  assert.equal(short.data.entries[0].message.content, "hello export");

  const long = await exported("x".repeat(5 * 1024 * 1024));
  assert.equal(long.data.entries[0].message.content.length, 5 * 1024 * 1024);
  assert.deepEqual(started, []);
});

const source = await readFile(new URL("./[id]/export/route.ts", import.meta.url), "utf8");

test("session export uses a private per-request temp directory", () => {
  assert.match(source, /mkdtempSync\(join\(tmpdir\(\), "pi-web-export-"\)\)/);
  assert.doesNotMatch(source, /join\(tmpdir\(\), "pi-web-export"\)/);
  assert.match(source, /rmSync\(tempDir, \{ recursive: true, force: true \}\)/);
});
