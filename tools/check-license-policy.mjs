// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';

// Windows resolves the Corepack/pnpm shim as a batch file. Node cannot execute
// a batch shim directly with `shell: false`, so invoke its command interpreter
// explicitly. Unix keeps the normal executable path and argument vector.
const pnpmInvocation =
  process.platform === 'win32'
    ? {
        command: process.env['ComSpec'] ?? 'cmd.exe',
        args: ['/d', '/s', '/c', 'pnpm.cmd licenses list --json'],
      }
    : { command: 'pnpm', args: ['licenses', 'list', '--json'] };

const result = spawnSync(pnpmInvocation.command, pnpmInvocation.args, {
  encoding: 'utf8',
  // PNPM_HOME also selects pnpm's package store. Preserve the installer's
  // environment: inventing a child-only home makes license lookup miss the
  // installed package indexes in a fresh Corepack/Linux environment.
  env: process.env,
  shell: false,
});

if (result.status !== 0) {
  throw new Error(result.stderr || result.stdout || 'Unable to inspect dependency licenses.');
}

const licenseInventory = JSON.parse(result.stdout);
const prohibited = [];
const copyleftPattern = /(^|[^A-Z])(A?GPL|LGPL)(-|$)/i;

function inspect(value, path = 'inventory') {
  if (typeof value === 'string') {
    if (copyleftPattern.test(value)) {
      prohibited.push(`${path}: ${value}`);
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((entry, index) => inspect(entry, `${path}[${index}]`));
    return;
  }

  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (copyleftPattern.test(key)) {
        prohibited.push(`${path}.${key}`);
      }
      inspect(entry, `${path}.${key}`);
    }
  }
}

inspect(licenseInventory);

if (prohibited.length > 0) {
  throw new Error(
    `Unapproved copyleft dependency detected:\n${[...new Set(prohibited)].join('\n')}`,
  );
}

process.stdout.write('Dependency license policy passed.\n');
