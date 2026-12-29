import { writeFileSync } from 'node:fs';
import { CHECKSUM_FILE, currentChecksums } from './checksums.ts';

writeFileSync(CHECKSUM_FILE, `${JSON.stringify(currentChecksums(), null, 2)}\n`);
