import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { attachFilesToChat, dropIntoChat, uploadDroppedItems } = await jiti.import("../lib/chat-drop.ts");
const { createComposerUploads } = await jiti.import("../lib/composer-uploads.ts");

const photo = new File(["x"], "photo.png", { type: "image/png" });
const report = new File(["x"], "report.pdf", { type: "application/pdf" });
const log = new File(["x"], "server.log", { type: "" });

/** Runs ChatWindow's real drop path, as the composer's attach button or a drop does. */
async function drop(items, { cwd = "/project", response } = {}) {
  const calls = { images: [], uploads: [], mentions: [], notices: [], refreshed: 0 };
  const target = {
    cwd,
    composerRef: {
      current: {
        addImages: (images) => calls.images.push(...images),
        beginUpload: () => ({
          signal: new AbortController().signal,
          onProgress() {},
          finish: (text) => { if (text) calls.mentions.push(text); },
        }),
      },
    },
    addNotice: (notice) => calls.notices.push([notice.type, notice.message]),
    t: (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
    onFilesUploaded: () => { calls.refreshed += 1; },
    upload: async (target, uploads, strategy) => {
      calls.uploads.push([target, uploads.map((item) => item.path), strategy]);
      return response;
    },
  };
  if (items.every((item) => item instanceof File)) attachFilesToChat(items, target);
  else dropIntoChat(items, target);
  await new Promise((resolve) => setImmediate(resolve));
  return calls;
}

/** Picks files with the composer's attach button. */
const attach = (files, options) => drop(files, options);

function composer() {
  const ta = {
    value: "", selectionStart: 0, selectionEnd: 0,
    ownerDocument: { activeElement: null },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    setRangeText(text, start, end) {
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.setSelectionRange(start + text.length, start + text.length);
    },
    dispatchEvent() {},
  };
  const composing = { current: false };
  let rows = [];
  const queue = createComposerUploads({ current: ta }, composing, (next) => { rows = next; });
  const notices = [];
  const target = {
    cwd: "/project", composerRef: { current: queue },
    t: (key) => key, addNotice: ({ message }) => notices.push(message),
  };
  const upload = (file, send) => uploadDroppedItems([{ kind: "file", file }], { ...target, upload: send });
  return { ta, composing, queue, upload, notices, rows: () => rows };
}

test("consecutive pastes keep their order without replacing later edits or interrupting composition", async () => {
  const { ta, composing, queue, rows, upload } = composer();
  const first = Promise.withResolvers();
  const slow = upload(report, (_, items, strategy, progress) => {
    progress(38);
    return first.promise;
  });
  await upload(log, async () => ({ status: 200, data: { uploaded: [log.name] } }));
  assert.equal(rows()[0].progress, 38);
  assert.equal(rows()[0].names, report.name);
  assert.equal(ta.value, "");
  ta.value = "分析日志";
  ta.setSelectionRange(2, 4);
  composing.current = true;
  first.resolve({ status: 200, data: { uploaded: [report.name] } });
  await slow;
  assert.equal(ta.value, "分析日志");
  composing.current = false;
  queue.flush();
  assert.equal(ta.value, "分析日志 report.pdf server.log ");
  assert.deepEqual([ta.selectionStart, ta.selectionEnd], [2, 4]);
  assert.deepEqual(rows(), []);
});

test("cancelling or switching drafts releases pending uploads and ignores late responses", async () => {
  for (const reset of [false, true]) {
    const { ta, queue, rows, upload, notices } = composer();
    const response = Promise.withResolvers();
    let signal;
    const request = upload(report, (_, items, strategy, progress, abort) => {
      signal = abort;
      return response.promise;
    });
    await new Promise(resolve => setImmediate(resolve));
    if (reset) queue.reset();
    else rows()[0].cancel();
    assert.equal(signal.aborted, true);
    assert.deepEqual(rows(), []);
    response.resolve({ status: 200, data: { uploaded: [report.name] } });
    await request;
    assert.equal(ta.value, "");
    assert.deepEqual(notices, []);
  }
});

test("a failed upload releases the draft and never inserts the failed filename", async () => {
  const { ta, upload, rows, notices } = composer();
  ta.value = "draft";
  await upload(report, async () => { throw new Error("offline"); });
  assert.equal(ta.value, "draft");
  assert.deepEqual(rows(), []);
  assert.deepEqual(notices, ["chat.dropFailed"]);
});

function folder(name, children) {
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader() {
      const entries = Object.entries(children).map(([childName, value]) => (
        value instanceof File
          ? { name: childName, isFile: true, isDirectory: false, file: (resolve) => resolve(value) }
          : folder(childName, value)
      ));
      return { readEntries: (resolve) => resolve(entries.splice(0, entries.length)) };
    },
  };
}

test("the attach button sends picked files down the chat drop path (#1101)", async () => {
  const mixed = await attach([photo, report, log], {
    response: { status: 207, data: { uploaded: ["report.pdf"], skipped: ["server.log"] } },
  });
  // Images attach to the prompt; the rest are uploaded like a drop: never replacing a file, then mentioned.
  assert.deepEqual(mixed.images, [photo]);
  assert.deepEqual(mixed.uploads, [["/project", ["report.pdf", "server.log"], "skip"]]);
  assert.deepEqual(mixed.mentions, ["report.pdf server.log "]);
  assert.deepEqual(mixed.notices, [
    ["success", 'chat.dropUploaded {"count":1}'],
    ["warning", 'chat.dropAlreadyExists {"names":"server.log"}'],
  ]);
  assert.equal(mixed.refreshed, 1);

  const imagesOnly = await attach([photo]);
  assert.deepEqual(imagesOnly.images, [photo]);
  assert.deepEqual(imagesOnly.uploads, []);
  assert.deepEqual(imagesOnly.notices, []);
});

test("without a working directory, picked files behave like a drop there (#1101)", async () => {
  const calls = await attach([photo, report], { cwd: null });
  assert.deepEqual(calls.images, [photo]);
  assert.deepEqual(calls.uploads, []);
  assert.deepEqual(calls.notices, [["warning", "chat.dropNeedsCwd"]]);
});

test("a dropped folder uploads with its subfolders and is mentioned once (#1786)", async () => {
  const entry = folder("data", { "a.csv": report, sub: { "b.csv": log }, ".DS_Store": log, "photo.png": photo });
  const calls = await drop([{ kind: "folder", name: "data", entry }, { kind: "file", file: photo }], {
    response: { status: 200, data: { uploaded: ["data/a.csv", "data/sub/b.csv", "data/photo.png"], skipped: [] } },
  });
  // A top-level image still attaches; one inside the folder is part of the folder.
  assert.deepEqual(calls.images, [photo]);
  assert.deepEqual(calls.uploads, [["/project", ["data/a.csv", "data/sub/b.csv", "data/photo.png"], "skip"]]);
  assert.deepEqual(calls.mentions, ["data/ "]);
});

test("a drop over the upload limit is refused before anything is sent (#1786)", async () => {
  const big = new File([new Uint8Array(60 * 1024 * 1024)], "big.bin");
  const other = new File([new Uint8Array(41 * 1024 * 1024)], "other.bin");
  const calls = await drop([{ kind: "folder", name: "data", entry: folder("data", { "big.bin": big, "other.bin": other }) }]);
  assert.deepEqual(calls.uploads, []);
  assert.deepEqual(calls.notices, [["error", 'files.uploadTooLarge {"size":"101 MiB","limit":"100 MiB"}']]);
});
