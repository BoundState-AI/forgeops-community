// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const [command, ...argumentsList] = process.argv.slice(2);

if (!command) {
  throw new Error('The Next launcher requires a command.');
}

/**
 * `next` loads the repository .env file for the web server too. Preserve the
 * API-only model credential boundary even when a developer starts this package
 * directly through its normal package scripts.
 */
const nextCli = resolve(import.meta.dirname, '../node_modules/next/dist/bin/next');
const child = spawn(process.execPath, [nextCli, command, ...argumentsList], {
  cwd: process.cwd(),
  env: { ...process.env, OPENAI_API_KEY: '' },
  shell: false,
  stdio: 'inherit',
  windowsHide: true,
});

child.once('error', (error) => {
  throw error;
});
child.once('exit', (code, signal) => {
  if (code === 0) {
    return;
  }

  process.exitCode = 1;
  process.stderr.write(`next ${command} exited with ${code ?? signal}.\n`);
});
