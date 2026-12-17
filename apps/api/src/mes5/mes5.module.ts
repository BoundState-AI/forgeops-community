// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES5 module
 * Purpose: Wires the MEX-12..16/MEX-12A API to its atomic Prisma store.
 */

import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { PolicyModule } from '../policy/policy.module';
import { MesSupplierModule } from '../mes-supplier/mes-supplier.module';
import { Mes5Controller } from './mes5.controller';
import { Mes5Service } from './mes5.service';
import { MES5_STORE } from './mes5.store';
import { PrismaMes5Store } from './prisma-mes5.store';

@Module({
  imports: [AuditModule, DatabaseModule, PolicyModule, MesSupplierModule],
  controllers: [Mes5Controller],
  providers: [PrismaMes5Store, { provide: MES5_STORE, useExisting: PrismaMes5Store }, Mes5Service],
  exports: [Mes5Service, MES5_STORE],
})
export class Mes5Module {}
