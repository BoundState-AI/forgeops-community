// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M0.4: programs, projects, and the all-roles seed are in place', () => {
  it('models organization-scoped programs and projects', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');

    expect(schema).toMatch(/model\s+Program\b/);
    expect(schema).toMatch(/model\s+Project\b/);
    expect(schema).toContain('@@unique([organizationId, name])');
    expect(schema).toContain('@@unique([organizationId, programId, name])');
  });

  it('creates every person before any role assignment references one', async () => {
    // A single interleaved pass violates the assigned-by foreign key on a
    // fresh database, because assignments name the administrator as their
    // granting person and that person is not first in the role order.
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');
    const personPass = seed.indexOf('prisma.person.upsert');
    const assignmentPass = seed.indexOf('prisma.roleAssignment.upsert');
    const lastPersonLoop = seed.lastIndexOf(
      'for (const definition of INITIAL_ROLE_DEFINITIONS)',
      personPass,
    );
    const assignmentLoop = seed.lastIndexOf(
      'for (const definition of INITIAL_ROLE_DEFINITIONS)',
      assignmentPass,
    );

    expect(personPass).toBeGreaterThan(-1);
    expect(assignmentPass).toBeGreaterThan(personPass);
    expect(assignmentLoop).toBeGreaterThan(lastPersonLoop);
  });

  it('seeds every initial role from the shared synthetic-person catalog', async () => {
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');
    const verify = await readRepositoryFile('apps/api/prisma/verify-seed.ts');

    expect(seed).toContain('SYNTHETIC_ROLE_PEOPLE');
    expect(seed).toContain('INITIAL_ROLE_DEFINITIONS');
    expect(seed).toContain('Synthetic Pilot Project');
    expect(seed).not.toMatch(/ExampleCorp|NASA|customer/i);
    expect(verify).toContain('missing an active person for role');
    expect(verify).toContain('pilot-shaped project');
  });

  it('keeps the named done-when demo in the e2e suite', async () => {
    const e2e = await readRepositoryFile('test/e2e/m0-4-programs.spec.ts');

    expect(e2e).toContain(
      'M0.4: seeded environment demos login → project view for each role with correct visibility',
    );
    expect(e2e).toContain('INITIAL_ROLE_DEFINITIONS');
  });

  it('reads the portfolio only through the policy service', async () => {
    const service = await readRepositoryFile('apps/api/src/programs/programs.service.ts');
    const controller = await readRepositoryFile('apps/api/src/programs/programs.controller.ts');

    expect(service).toContain("action: 'programs.portfolio.read'");
    expect(controller).toContain("@RequireAction('programs.portfolio.read')");
  });
});
