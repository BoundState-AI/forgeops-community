// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 module
 * Purpose: Wires the supplier-quality and receiving API to its atomic Prisma store.
 */

import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { MesSupplierController } from './mes-supplier.controller';
import { MesSupplierService } from './mes-supplier.service';
import { MES_SUPPLIER_STORE } from './mes-supplier.store';
import { PrismaMesSupplierStore } from './prisma-mes-supplier.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule],
  controllers: [MesSupplierController],
  providers: [
    PrismaMesSupplierStore,
    { provide: MES_SUPPLIER_STORE, useExisting: PrismaMesSupplierStore },
    MesSupplierService,
  ],
  exports: [MesSupplierService, MES_SUPPLIER_STORE],
})
export class MesSupplierModule {}
