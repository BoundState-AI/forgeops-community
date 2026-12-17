// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireSessionToken: vi.fn(),
  fetchMesTravelerInstance: vi.fn(),
  fetchMesGenealogy: vi.fn(),
  appendMesGenealogy: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../../lib/mes-api', () => ({
  fetchMesTravelerInstance: mocks.fetchMesTravelerInstance,
  fetchMesGenealogy: mocks.fetchMesGenealogy,
  appendMesGenealogy: mocks.appendMesGenealogy,
}));

import { appendMesGenealogyAction } from './actions';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const instanceId = '0190f000-0000-7000-8000-000000000003';
const serialId = '0190f000-0000-7000-8000-000000000004';
const ledgerId = '0190f000-0000-7000-8000-000000000005';
const operationId = '0190f000-0000-7000-8000-000000000006';
const materialId = '0190f000-0000-7000-8000-000000000007';
const ledger = {
  organizationId,
  projectId,
  travelerInstanceId: instanceId,
  serializedUnitIdentityId: serialId,
  identityKind: 'SERIALIZED_UNIT',
  id: ledgerId,
};
function form() {
  const data = new FormData();
  data.set('ancestorIdentityId', materialId);
  data.set('descendantIdentityId', materialId);
  data.set('quantity', '2');
  data.set('quantityUnit', 'g');
  data.set('idempotencyKey', 'synthetic-genealogy-command-1');
  return data;
}
const idle = { status: 'idle' as const, message: '' };

describe('traveler genealogy server action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireSessionToken.mockResolvedValue('synthetic-current-session');
    mocks.fetchMesTravelerInstance.mockResolvedValue({
      instance: { organizationId, projectId, id: instanceId, serializedUnitIdentityId: serialId },
    });
    mocks.fetchMesGenealogy.mockResolvedValue({ identities: [ledger], edges: [] });
    mocks.appendMesGenealogy.mockResolvedValue({ identities: [ledger], edges: [] });
  });

  it('derives the MES5 descendant from scoped server reads and ignores a forged form target', async () => {
    const result = await appendMesGenealogyAction(instanceId, operationId, idle, form());
    expect(result.status).toBe('success');
    expect(mocks.fetchMesGenealogy).toHaveBeenCalledWith('synthetic-current-session', instanceId);
    expect(mocks.appendMesGenealogy).toHaveBeenCalledWith(
      'synthetic-current-session',
      projectId,
      expect.objectContaining({ descendantIdentityId: ledgerId, ancestorIdentityId: materialId }),
      'synthetic-genealogy-command-1',
    );
  });

  it.each([
    [],
    [ledger, ledger],
    [{ ...ledger, organizationId: materialId }],
    [{ ...ledger, projectId: materialId }],
    [{ ...ledger, travelerInstanceId: materialId }],
    [{ ...ledger, serializedUnitIdentityId: materialId }],
  ])(
    'does not mutate when the server ledger binding is missing, ambiguous or out of scope',
    async (...identities) => {
      mocks.fetchMesGenealogy.mockResolvedValue({ identities, edges: [] });
      const result = await appendMesGenealogyAction(instanceId, operationId, idle, form());
      expect(result.status).toBe('error');
      expect(mocks.appendMesGenealogy).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    },
  );

  it('does not claim success when the scoped genealogy read is unavailable', async () => {
    mocks.fetchMesGenealogy.mockRejectedValue(new Error('Synthetic unavailable genealogy'));
    const result = await appendMesGenealogyAction(instanceId, operationId, idle, form());
    expect(result.status).toBe('error');
    expect(mocks.appendMesGenealogy).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
