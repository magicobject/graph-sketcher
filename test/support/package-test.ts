import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

export const WORK_PACKAGE_IDS = ['WP1', 'WP2', 'WP3', 'WP4', 'WP5', 'WP6', 'WP7', 'WP8', 'WP9', 'WP10', 'WP11'] as const;
export type WorkPackageId = (typeof WORK_PACKAGE_IDS)[number];

const DELIVERED_FOLDER = join(import.meta.dirname, '..', '..', 'delivered');

/** One file per finished package (delivered/WP1.md), so packages built at the same time never edit the same file. */
export const deliveredIds: readonly string[] = existsSync(DELIVERED_FOLDER)
  ? readdirSync(DELIVERED_FOLDER).filter((name) => /^WP\d+[ab]?\.md$/.test(name)).map((name) => name.slice(0, -3))
  : [];

/** An acceptance test. It is skipped, and shown as skipped, until its package is delivered. */
export function packageTest(id: WorkPackageId, name: string, body: () => void): void {
  test(`${id}: ${name}`, { skip: deliveredIds.includes(id) ? false : `${id} is not delivered yet` }, body);
}
