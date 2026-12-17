// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import type { CreateOidcChallengeInput, CreateSessionInput } from './identity.store';
import type { ExternalIdentityClaims } from './identity.types';
import { PrismaIdentityStore } from './prisma-identity.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000020';
const identityId = '0190f000-0000-7000-8000-000000000040';
const sessionId = '0190f000-0000-7000-8000-000000000060';
const now = new Date('2026-07-24T12:00:00.000Z');
const expiresAt = new Date('2026-07-24T13:00:00.000Z');

function identityRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: identityId,
    organizationId,
    personId,
    provider: 'CREDENTIALS',
    subject: 'alex.admin@synthetic.invalid',
    normalizedEmail: 'alex.admin@synthetic.invalid',
    active: true,
    person: {
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      status: 'ACTIVE',
      roleAssignments: [
        {
          role: {
            key: 'DOCUMENT_CONTROLLER_ADMIN',
          },
        },
      ],
    },
    ...overrides,
  };
}

function makePrisma() {
  const authIdentity = {
    findFirst: vi.fn(),
    upsert: vi.fn(),
  };
  const person = {
    findFirst: vi.fn(),
  };
  const authSession = {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  };
  const oidcChallenge = {
    create: vi.fn(),
  };
  const transactionOidcChallenge = {
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  };
  // The session writes and their D-0020 audit event share one transaction, so
  // the transaction client must expose the same delegates the store uses.
  const transactionAuthSession = {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  };
  const transactionActivityEvent = {
    create: vi.fn(),
  };
  // Just-in-time provisioning now writes the identity binding and its audit row
  // in one transaction, so the transaction client exposes authIdentity too.
  const transactionAuthIdentity = {
    upsert: vi.fn(),
  };
  const transaction = {
    oidcChallenge: transactionOidcChallenge,
    authSession: transactionAuthSession,
    activityEvent: transactionActivityEvent,
    authIdentity: transactionAuthIdentity,
  };
  const $transaction = vi.fn(async (operation: (value: typeof transaction) => Promise<unknown>) =>
    operation(transaction),
  );
  const prisma = {
    authIdentity,
    person,
    authSession,
    oidcChallenge,
    $transaction,
  } as unknown as PrismaService;

  return {
    prisma,
    authIdentity,
    person,
    authSession,
    oidcChallenge,
    transactionOidcChallenge,
    transactionAuthSession,
    transactionActivityEvent,
    transactionAuthIdentity,
    $transaction,
  };
}

function makeAudit(): AuditService {
  return new AuditService(
    () => new Date('2026-07-26T12:00:00.000Z'),
    () => '0190f000-0000-7000-8000-0000000000e1',
  );
}

