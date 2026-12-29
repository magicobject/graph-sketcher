// The fixtures and acceptance tests are the mark scheme. Their checksums are recorded so that a work package cannot
// quietly change an answer to make its own tests pass.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const REPO_ROOT = join(import.meta.dirname, '..', '..');
const PROTECTED_FOLDERS = ['fixtures', 'test/acceptance'] as const;
const PROTECTED_FILES = ['src/core/types.ts', 'src/app/actions.ts', 'test/support/helpers.ts', 'test/support/package-test.ts'] as const;
export const CHECKSUM_FILE = join(REPO_ROOT, 'test', 'support', 'checksums.json');

export function currentChecksums(): Readonly<Record<string, string>> {
  const checksums: Record<string, string> = {};
  const record = (name: string): void => {
    const text = readFileSync(join(REPO_ROOT, name), 'utf8').replaceAll('\r\n', '\n');
    checksums[name] = createHash('sha256').update(text).digest('hex');
  };
  PROTECTED_FILES.forEach(record);
  for (const folder of PROTECTED_FOLDERS) {
    for (const entry of readdirSync(join(REPO_ROOT, folder), { withFileTypes: true })) {
      if (entry.isFile()) record(`${folder}/${entry.name}`);
    }
  }
  return checksums;
}
