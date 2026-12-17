// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 supplier cockpit actions
 * Purpose: Server-owned supplier create, transition, and scope commands.
 */

'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import {
  Mes1CreateScopeRequestSchema,
  Mes1CreateSupplierRequestSchema,
  Mes1SupplierStateSchema,
  Mes1TransitionSupplierRequestSchema,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';

import { createScope, createSupplier, transitionSupplier } from '../../../lib/mes-api';
import { fetchPrincipal, ForgeOpsApiError } from '../../../lib/forgeops-api';
import { requireSessionToken } from '../../../lib/session';

export type Mes1ActionState = {
  readonly status: 'idle' | 'success' | 'error';
  readonly message: string;
  readonly code?: string;
};

function text(formData: FormData, name: string): string {
  return `${formData.get(name) ?? ''}`.trim();
}

function optionalText(formData: FormData, name: string): string | null {
  const value = text(formData, name);
  return value.length === 0 ? null : value;
}

function idempotencyKey(formData: FormData, scope: string): string {
  const submitted = text(formData, 'idempotencyKey');
  return submitted || `mes1-${scope}-${randomUUID()}`;
}

function errorState(error: unknown): Mes1ActionState {
  if (error instanceof ForgeOpsApiError) {
    return { status: 'error', message: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { status: 'error', message: error.message };
  }
  return { status: 'error', message: 'The MES1 supplier command could not be recorded.' };
}

function successState(message: string): Mes1ActionState {
  return { status: 'success', message };
}

function authenticatedAuthority(principal: AuthenticatedPrincipal): string {
  const roles = [...new Set(principal.roleKeys)].sort().join(', ');
  return `Authenticated ${principal.displayName} (${roles})`;
}

function refreshSupplier(supplierId?: string): void {
  revalidatePath('/suppliers');
  revalidatePath('/receiving');
  revalidatePath('/travelers');
  if (supplierId) {
    revalidatePath(`/suppliers/${supplierId}`);
  }
}

export async function createSupplierAction(
  projectId: string,
  _previous: Mes1ActionState,
  formData: FormData,
): Promise<Mes1ActionState> {
  try {
    const sessionToken = await requireSessionToken('/suppliers');
    const initialStateRaw = text(formData, 'initialState') || 'CANDIDATE';
    const request = Mes1CreateSupplierRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      legalName: text(formData, 'legalName'),
      siteName: text(formData, 'siteName'),
      initialState: initialStateRaw,
      markingKnown: true,
    });
    const created = await createSupplier(
      sessionToken,
      projectId,
      request,
      idempotencyKey(formData, 'supplier-create'),
    );
    refreshSupplier(created.id);
    return successState(`Supplier ${created.displayId} recorded.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function transitionSupplierAction(
  supplierId: string,
  _previous: Mes1ActionState,
  formData: FormData,
): Promise<Mes1ActionState> {
  try {
    const sessionToken = await requireSessionToken(`/suppliers/${supplierId}`);
    const principal = await fetchPrincipal(sessionToken);
    const request = Mes1TransitionSupplierRequestSchema.parse({
      toState: Mes1SupplierStateSchema.parse(text(formData, 'toState')),
      rationale: text(formData, 'rationale'),
      authority: optionalText(formData, 'authority') ?? authenticatedAuthority(principal),
      evidenceDigestSha256: optionalText(formData, 'evidenceDigestSha256'),
    });
    const updated = await transitionSupplier(
      sessionToken,
      supplierId,
      request,
      idempotencyKey(formData, 'supplier-transition'),
    );
    refreshSupplier(supplierId);
    return successState(`Supplier transitioned to ${updated.state}.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function createScopeAction(
  supplierId: string,
  _previous: Mes1ActionState,
  formData: FormData,
): Promise<Mes1ActionState> {
  try {
    const sessionToken = await requireSessionToken(`/suppliers/${supplierId}`);
    const principal = await fetchPrincipal(sessionToken);
    const request = Mes1CreateScopeRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      commodity: text(formData, 'commodity'),
      processFamily: text(formData, 'processFamily'),
      conditions: optionalText(formData, 'conditions'),
      effectiveAt: text(formData, 'effectiveAt') || new Date().toISOString(),
      expiresAt: optionalText(formData, 'expiresAt'),
      authority: optionalText(formData, 'authority') ?? authenticatedAuthority(principal),
      evidenceRecordId: optionalText(formData, 'evidenceRecordId'),
      activate: text(formData, 'activate') !== 'false',
    });
    const scope = await createScope(
      sessionToken,
      supplierId,
      request,
      idempotencyKey(formData, 'supplier-scope'),
    );
    refreshSupplier(supplierId);
    return successState(`Scope ${scope.displayId} recorded (${scope.state}).`);
  } catch (error) {
    return errorState(error);
  }
}
