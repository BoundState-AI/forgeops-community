// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { ActivityEventSchema, type ActivityEvent } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import {
  currentCorrelationId,
  resolveCorrelationId,
} from '../common/correlation/correlation-context';

export type AuditClock = () => Date;
export type AuditIdFactory = () => string;

export const AUDIT_CLOCK = Symbol('AUDIT_CLOCK');
export const AUDIT_ID_FACTORY = Symbol('AUDIT_ID_FACTORY');

export const SYSTEM_AUDIT_CLOCK: AuditClock = () => new Date();
export const UUID_V7_AUDIT_ID_FACTORY: AuditIdFactory = uuidv7;

/**
 * The transaction surface an audit write needs. Callers pass the Prisma
 * transaction client of the mutation being audited so the event commits or
 * rolls back with it — never the root client.
 */
export interface AuditTransaction {
  activityEvent: {
    create(args: {
      data: Omit<ActivityEvent, 'occurredAt'> & { occurredAt: Date };
    }): Promise<unknown>;
  };
}

export interface NewActivityEvent {
  organizationId: string;
  actorPersonId: string | null;
  actorSessionId: string | null;
  assistantRunId?: string | null;
  action: string;
  objectType: string;
  objectId: string;
  summary: string;
  details: Record<string, unknown>;
  correlationId?: string;
}

@Injectable()
export class AuditService {
  constructor(
    @Inject(AUDIT_CLOCK)
    private readonly clock: AuditClock,
    @Inject(AUDIT_ID_FACTORY)
    private readonly idFactory: AuditIdFactory,
  ) {}

  /**
   * Writes the ActivityEvent through the caller's open transaction
   * (invariant 1: same-transaction audit on ★ mutations).
   */
  async record(transaction: AuditTransaction, event: NewActivityEvent): Promise<ActivityEvent> {
    const occurredAt = this.clock();
    const validated = ActivityEventSchema.parse({
      id: this.idFactory(),
      occurredAt: occurredAt.toISOString(),
      correlationId:
        event.correlationId ?? currentCorrelationId() ?? resolveCorrelationId(undefined),
      ...event,
    });

    await transaction.activityEvent.create({
      data: {
        ...validated,
        occurredAt,
      },
    });

    return validated;
  }
}
