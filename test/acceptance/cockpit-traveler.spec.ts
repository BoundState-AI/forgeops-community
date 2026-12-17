// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  CONTROLLED_ACTION_UNAVAILABLE,
  loadPumpCoverTraveler,
} from '../support/cockpit-traveler-fixture';

describe('D-0073 MES0: the cockpit traveler view is assembled from the authorized synthetic fixture', () => {
  it('reports the synthetic pilot unit and its pinned traveler revision', () => {
    const traveler = loadPumpCoverTraveler();

    expect(traveler.unitDisplayId).toBe('UNIT-SYN-HN-0001');
    expect(traveler.travelerDisplayId).toBe('TRV-SYN-HN-PUMP-COVER');
    expect(traveler.revision).toBeGreaterThan(0);
    expect(traveler.operations.length).toBeGreaterThan(0);
  });

  it('never claims production release authority', () => {
    // The whole pack is authorized for synthetic development only. A cockpit that
    // rendered anything other than NOT_AUTHORIZED here would be asserting a
    // qualification state no decision has granted.
    expect(loadPumpCoverTraveler().productionReleaseState).toBe('NOT_AUTHORIZED');
  });

  it('holds the ERP work order as a read-only observation, not as authority', () => {
    const traveler = loadPumpCoverTraveler();

    expect(traveler.workOrderDisplayId).toBeTruthy();
    expect(['CURRENT', 'STALE', 'UNRESOLVED', 'CONTRADICTORY']).toContain(
      traveler.workOrderSyncStatus,
    );
  });
});

describe('M2: controlled actions are refused while MES4A is not implemented', () => {
  it('states the refusal reason and denies any client-side override', () => {
    // Every Start/Hold/Stop/Complete/Skip control renders disabled with this text.
    // If MES4A lands and the controls become live, this assertion must be the
    // thing that fails first.
    expect(CONTROLLED_ACTION_UNAVAILABLE).toMatch(/MES4A/u);
    expect(CONTROLLED_ACTION_UNAVAILABLE).toMatch(/no client-side override/iu);
    expect(CONTROLLED_ACTION_UNAVAILABLE).toMatch(/server/iu);
  });
});

describe('M2: entry conditions are derived from contract data, and fail closed', () => {
  it('evaluates a non-empty condition set for every operation', () => {
    for (const operation of loadPumpCoverTraveler().operations) {
      expect(operation.entryConditions.length).toBeGreaterThan(0);

      for (const condition of operation.entryConditions) {
        expect(['PASS', 'FAIL', 'PENDING']).toContain(condition.state);
        // A condition with no stated detail is a condition an operator cannot act
        // on. "FAIL" alone does not tell anyone what to go and fix.
        expect(condition.detail.trim()).not.toBe('');
      }
    }
  });

  it('states a block reason whenever any condition is not satisfied', () => {
    for (const operation of loadPumpCoverTraveler().operations) {
      const unsatisfied = operation.entryConditions.filter((c) => c.state !== 'PASS');

      if (unsatisfied.length > 0) {
        expect(operation.blockReason).not.toBeNull();
      } else {
        expect(operation.blockReason).toBeNull();
      }
    }
  });

  it('fails an operation whose process baseline is not pinned', () => {
    // Executing against an unpinned baseline is untraceable to an envelope, so
    // the condition must read FAIL rather than PENDING — there is nothing to wait
    // for, something is missing.
    for (const operation of loadPumpCoverTraveler().operations) {
      const baseline = operation.entryConditions.find((c) => c.label === 'Process baseline pinned');
      expect(baseline).toBeDefined();

      if (operation.baseline === 'none') {
        expect(baseline?.state).toBe('FAIL');
      } else {
        expect(baseline?.state).toBe('PASS');
      }
    }
  });
});

describe('M2: commanded-versus-measured banding is fail-closed on tolerance and on clock skew', () => {
  const parameterRows = () =>
    loadPumpCoverTraveler().operations.flatMap((operation) => operation.parameters);

  it('produces at least one commanded/measured comparison on the spray operation', () => {
    expect(parameterRows().length).toBeGreaterThan(0);
  });

  it('marks every row with an explicit state and keeps it consistent with inBand', () => {
    for (const row of parameterRows()) {
      expect(['IN BAND', 'DISAGREEMENT', 'SKEW EXCEEDED', 'UNPARSABLE']).toContain(row.state);
      expect(row.inBand).toBe(row.state === 'IN BAND');
    }
  });

  it('names the capture source on every measured value', () => {
    // An actual with no stated provenance cannot satisfy a measured-actual gate;
    // the operator has to be able to see whether a number came from the operator
    // or from the controller.
    for (const row of parameterRows()) {
      expect(row.name).toMatch(/·/u);
      expect(row.name.split('·')[1]?.trim()).not.toBe('');
    }
  });
});

describe('M2: buyoff independence is stated on every operation that requires one', () => {
  it('never presents a required buyoff as already satisfied without an actor', () => {
    for (const operation of loadPumpCoverTraveler().operations) {
      for (const buyoff of operation.buyoffs) {
        if (buyoff.state === 'RECORDED') {
          expect(buyoff.actorPersonId).not.toBe('—');
          expect(buyoff.at).not.toBe('—');
        } else {
          expect(buyoff.state).toBe('NOT STARTED');
        }
      }
    }
  });

  it('records distinct actors for the operator and inspector buyoffs', () => {
    // executor ≠ verifier. The server enforces it; this asserts the view does not
    // render a self-buyoff as a satisfied pair.
    for (const operation of loadPumpCoverTraveler().operations) {
      const recorded = operation.buyoffs.filter((buyoff) => buyoff.state === 'RECORDED');

      if (recorded.length > 1) {
        const actors = new Set(recorded.map((buyoff) => buyoff.actorPersonId));
        expect(actors.size).toBe(recorded.length);
      }
    }
  });
});
