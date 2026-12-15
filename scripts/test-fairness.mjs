#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-run-circuit-fairness-'));
const bundle = path.join(temporaryDirectory, 'test-circuit-fairness.cjs');
const esbuild = path.join(root, 'node_modules', '.bin', 'esbuild');

try {
  const build = spawnSync(esbuild, [
    path.join(root, 'scripts', 'test-circuit-fairness.ts'),
    '--bundle',
    '--platform=node',
    '--format=cjs',
    `--outfile=${bundle}`,
  ], { cwd: root, stdio: 'inherit' });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error(`Fairness test bundle failed with exit code ${build.status ?? 'unknown'}.`);

  const test = spawnSync(process.execPath, [bundle], { cwd: root, stdio: 'inherit' });
  if (test.error) throw test.error;
  if (test.status !== 0) throw new Error(`Circuit fairness test failed with exit code ${test.status ?? 'unknown'}.`);
} finally {
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
}
