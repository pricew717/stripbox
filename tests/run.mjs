import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const cacheRoot = path.join(rootDir, 'node_modules', '.cache');
fs.mkdirSync(cacheRoot, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(cacheRoot, 'stripbox-tests-'));
const outFile = path.join(tmpDir, 'bugs.test.mjs');

try {
  await build({
    entryPoints: [path.join(__dirname, 'bugs.test.ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    plugins: [
      {
        name: 'mock-vite-url-imports',
        setup(b) {
          b.onResolve({ filter: /\?url$/ }, (args) => ({
            path: args.path,
            namespace: 'vite-url-stub',
          }));
          b.onLoad({ filter: /.*/, namespace: 'vite-url-stub' }, () => ({
            contents: 'export default "";',
            loader: 'js',
          }));
        },
      },
    ],
  });

  const res = spawnSync(process.execPath, ['--test', outFile], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  process.exitCode = res.status ?? 1;
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
