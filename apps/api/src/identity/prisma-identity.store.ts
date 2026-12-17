// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { AuthProviderKindSchema, RoleKeySchema, type RoleKey } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infrastructure/database/prisma.service';
import type { CreateOidcChallengeInput, CreateSessionInput, IdentityStore } from './identity.store';
import type {
  ExternalIdentityClaims,
  StoredCredentialIdentity,
  StoredIdentity,
  StoredOidcChallenge,
  StoredSession,
} from './identity.types';

type IdentityPrisma = Pick<
  PrismaService,
  '$transaction' | 'authIdentity' | 'authSession' | 'oidcChallenge' | 'person'
>;

interface PersonWithRoles {
  displayName: string;
  email: string;
  roleAssignments: Array<{
    role: {
      key: string;
    };
  }>;
}

interface IdentityWithPerson {
  id: string;
  organizationId: string;
  personId: string;
  provider: string;
  subject: string;
  person: PersonWithRoles;
}

function roleKeys(person: PersonWithRoles): RoleKey[] {
  return RoleKeySchema.array().parse(person.roleAssignments.map(({ role }) => role.key));
}

function toStoredIdentity(identity: IdentityWithPerson): StoredIdentity {
  return {
    identityId: identity.id,
    organizationId: identity.organizationId,
    personId: identity.personId,
    provider: AuthProviderKindSchema.parse(identity.provider),
    subject: identity.subject,
    displayName: identity.person.displayName,
    email: identity.person.email,
    roleKeys: roleKeys(identity.person),
  };
}

const activePersonWithRoles = (organizationId: string) =>
  ({
    include: {
      roleAssignments: {
        where: {
          organizationId,
          role: {
            active: true,
          },
        },
        include: {
          role: true,
        },
      },
    },
  }) as const;

