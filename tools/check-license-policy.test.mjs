// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mock, test } from 'node:test';

let invocation = 0;

async function inspect(home, result) {
  const previousHome = process.env['PNPM_HOME'];
  if (home === undefined) delete process.env['PNPM_HOME'];
  else process.env['PNPM_HOME'] = home;
  const child = mock.method(childProcess, 'spawnSync', (_command, _args, options) => {
    assert.equal(options.env['PNPM_HOME'], home);
    assert.equal(options.shell, false);
    return result;
  });
  syncBuiltinESMExports();
  try {
    await import(new URL(`./check-license-policy.mjs?test=${++invocation}`, import.meta.url));
    assert.equal(child.mock.callCount(), 1);
  } finally {
    child.mock.restore();
    syncBuiltinESMExports();
    if (previousHome === undefined) delete process.env['PNPM_HOME'];
    else process.env['PNPM_HOME'] = previousHome;
  }
}

test('license inspection preserves an unset installer PNPM_HOME', async () => {
  await inspect(undefined, { status: 0, stdout: JSON.stringify({ MIT: [] }) });
});

test('license inspection preserves an explicitly configured installer PNPM_HOME', async () => {
  await inspect('/synthetic/installer-pnpm', {
    status: 0,
    stdout: JSON.stringify({ 'Apache-2.0': [] }),
  });
});

test('license inspection still refuses prohibited copyleft', async () => {
  await assert.rejects(
    inspect(undefined, { status: 0, stdout: JSON.stringify({ 'GPL-3.0': [] }) }),
    /Unapproved copyleft dependency detected/,
  );
});

test('license inspection still refuses a failed dependency lookup', async () => {
  await assert.rejects(
    inspect(undefined, { status: 1, stderr: 'Synthetic license lookup failure.' }),
    /Synthetic license lookup failure/,
  );
});

test('license inspection still refuses malformed inventory', async () => {
  await assert.rejects(inspect(undefined, { status: 0, stdout: '{invalid' }), SyntaxError);
});
