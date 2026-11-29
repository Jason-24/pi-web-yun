export interface ChangedFileNavigation {
  index: number;
  total: number;
  prev: string | null;
  next: string | null;
}

function normalizePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
}

/**
 * Resolves the previous and next changed files around `currentFilePath` in a
 * git status list. Returns null when fewer than two files are changed or the
 * current file is not part of the changed set.
 */
export function getChangedFileNavigation(
  files: readonly { filePath: string }[],
  currentFilePath: string,
): ChangedFileNavigation | null {
  if (files.length < 2) return null;
  let index = files.findIndex((item) => item.filePath === currentFilePath);
  if (index === -1) {
    const target = normalizePath(currentFilePath);
    index = files.findIndex((item) => normalizePath(item.filePath) === target);
  }
  if (index === -1) return null;
  return {
    index,
    total: files.length,
    prev: index > 0 ? files[index - 1].filePath : null,
    next: index < files.length - 1 ? files[index + 1].filePath : null,
  };
}
