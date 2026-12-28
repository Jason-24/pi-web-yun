import type { ChatDropComposer } from "./chat-drop";
import { replaceTextareaRange, setTextareaRange } from "./composer-textarea";

export interface ComposerUpload {
  id: number;
  names: string;
  progress: number | null;
  cancel: () => void;
}

interface PendingUpload extends ComposerUpload {
  draft: string;
  start: number;
  end: number;
  mentions?: string;
}

// A late response must never replace a new selection or take focus back from
// another field. Keep the usual undoable paste when the editor has focus.
function insertMentions(ta: HTMLTextAreaElement, upload: PendingUpload, mentions: string) {
  const { selectionStart, selectionEnd, value } = ta;
  const unchanged = value === upload.draft && selectionStart === upload.start && selectionEnd === upload.end;
  const start = unchanged ? selectionStart : value.length;
  const end = unchanged ? selectionEnd : value.length;
  const text = (start > 0 && !/\s/.test(value[start - 1]) ? " " : "") + mentions;
  const replace = ta.ownerDocument.activeElement === ta ? replaceTextareaRange : setTextareaRange;
  replace(ta, start, end, text);
  if (!unchanged && selectionStart !== value.length) ta.setSelectionRange(selectionStart, selectionEnd);
}

/** Uploads can run in parallel. Commit their paths in paste order, after any IME composition. */
export function createComposerUploads(
  textarea: { readonly current: HTMLTextAreaElement | null },
  composing: { readonly current: boolean },
  render: (rows: ComposerUpload[]) => void,
) {
  let nextId = 0;
  const pending: PendingUpload[] = [];

  function publish() {
    render(pending.map(({ id, names, progress, cancel }) => ({ id, names, progress, cancel })));
  }

  function flush() {
    while (!composing.current && pending[0]?.mentions) {
      const mentions = pending[0].mentions;
      const first = pending[0];
      pending.shift();
      if (textarea.current) insertMentions(textarea.current, first, mentions);
    }
    publish();
  }

  const beginUpload: ChatDropComposer["beginUpload"] = (names) => {
    const controller = new AbortController();
    const ta = textarea.current;
    function remove() {
      const index = pending.indexOf(job);
      if (index < 0) return;
      pending.splice(index, 1);
      flush();
    }
    const job: PendingUpload = {
      id: ++nextId, names, progress: null,
      draft: ta?.value ?? "", start: ta?.selectionStart ?? 0, end: ta?.selectionEnd ?? 0,
      cancel() {
        controller.abort();
        remove();
      },
    };
    pending.push(job);
    publish();
    return {
      signal: controller.signal,
      onProgress(percent) {
        if (controller.signal.aborted || job.progress === percent) return;
        job.progress = percent;
        publish();
      },
      finish(mentions) {
        if (controller.signal.aborted) return;
        if (!mentions) return remove();
        job.mentions = mentions;
        job.progress = 100;
        flush();
      },
    };
  };

  function reset() {
    if (!pending.length) return;
    for (const job of pending.splice(0)) job.cancel();
    render([]);
  }

  return { beginUpload, flush, reset };
}
