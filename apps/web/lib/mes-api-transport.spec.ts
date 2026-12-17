// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MES0_DISPLAY, MES0_SYNTHETIC_VISIBILITY } from '@forgeops/shared';

vi.mock('server-only', () => ({}));

import {
  appendMesGenealogy,
  startMesOperation,
  transitionMesNcr,
  transitionMesOperation,
} from './mes-api';

const id = '0190f0e5-0000-7000-a000-00000000f101';
const otherId = '0190f0e5-0000-7000-a000-00000000f102';
const token = 'synthetic-mes-transport-session';
const key = 'synthetic-mes-retained-retry-key';
const actualFetch = globalThis.fetch;
const received: Array<{ path: string; headers: IncomingHttpHeaders; body: unknown }> = [];
let origin: string;
const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const json = request.headers['content-type'] === 'application/json';
    const body = Buffer.concat(chunks).toString('utf8');
    received.push({
      path: request.url ?? '',
      headers: request.headers,
      body: json ? JSON.parse(body) : null,
    });
    // This receiver never accepts an authoritative mutation. Its explicit
    // refusal proves JSON arrived before the application-level decision.
    response.writeHead(json ? 409 : 422, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        statusCode: json ? 409 : 422,
        code: json ? 'CONFLICT' : 'VALIDATION',
        message: json ? 'Synthetic transport probe refusal.' : 'Missing JSON media type.',
        correlationId: id,
      }),
    );
  });
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('Local HTTP receiver unavailable.');
  origin = `http://127.0.0.1:${address.port}`;
});
beforeEach(() => {
  received.length = 0;
  vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    return actualFetch(new URL(path, origin), init);
  });
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

const start = {
  expectedRevisionId: id,
  terminalId: 'SYNTHETIC-TRANSPORT',
  equipment: {
    kind: 'MES0_EQUIPMENT_SNAPSHOT',
    equipmentId: MES0_DISPLAY.equipment,
    configurationRevision: 'SYNTHETIC-1',
    allowlisted: true,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
  fixture: {
    kind: 'MES0_FIXTURE_SNAPSHOT',
    fixtureId: MES0_DISPLAY.fixture,
    revision: 'SYNTHETIC-1',
    allowlisted: true,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
  metrology: {
    kind: 'MES0_METROLOGY_SNAPSHOT',
    instrumentId: MES0_DISPLAY.instrument,
    method: 'SYNTHETIC-INSPECTION',
    validity: 'VALID',
    allowlisted: true,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  },
} as const;
const transition = { toState: 'COMPLETE', terminalId: 'SYNTHETIC-TRANSPORT' } as const;
const ncr = { toState: 'INVESTIGATING', rationale: 'Synthetic transport boundary.' } as const;
const genealogy = {
  edgeType: 'CONSUME' as const,
  ancestorIdentityId: id,
  descendantIdentityId: otherId,
  quantity: 0.25,
  quantityUnit: 'g',
  evidenceRecordIds: [],
};

describe('MES server-side JSON commands', () => {
  it.each([
    {
      name: 'start',
      path: `/mes/instances/${id}/operations/1/start`,
      body: start,
      invoke: () => startMesOperation(token, id, 1, start, key),
    },
    {
      name: 'transition',
      path: `/mes/operations/${id}/transitions`,
      body: transition,
      invoke: () => transitionMesOperation(token, id, transition, key),
    },
    {
      name: 'NCR transition',
      path: `/mes/ncrs/${id}/transitions`,
      body: ncr,
      invoke: () => transitionMesNcr(token, id, ncr, key),
    },
    {
      name: 'genealogy',
      path: `/mes/projects/${id}/genealogy/edges`,
      body: genealogy,
      invoke: () => appendMesGenealogy(token, id, genealogy, key),
    },
  ])(
    '$name preserves JSON, session and retry identity on the actual HTTP request',
    async ({ path, body, invoke }) => {
      await expect(invoke()).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'Synthetic transport probe refusal.',
      });
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        path: `/api/v1${path}`,
        body,
        headers: {
          'content-type': 'application/json',
          cookie: `forgeops_session=${token}`,
          'idempotency-key': key,
        },
      });
    },
  );

  it('still rejects invalid request identity before transmitting', async () => {
    await expect(
      startMesOperation(token, id, 1, { ...start, expectedRevisionId: 'not-a-uuid' }, key),
    ).rejects.toThrow();
    expect(received).toHaveLength(0);
  });
});
