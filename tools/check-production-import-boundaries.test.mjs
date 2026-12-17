// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  checkProductionImports,
  isForbiddenImportTarget,
  isProductionModule,
  staticModuleSpecifiers,
} from './check-production-import-boundaries.mjs';

const temporaryRoots = [];

function temporaryRepository(files) {
  const root = mkdtempSync(resolve(tmpdir(), 'forgeops-production-imports-'));
  temporaryRoots.push(root);
  for (const [relativePath, source] of Object.entries(files)) {
    const absolutePath = resolve(root, relativePath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, source, 'utf8');
  }
  return root;
}

afterEach(() => {
  while (temporaryRoots.length > 0) {
    const root = temporaryRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('production module classification', () => {
  it('includes deployable app and package modules', () => {
    assert.equal(isProductionModule('apps/api/src/work/work.service.ts'), true);
    assert.equal(isProductionModule('apps\\api\\src\\work\\work.service.ts'), true);
    assert.equal(isProductionModule('apps/api/src/tools/tool-registry.ts'), true);
    assert.equal(isProductionModule('apps/web/app/work/page.tsx'), true);
    assert.equal(isProductionModule('packages/shared/src/index.ts'), true);
  });

  it('excludes tests, fixtures, seeds, Prisma scripts, and generated output', () => {
    assert.equal(isProductionModule('apps/api/src/work/work.service.spec.ts'), false);
    assert.equal(isProductionModule('apps/api/src/work/demo-fixture.ts'), false);
    assert.equal(isProductionModule('apps/api/src/work/demo-seed.ts'), false);
    assert.equal(isProductionModule('apps/api/prisma/seed.ts'), false);
    assert.equal(isProductionModule('apps/web/tools/run-next.mjs'), false);
    assert.equal(isProductionModule('packages/shared/generated/client.ts'), false);
  });
});

describe('static dependency extraction', () => {
  it('finds imports, re-exports, dynamic imports, and require calls without reading comments', () => {
    const source = [
      "import { example } from './example-fixture';",
      "export * from './demo-seed';",
      "const deferred = import('./lazy-fixtures');",
      "const legacy = require('./legacy.test');",
      "// import './comment-fixture';",
    ].join('\n');

    assert.deepEqual(
      staticModuleSpecifiers(source).map(({ specifier }) => specifier),
      ['./example-fixture', './demo-seed', './lazy-fixtures', './legacy.test'],
    );
  });

  it('recognizes forbidden target naming without matching ordinary words', () => {
    assert.equal(isForbiddenImportTarget('./synthetic-fixtures'), true);
    assert.equal(isForbiddenImportTarget('../process/cs3-seed'), true);
    assert.equal(isForbiddenImportTarget('../test/helpers'), true);
    assert.equal(isForbiddenImportTarget('./test-result-review'), false);
    assert.equal(isForbiddenImportTarget('./seedling-status'), false);
  });
});

describe('repository production-import gate', () => {
  it('reports every forbidden dependency imported by production code', () => {
    const root = temporaryRepository({
      'apps/api/src/work/work.service.ts': [
        "import { fixture } from './work-fixture';",
        "export { seed } from './work-seed';",
      ].join('\n'),
      'apps/api/src/work/work-fixture.ts': "import { seed } from './work-seed';",
      'apps/api/src/work/work-seed.ts': 'export const seed = true;',
    });

    assert.deepEqual(checkProductionImports(root), [
      {
        sourcePath: 'apps/api/src/work/work.service.ts',
        line: 1,
        specifier: './work-fixture',
      },
      {
        sourcePath: 'apps/api/src/work/work.service.ts',
        line: 2,
        specifier: './work-seed',
      },
    ]);
  });

  it('allows test-only fixture imports and ordinary production dependencies', () => {
    const root = temporaryRepository({
      'apps/web/app/work/page.tsx': "import { view } from './work-view';",
      'apps/web/app/work/work-view.ts': 'export const view = true;',
      'apps/web/app/work/work-view.spec.ts': "import { fixture } from './work-fixture';",
      'apps/web/app/work/work-fixture.ts': 'export const fixture = true;',
    });

    assert.deepEqual(checkProductionImports(root), []);
  });
});
