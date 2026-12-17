// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 controller
 * Purpose: Exposes authenticated supplier and quality-receiving routes.
 */

import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesSupplierService } from './mes-supplier.service';

@Controller('mes')
export class MesSupplierController {
  constructor(@Inject(MesSupplierService) private readonly service: MesSupplierService) {}

  @Get('suppliers')
  @RequireAction('mes.supplier.read')
  listSuppliers(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId?: string,
  ) {
    return this.service.listSuppliers(principal, projectId);
  }

  @Get('suppliers/:supplierId')
  @RequireAction('mes.supplier.read')
  getSupplier(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('supplierId') supplierId: string,
  ) {
    return this.service.getSupplier(principal, supplierId);
  }

  @Post('projects/:projectId/suppliers')
  @RequireAction('mes.supplier.manage')
  createSupplier(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createSupplier(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('suppliers/:supplierId/transitions')
  @RequireAction('mes.supplier.transition')
  transitionSupplier(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('supplierId') supplierId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.transitionSupplier(principal, supplierId, body, idempotencyKey ?? '');
  }

  @Post('suppliers/:supplierId/scopes')
  @RequireAction('mes.supplier.scope')
  createScope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('supplierId') supplierId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createScope(principal, supplierId, body, idempotencyKey ?? '');
  }

  @Get('projects/:projectId/suppliers/status')
  @RequireAction('mes.supplier.read')
  supplierStatus(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Query('commodity') commodity: string | undefined,
    @Query('process') processFamily: string | undefined,
    @Query('at') at: string | undefined,
  ) {
    return this.service.supplierStatus(principal, projectId, {
      ...(commodity === undefined ? {} : { commodity }),
      ...(processFamily === undefined ? {} : { processFamily }),
      ...(at === undefined ? {} : { at }),
    });
  }

  @Post('projects/:projectId/receiving/po-refs')
  @RequireAction('mes.receiving.observe_po')
  observePo(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.observePo(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('projects/:projectId/receiving/receipts')
  @RequireAction('mes.receiving.receipt')
  createReceipt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createReceipt(principal, projectId, body, idempotencyKey ?? '');
  }

  @Get('projects/:projectId/receiving/receipts')
  @RequireAction('mes.receiving.read')
  listReceipts(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ) {
    return this.service.listReceipts(principal, projectId);
  }

  @Get('receiving/receipts/:receiptId')
  @RequireAction('mes.receiving.read')
  getReceipt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('receiptId') receiptId: string,
  ) {
    return this.service.getReceipt(principal, receiptId);
  }

  @Post('receiving/receipts/:receiptId/certificates')
  @RequireAction('mes.receiving.certificate')
  recordCertificate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('receiptId') receiptId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordCertificate(principal, receiptId, body, idempotencyKey ?? '');
  }

  @Post('receiving/receipts/:receiptId/inspections')
  @RequireAction('mes.receiving.inspect')
  recordInspection(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('receiptId') receiptId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordInspection(principal, receiptId, body, idempotencyKey ?? '');
  }

  @Post('receiving/receipts/:receiptId/holds')
  @RequireAction('mes.receiving.hold')
  recordHold(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('receiptId') receiptId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordHold(principal, receiptId, body, idempotencyKey ?? '');
  }

  @Post('receiving/receipts/:receiptId/release')
  @RequireAction('mes.receiving.release')
  releaseReceipt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('receiptId') receiptId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.releaseReceipt(principal, receiptId, body, idempotencyKey ?? '');
  }
}
