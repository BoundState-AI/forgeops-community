// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';

const commands = [
  // Keep the generated Prisma client aligned with the checked-in schema before
  // migration, seed, or integration code exercises the new field.
  ['db:generate'],
  ['exec', 'prisma', 'migrate', 'deploy'],
  ['db:seed'],
  ['db:verify'],
  ['exec', 'prisma', 'migrate', 'status'],
];

function runPnpm(args) {
  // Corepack exposes pnpm as a .cmd shim on Windows. Node cannot launch that
  // batch shim directly with `shell: false`, so invoke cmd.exe explicitly;
  // the fixed command list above contains no user-controlled shell input.
  const invocation =
    process.platform === 'win32'
      ? {
          command: process.env['ComSpec'] ?? 'cmd.exe',
          args: ['/d', '/s', '/c', `pnpm.cmd ${args.join(' ')}`],
        }
      : { command: 'pnpm', args };

  return spawnSync(invocation.command, invocation.args, {
    env: process.env,
    shell: false,
    stdio: 'inherit',
  });
}

for (const args of commands) {
  const result = runPnpm(args);

  if (result.status !== 0) {
    throw new Error(`Migration verification failed while running: pnpm ${args.join(' ')}`);
  }
}

process.stdout.write('Migration deploy, seed, verification, and status checks passed.\n');
