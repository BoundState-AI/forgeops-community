// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ROLE_PEOPLE } from './directory';

export const MES0_COMMIT_TIME = '2026-08-27T15:00:00.000Z';
export const MES0_SAMPLE_TIME = '2026-08-27T15:00:01.000Z';
export const MES0_SKEWED_SAMPLE_TIME = '2026-08-27T16:00:00.000Z';

export const MES0_OPERATOR_PERSON_ID = SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId;
export const MES0_INSPECTOR_PERSON_ID = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
export const MES0_OPERATOR_SESSION_ID = '0190f0e5-0000-7000-a000-000000000101';
export const MES0_INSPECTOR_SESSION_ID = '0190f0e5-0000-7000-a000-000000000102';
export const MES0_TERMINAL_ID = 'TERM-SYN-HN-01';

export const MES0_FOREIGN_ORGANIZATION_ID = '0190f0e5-0000-7000-b000-000000000001';
export const MES0_FOREIGN_PROJECT_ID = '0190f0e5-0000-7000-b000-000000000090';

export const MES0_PUMP_COVER_IDS = Object.freeze({
  travelerDefinition: '0190f0e5-0000-7000-a000-000000000010',
  travelerInstance: '0190f0e5-0000-7000-a000-000000000011',
  unit: '0190f0e5-0000-7000-a000-000000000012',
  powderLot: '0190f0e5-0000-7000-a000-000000000013',
  workOrderObservation: '0190f0e5-0000-7000-a000-000000000014',
  instructionRevision: '0190f0e5-0000-7000-a000-000000000015',
  cs3Envelope: '0190f0e5-0000-7000-a000-0000000000c3',
  cs3Configuration: '0190f0e5-0000-7000-a000-0000000000c4',
  cs3Run: '0190f0e5-0000-7000-a000-0000000000c5',
  kittingOpDef: '0190f0e5-0000-7000-a000-000000000021',
  workholdingOpDef: '0190f0e5-0000-7000-a000-000000000022',
  sprayOpDef: '0190f0e5-0000-7000-a000-000000000023',
  metrologyOpDef: '0190f0e5-0000-7000-a000-000000000024',
  inspectionOpDef: '0190f0e5-0000-7000-a000-000000000025',
  kittingOp: '0190f0e5-0000-7000-a000-000000000031',
  workholdingOp: '0190f0e5-0000-7000-a000-000000000032',
  sprayOp: '0190f0e5-0000-7000-a000-000000000033',
  metrologyOp: '0190f0e5-0000-7000-a000-000000000034',
  inspectionOp: '0190f0e5-0000-7000-a000-000000000035',
  commandedPressure: '0190f0e5-0000-7000-a000-000000000041',
  measuredPressureOperator: '0190f0e5-0000-7000-a000-000000000042',
  measuredPressureController: '0190f0e5-0000-7000-a000-000000000043',
  operatorBuyoff: '0190f0e5-0000-7000-a000-000000000051',
  inspectorBuyoff: '0190f0e5-0000-7000-a000-000000000052',
  operatorApproval: '0190f0e5-0000-7000-a000-000000000061',
  inspectorApproval: '0190f0e5-0000-7000-a000-000000000062',
  consumeEvent: '0190f0e5-0000-7000-a000-000000000071',
  correlation: '0190f0e5-0000-7000-a000-000000000081',
  erpCorrelation: '0190f0e5-0000-7000-a000-000000000082',
});

export const MES0_FLANGE_IDS = Object.freeze({
  travelerDefinition: '0190f0e5-0000-7000-a000-000000000110',
  travelerInstance: '0190f0e5-0000-7000-a000-000000000111',
  unit: '0190f0e5-0000-7000-a000-000000000112',
  machiningOpDef: '0190f0e5-0000-7000-a000-000000000121',
  machiningOp: '0190f0e5-0000-7000-a000-000000000131',
  ncr: '0190f0e5-0000-7000-a000-000000000141',
  instructionRevision: '0190f0e5-0000-7000-a000-000000000115',
  nativeEnvelope: '0190f0e5-0000-7000-a000-000000000116',
});

export const MES0_DISPLAY = Object.freeze({
  unit: 'UNIT-SYN-HN-0001',
  travelerDefinition: 'TRV-SYN-HN-PUMP-COVER',
  travelerInstance: 'TRV-SYN-HN-PUMP-COVER-INST-0001',
  workOrder: 'WO-SYN-HN-0001',
  run: 'RUN-SYN-HN-0001',
  session: 'SESS-SYN-HN-0001',
  powderLot: 'LOT-SYN-HN-POWDER-0001',
  equipment: 'EQ-SYN-HN-CELL-1',
  fixture: 'FIX-SYN-HN-MANDREL-1',
  instrument: 'MET-SYN-HN-CMM-1',
  supplier: 'SUP-SYN-HN-0001',
  flangeUnit: 'UNIT-SYN-FLANGE-0001',
  flangeTraveler: 'TRV-SYN-FLANGE-REPAIR',
  flangeInstance: 'TRV-SYN-FLANGE-REPAIR-INST-0001',
  flangeOp: 'OP-SYN-FLANGE-001',
  flangeNcr: 'NCR-SYN-FLANGE-0001',
});

export const MES0_ALLOWLIST = Object.freeze({
  personIds: Object.freeze([MES0_OPERATOR_PERSON_ID, MES0_INSPECTOR_PERSON_ID]),
  equipmentIds: Object.freeze([MES0_DISPLAY.equipment]),
  fixtureIds: Object.freeze([MES0_DISPLAY.fixture]),
  instrumentIds: Object.freeze([MES0_DISPLAY.instrument]),
  supplierIds: Object.freeze([MES0_DISPLAY.supplier]),
});
