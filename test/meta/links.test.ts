// Every link between the documents leads somewhere. Always runs.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '../support/checksums.ts';

const documents = ['README.md', 'CLAUDE.md', ...readdirSync(join(REPO_ROOT, 'docs'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.md')).map((name) => join('docs', name))];

test('links between documents work', () => {
  for (const document of documents) {
    for (const [, target = ''] of readFileSync(join(REPO_ROOT, document), 'utf8').matchAll(/\]\(([^)#]+)/g)) {
      if (!target.startsWith('http')) assert.ok(existsSync(join(REPO_ROOT, dirname(document), target)), `${document} links to ${target}`);
    }
  }
});