describe('Prisma identity store', () => {
  it('returns only active credential identities with a secret', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());

    database.authIdentity.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(identityRecord({ credential: null }))
      .mockResolvedValueOnce(
        identityRecord({
          credential: {
            passwordHash: 'encoded-hash',
            requiresReset: false,
          },
        }),
      );

    await expect(
      store.findCredentialIdentity(organizationId, 'alex.admin@synthetic.invalid'),
    ).resolves.toBeNull();
    await expect(
      store.findCredentialIdentity(organizationId, 'alex.admin@synthetic.invalid'),
    ).resolves.toBeNull();
    await expect(
      store.findCredentialIdentity(organizationId, 'alex.admin@synthetic.invalid'),
    ).resolves.toEqual({
      identityId,
      organizationId,
      personId,
      provider: 'CREDENTIALS',
      subject: 'alex.admin@synthetic.invalid',
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      passwordHash: 'encoded-hash',
      requiresReset: false,
    });
    expect(database.authIdentity.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId,
          normalizedEmail: 'alex.admin@synthetic.invalid',
          active: true,
        }),
      }),
    );
  });

  it('resolves an existing Entra identity without changing the directory', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());
    database.authIdentity.findFirst.mockResolvedValue(
      identityRecord({
        provider: 'ENTRA_OIDC',
        subject: 'tenant:object',
      }),
    );

    await expect(
      store.resolveExternalIdentity(organizationId, {
        provider: 'ENTRA_OIDC',
        tenantId: 'tenant',
        subject: 'object',
        email: 'alex.admin@synthetic.invalid',
        displayName: 'Ignored Entra Name',
      }),
    ).resolves.toMatchObject({
      identityId,
      provider: 'ENTRA_OIDC',
      subject: 'tenant:object',
      displayName: 'Alex Admin',
    });
    expect(database.person.findFirst).not.toHaveBeenCalled();
    expect(database.transactionAuthIdentity.upsert).not.toHaveBeenCalled();
  });

  it('links Entra only to a pre-provisioned active person', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());
    const claims: ExternalIdentityClaims = {
      provider: 'ENTRA_OIDC',
      tenantId: 'tenant',
      subject: 'object',
      email: 'alex.admin@synthetic.invalid',
      displayName: 'Alex Admin',
    };

    database.authIdentity.findFirst.mockResolvedValue(null);
    database.person.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: personId })
      .mockResolvedValueOnce({ id: personId })
      .mockResolvedValueOnce({ id: personId });
    database.transactionAuthIdentity.upsert
      .mockResolvedValueOnce(
        identityRecord({
          provider: 'ENTRA_OIDC',
          subject: 'tenant:object',
        }),
      )
      .mockResolvedValueOnce(
        identityRecord({
          provider: 'ENTRA_OIDC',
          subject: 'tenant:object',
          active: false,
        }),
      )
      .mockResolvedValueOnce(
        identityRecord({
          provider: 'ENTRA_OIDC',
          subject: 'tenant:object',
          person: {
            displayName: 'Alex Admin',
            email: 'alex.admin@synthetic.invalid',
            status: 'INACTIVE',
            roleAssignments: [],
          },
        }),
      );

    await expect(store.resolveExternalIdentity(organizationId, claims)).resolves.toBeNull();
    await expect(store.resolveExternalIdentity(organizationId, claims)).resolves.toMatchObject({
      provider: 'ENTRA_OIDC',
      subject: 'tenant:object',
    });
    await expect(store.resolveExternalIdentity(organizationId, claims)).resolves.toBeNull();
    await expect(store.resolveExternalIdentity(organizationId, claims)).resolves.toBeNull();
    expect(database.transactionAuthIdentity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_provider_subject: {
            organizationId,
            provider: 'ENTRA_OIDC',
            subject: 'tenant:object',
          },
        },
        create: expect.objectContaining({
          organizationId,
          personId,
          normalizedEmail: claims.email,
        }),
      }),
    );
  });

  it('audit remediation: records the provisioning, in the same transaction as the binding', async () => {
    // JIT provisioning is the only privilege-granting write this module makes:
    // it binds an external subject to a person, and every later sign-in with
    // that subject is then that person. It left no record at all, and ran
    // outside a transaction so a partial failure could leave the binding without
    // one even once the event existed.
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());

    database.authIdentity.findFirst.mockResolvedValue(null);
    database.person.findFirst.mockResolvedValue({
      id: personId,
      status: 'ACTIVE',
      displayName: 'Quinn Quality',
    });
    // Echo back whatever id the store minted, which is what a real create does.
    database.transactionAuthIdentity.upsert.mockImplementation(
      async (args: { create: { id: string } }) => ({
        id: args.create.id,
        organizationId,
        personId,
        provider: 'ENTRA_OIDC',
        subject: 'tenant:object',
        normalizedEmail: 'quinn.quality@synthetic.invalid',
        active: true,
        person: { status: 'ACTIVE', roleAssignments: [] },
      }),
    );

    await store.resolveExternalIdentity(organizationId, {
      provider: 'ENTRA_OIDC',
      subject: 'object',
      email: 'quinn.quality@synthetic.invalid',
      displayName: 'Quinn Quality',
      tenantId: 'tenant',
    });

    // Same delegate as the binding, which is what makes them commit together.
    expect(database.transactionActivityEvent.create).toHaveBeenCalledTimes(1);
    const event = database.transactionActivityEvent.create.mock.calls[0]?.[0] as {
      data: { action: string; objectType: string; actorPersonId: string; details: unknown };
    };
    expect(event.data.action).toBe('identity.provisioned');
    expect(event.data.objectType).toBe('AuthIdentity');
    expect(event.data.actorPersonId).toBe(personId);
    // The binding is identified, and no claim contents or token reach the event.
    expect(JSON.stringify(event.data.details)).not.toContain('quinn.quality');
  });

  it('records nothing when the binding already existed', async () => {
    // The lookup above filters `active: true` and an active person, so an
    // inactive binding for this subject is not found and execution reaches the
    // upsert — where `update: {}` returns the pre-existing row. Two concurrent
    // first logins for one new subject land in the same place. Recording
    // "provisioned" here would claim a binding was created when it was not, and
    // would name the email-matched person as actor even when a different person
    // is bound to that subject — a false entry in a table invariant 2 forbids
    // ever correcting.
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());

    database.authIdentity.findFirst.mockResolvedValue(null);
    database.person.findFirst.mockResolvedValue({
      id: personId,
      status: 'ACTIVE',
      displayName: 'Quinn Quality',
    });
    // A row that already exists: a different id from the one the store minted,
    // and bound to somebody else entirely.
    database.transactionAuthIdentity.upsert.mockResolvedValue({
      id: '0190f000-0000-7000-8000-0000000000ff',
      organizationId,
      personId: '0190f000-0000-7000-8000-0000000000fe',
      provider: 'ENTRA_OIDC',
      subject: 'tenant:object',
      normalizedEmail: 'quinn.quality@synthetic.invalid',
      active: true,
      person: { status: 'ACTIVE', roleAssignments: [] },
    });

    await store.resolveExternalIdentity(organizationId, {
      provider: 'ENTRA_OIDC',
      subject: 'object',
      email: 'quinn.quality@synthetic.invalid',
      displayName: 'Quinn Quality',
      tenantId: 'tenant',
    });

    expect(database.transactionActivityEvent.create).not.toHaveBeenCalled();
  });

  it('persists, resolves, and revokes organization-scoped sessions', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());
    const input: CreateSessionInput = {
      id: sessionId,
      organizationId,
      personId,
      identityId,
      tokenHash: 'token-hash',
      expiresAt,
    };

    await store.createSession(input);
    // D-0020: written through the transaction, never the root client.
    expect(database.transactionAuthSession.create).toHaveBeenCalledWith({
      data: input,
    });
    expect(database.transactionActivityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'identity.session.issued', objectId: input.id }),
      }),
    );

    database.authSession.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: sessionId,
      organizationId,
      personId,
      identityId,
      expiresAt,
      identity: {
        provider: 'CREDENTIALS',
        subject: 'alex.admin@synthetic.invalid',
      },
      person: {
        displayName: 'Alex Admin',
        email: 'alex.admin@synthetic.invalid',
        roleAssignments: [
          {
            role: {
              key: 'DOCUMENT_CONTROLLER_ADMIN',
            },
          },
        ],
      },
    });

    await expect(store.findSession(organizationId, 'missing-hash', now)).resolves.toBeNull();
    await expect(store.findSession(organizationId, 'token-hash', now)).resolves.toEqual({
      identityId,
      organizationId,
      personId,
      provider: 'CREDENTIALS',
      subject: 'alex.admin@synthetic.invalid',
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      sessionId,
      expiresAt,
    });

    database.transactionAuthSession.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    database.transactionAuthSession.findFirst.mockResolvedValue({ personId });

    await expect(store.revokeSession(organizationId, sessionId, now)).resolves.toBe(true);
    await expect(store.revokeSession(organizationId, sessionId, now)).resolves.toBe(false);

    // D-0020: only a real state change earns an event, so the second logout —
    // which revoked nothing — records nothing. The trail counts sessions
    // ended, not buttons pressed.
    const written = database.transactionActivityEvent.create.mock.calls.map(
      (call) => (call as unknown as [{ data: Record<string, unknown> }])[0].data,
    );
    const revocations = written.filter((data) => data['action'] === 'identity.session.revoked');
    expect(revocations).toHaveLength(1);
    expect(revocations[0]).toMatchObject({
      objectId: sessionId,
      actorPersonId: personId,
    });
  });

  it('still records a revocation when the revoked row cannot be read back', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());

    database.transactionAuthSession.updateMany.mockResolvedValue({ count: 1 });
    database.transactionAuthSession.findFirst.mockResolvedValue(null);

    await expect(store.revokeSession(organizationId, sessionId, now)).resolves.toBe(true);

    // The actor is unknown rather than fabricated: an event with a null actor
    // is honest, and losing the revocation entirely would not be.
    expect(database.transactionActivityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'identity.session.revoked',
          actorPersonId: null,
        }),
      }),
    );
  });

  it('persists and atomically consumes one-time OIDC challenges', async () => {
    const database = makePrisma();
    const store = new PrismaIdentityStore(database.prisma, makeAudit());
    const input: CreateOidcChallengeInput = {
      id: '0190f000-0000-7000-8000-000000000070',
      organizationId,
      provider: 'ENTRA_OIDC',
      stateHash: 'state-hash',
      nonce: 'nonce',
      codeVerifier: 'verifier',
      returnTo: '/directory',
      expiresAt,
    };

    await store.createOidcChallenge(input);
    expect(database.oidcChallenge.create).toHaveBeenCalledWith({
      data: input,
    });

    database.transactionOidcChallenge.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValue(input);
    database.transactionOidcChallenge.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(
      store.consumeOidcChallenge(organizationId, 'ENTRA_OIDC', 'state-hash', now),
    ).resolves.toBeNull();
    await expect(
      store.consumeOidcChallenge(organizationId, 'ENTRA_OIDC', 'state-hash', now),
    ).resolves.toBeNull();
    await expect(
      store.consumeOidcChallenge(organizationId, 'ENTRA_OIDC', 'state-hash', now),
    ).resolves.toEqual({
      id: input.id,
      organizationId,
      nonce: input.nonce,
      codeVerifier: input.codeVerifier,
      returnTo: input.returnTo,
      expiresAt,
    });
    expect(database.$transaction).toHaveBeenCalledTimes(3);
  });
});
