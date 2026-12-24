import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const suites = ['test-phase0.js', 'test-phase3.js', 'test-phase4.js', 'test-phase5.js', 'test-g2.js'];
const failed = [];

console.log(`Running Krikbuzz test suite against ${process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`}\n`);

for (const file of suites) {
  console.log(`=== ${file} ===`);
  try {
    execFileSync(process.execPath, [path.join(dir, file)], {
      stdio: 'inherit',
      env: process.env,
    });
    console.log('');
  } catch {
    failed.push(file);
    console.error(`FAIL  ${file}\n`);
  }
}

if (failed.length > 0) {
  console.error(`Failed suites (${failed.length}/${suites.length}): ${failed.join(', ')}`);
  process.exit(1);
}

console.log(`All ${suites.length} suites passed.`);