@Injectable()
export class PrismaIdentityStore implements IdentityStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: IdentityPrisma,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async findCredentialIdentity(
    organizationId: string,
    normalizedEmail: string,
  ): Promise<StoredCredentialIdentity | null> {
    const identity = await this.prisma.authIdentity.findFirst({
      where: {
        organizationId,
        provider: 'CREDENTIALS',
        subject: normalizedEmail,
        normalizedEmail,
        active: true,
        person: {
          organizationId,
          status: 'ACTIVE',
        },
      },
      include: {
        credential: true,
        person: activePersonWithRoles(organizationId),
      },
    });

    if (!identity?.credential) {
      return null;
    }

    return {
      ...toStoredIdentity(identity),
      passwordHash: identity.credential.passwordHash,
      requiresReset: identity.credential.requiresReset,
    };
  }

  async resolveExternalIdentity(
    organizationId: string,
    claims: ExternalIdentityClaims,
  ): Promise<StoredIdentity | null> {
    const providerSubject = `${claims.tenantId}:${claims.subject}`;
    const existing = await this.prisma.authIdentity.findFirst({
      where: {
        organizationId,
        provider: 'ENTRA_OIDC',
        subject: providerSubject,
        active: true,
        person: {
          organizationId,
          status: 'ACTIVE',
        },
      },
      include: {
        person: activePersonWithRoles(organizationId),
      },
    });

    if (existing) {
      return toStoredIdentity(existing);
    }

    const person = await this.prisma.person.findFirst({
      where: {
        organizationId,
        normalizedEmail: claims.email,
        status: 'ACTIVE',
      },
    });

    if (!person) {
      return null;
    }

    // Just-in-time provisioning is the only privilege-granting write this module
    // makes: it binds an external subject to a person, and every future sign-in
    // with that subject is then that person. It happened with no ActivityEvent
    // and outside any transaction, so the moment a durable identity binding came
    // into existence left no record at all — and a partial failure could leave
    // the binding without one even once the event was added.
    //
    // Same shape as D-0020's session rule: the binding and its record commit or
    // roll back together.
    // The id is minted here, not inside the upsert, so the transaction can tell
    // whether it created the binding or merely found one.
    //
    // The lookup above filters `active: true` and an active person, so an
    // *inactive* binding for this subject is not found and execution reaches
    // here — where `update: {}` returns the pre-existing row. Two concurrent
    // first logins for the same new subject reach the same place. Recording
    // "provisioned" unconditionally would therefore claim a binding was created
    // when it was not, and would name the email-matched person as actor even
    // when a different person is bound to that subject: a false attribution in a
    // table invariant 2 forbids ever correcting.
    const bindingId = uuidv7();

    const identity = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.authIdentity.upsert({
        where: {
          organizationId_provider_subject: {
            organizationId,
            provider: 'ENTRA_OIDC',
            subject: providerSubject,
          },
        },
        create: {
          id: bindingId,
          organizationId,
          personId: person.id,
          provider: 'ENTRA_OIDC',
          subject: providerSubject,
          normalizedEmail: claims.email,
          active: true,
        },
        update: {},
        include: {
          person: activePersonWithRoles(organizationId),
        },
      });

      // Only the transaction that actually created the binding records one.
      if (created.id !== bindingId) {
        return created;
      }

      await this.audit.record(transaction, {
        organizationId,
        // The subject authenticated as this person, so the person is the actor.
        actorPersonId: person.id,
        actorSessionId: null,
        action: 'identity.provisioned',
        objectType: 'AuthIdentity',
        objectId: created.id,
        summary: `An external identity was provisioned for ${person.displayName}.`,
        // The provider and subject identify the binding; no claim contents, and
        // never a token.
        details: { provider: 'ENTRA_OIDC', subject: providerSubject },
      });

      return created;
    });

    return identity.active && identity.person.status === 'ACTIVE'
      ? toStoredIdentity(identity)
      : null;
  }

  /**
   * D-0020: the session row and its ActivityEvent commit or roll back
   * together, so a session can never exist without a record of who it was
   * issued to. The token itself never reaches the event.
   */
  async createSession(input: CreateSessionInput): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.authSession.create({
        data: input,
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.personId,
        actorSessionId: input.id,
        action: 'identity.session.issued',
        objectType: 'AuthSession',
        objectId: input.id,
        summary: 'A session was issued.',
        details: {
          identityId: input.identityId,
          expiresAt: input.expiresAt.toISOString(),
        },
      });
    });
  }

  async findSession(
    organizationId: string,
    tokenHash: string,
    now: Date,
  ): Promise<StoredSession | null> {
    const session = await this.prisma.authSession.findFirst({
      where: {
        organizationId,
        tokenHash,
        revokedAt: null,
        expiresAt: {
          gt: now,
        },
        identity: {
          organizationId,
          active: true,
        },
        person: {
          organizationId,
          status: 'ACTIVE',
        },
      },
      include: {
        identity: true,
        person: activePersonWithRoles(organizationId),
      },
    });

    if (!session) {
      return null;
    }

    return {
      identityId: session.identityId,
      organizationId: session.organizationId,
      personId: session.personId,
      provider: AuthProviderKindSchema.parse(session.identity.provider),
      subject: session.identity.subject,
      displayName: session.person.displayName,
      email: session.person.email,
      roleKeys: roleKeys(session.person),
      sessionId: session.id,
      expiresAt: session.expiresAt,
    };
  }

  /**
   * D-0020: revocation and its ActivityEvent commit together. A repeated
   * logout revokes nothing and records nothing — only a state change earns an
   * event, so the trail counts sessions ended rather than buttons pressed.
   */
  async revokeSession(
    organizationId: string,
    sessionId: string,
    revokedAt: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.authSession.updateMany({
        where: {
          id: sessionId,
          organizationId,
          revokedAt: null,
        },
        data: {
          revokedAt,
        },
      });

      if (result.count !== 1) {
        return false;
      }

      const session = await transaction.authSession.findFirst({
        where: { id: sessionId, organizationId },
        select: { personId: true },
      });

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: session?.personId ?? null,
        actorSessionId: sessionId,
        action: 'identity.session.revoked',
        objectType: 'AuthSession',
        objectId: sessionId,
        summary: 'A session was revoked.',
        details: { revokedAt: revokedAt.toISOString() },
      });

      return true;
    });
  }

  async createOidcChallenge(input: CreateOidcChallengeInput): Promise<void> {
    await this.prisma.oidcChallenge.create({
      data: input,
    });
  }

  consumeOidcChallenge(
    organizationId: string,
    provider: 'ENTRA_OIDC',
    stateHash: string,
    now: Date,
  ): Promise<StoredOidcChallenge | null> {
    return this.prisma.$transaction(async (transaction) => {
      const challenge = await transaction.oidcChallenge.findFirst({
        where: {
          organizationId,
          provider,
          stateHash,
          consumedAt: null,
          expiresAt: {
            gt: now,
          },
        },
      });

      if (!challenge) {
        return null;
      }

      const consumed = await transaction.oidcChallenge.updateMany({
        where: {
          id: challenge.id,
          organizationId,
          consumedAt: null,
        },
        data: {
          consumedAt: now,
        },
      });

      if (consumed.count !== 1) {
        return null;
      }

      return {
        id: challenge.id,
        organizationId: challenge.organizationId,
        nonce: challenge.nonce,
        codeVerifier: challenge.codeVerifier,
        returnTo: challenge.returnTo,
        expiresAt: challenge.expiresAt,
      };
    });
  }
}
