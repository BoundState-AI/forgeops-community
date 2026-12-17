// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  isWorkDependencySatisfied,
  workDependencyStatus,
  workDependencyWouldCreateCycle,
} from './work-dependencies';

describe('M1.4 typed dependency contracts', () => {
  it('keeps the four thresholds monotonic and refuses cancelled predecessors', () => {
    expect(isWorkDependencySatisfied('FINISH_TO_START', 'COMPLETE')).toBe(true);
    expect(isWorkDependencySatisfied('FINISH_TO_START', 'VERIFIED')).toBe(true);
    expect(isWorkDependencySatisfied('FINISH_TO_START', 'CANCELLED')).toBe(false);
    expect(isWorkDependencySatisfied('APPROVAL', 'APPROVED')).toBe(true);
    expect(isWorkDependencySatisfied('EVIDENCE', 'COMPLETE')).toBe(false);
    expect(isWorkDependencySatisfied('EVIDENCE', 'VERIFIED')).toBe(true);
    expect(isWorkDependencySatisfied('EXTERNAL', 'CLOSED')).toBe(true);
    expect(workDependencyStatus('EXTERNAL', 'CANCELLED')).toBe('OPEN');
  });

  it('M1.4: cycle insertion is rejected for every generated chain', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 2, maxLength: 12 }),
        (rawNodes) => {
          const nodes = [...new Set(rawNodes)].map((node) => `work-${node}`);
          fc.pre(nodes.length >= 2);
          const firstNode = nodes[0];
          const lastNode = nodes[nodes.length - 1];
          if (!firstNode || !lastNode) {
            return;
          }
          const edges = nodes.slice(0, -1).map((node, index) => {
            const successor = nodes[index + 1];
            if (!successor) {
              throw new Error('Generated chain has a missing successor.');
            }
            return {
              predecessorWorkItemId: node,
              successorWorkItemId: successor,
            };
          });

          expect(workDependencyWouldCreateCycle(edges, lastNode, firstNode)).toBe(true);
          expect(
            workDependencyWouldCreateCycle(edges, firstNode, `new-successor-${nodes.length}`),
          ).toBe(false);
        },
      ),
    );
  });
});
