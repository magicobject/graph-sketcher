import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Runs the callback in a new, empty folder under the system temporary folder, and removes that folder afterwards, even if the callback fails. */
export function withTemporaryFolder<Result>(namePrefix: string, callback: (folder: string) => Result): Result {
  const folder = mkdtempSync(join(tmpdir(), namePrefix));
  try {
    return callback(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
