// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  RequirementStatusProjectionSchema,
  type RequirementStatusProjection,
} from '@forgeops/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { RequirementLineage, RequirementStatusAxes } from './requirement-status-axes';

function makeStatus(
  overrides: Partial<RequirementStatusProjection> = {},
): RequirementStatusProjection {
  return RequirementStatusProjectionSchema.parse({
    applicability: {
      value: 'APPLICABLE',
      source: 'EXPLICIT',
      assessmentId: '0190f000-0000-7000-8000-0000000000b1',
      inheritedFromRequirementId: null,
      approverPersonId: null,
    },
    implementation: {
      status: 'NOT_ASSESSED',
      source: 'LEGACY_DEFAULT',
      axisVersionId: null,
      recordedByPersonId: null,
      recordedAt: null,
    },
    verification: {
      status: 'NOT_ASSESSED',
      source: 'LEGACY_DEFAULT',
      axisVersionId: null,
      recordedByPersonId: null,
      recordedAt: null,
    },
    evidence: {
      status: 'NOT_ASSESSED',
      source: 'LEGACY_DEFAULT',
      axisVersionId: null,
      recordedByPersonId: null,
      recordedAt: null,
    },
    ...overrides,
  });
}

describe('M2.3 requirement status axes presentation', () => {
  it('renders four visibly separate axes fields', () => {
    const status = makeStatus();
    const html = renderToStaticMarkup(createElement(RequirementStatusAxes, { status }));

    expect(html).toContain('Applicability');
    expect(html).toContain('Implementation');
    expect(html).toContain('Verification');
    expect(html).toContain('Evidence');
    expect(html).toContain('APPLICABLE');
    expect(html).toContain('NOT_ASSESSED');
  });

  it('shows applicability source and inherited-from identity when present', () => {
    const status = makeStatus({
      applicability: {
        value: 'APPLICABLE',
        source: 'INHERITED',
        assessmentId: '0190f000-0000-7000-8000-0000000000b2',
        inheritedFromRequirementId: '0190f000-0000-7000-8000-0000000000c0',
        approverPersonId: '0190f000-0000-7000-8000-0000000000c1',
      },
    });
    const html = renderToStaticMarkup(
      createElement(RequirementStatusAxes, { status, inheritedFromLabel: 'REQ-PARENT' }),
    );

    expect(html).toContain('INHERITED');
    expect(html).toContain('from REQ-PARENT');
    expect(html).toContain('Approved by 0190f000-0000-7000-8000-0000000000c1');
  });

  it('renders a legacy-default axis row distinctly (implementation/verification/evidence never inherit)', () => {
    const status = makeStatus({
      applicability: {
        value: 'UNDETERMINED',
        source: 'LEGACY_DEFAULT',
        assessmentId: null,
        inheritedFromRequirementId: null,
        approverPersonId: null,
      },
      implementation: {
        status: 'NOT_ASSESSED',
        source: 'LEGACY_DEFAULT',
        axisVersionId: null,
        recordedByPersonId: null,
        recordedAt: null,
      },
    });
    const html = renderToStaticMarkup(createElement(RequirementStatusAxes, { status }));

    expect(html).toContain('LEGACY_DEFAULT');
    expect(html).not.toContain('INHERITED');
  });

  it('keeps axes independent: changing one value leaves the others visible as-is', () => {
    const status = makeStatus({
      applicability: {
        value: 'NOT_APPLICABLE',
        source: 'EXPLICIT',
        assessmentId: '0190f000-0000-7000-8000-0000000000b3',
        inheritedFromRequirementId: null,
        approverPersonId: null,
      },
      implementation: {
        status: 'PLANNED',
        source: 'EXPLICIT',
        axisVersionId: '0190f000-0000-7000-8000-0000000000d1',
        recordedByPersonId: '0190f000-0000-7000-8000-0000000000e1',
        recordedAt: '2026-08-15T12:00:00.000Z',
      },
      verification: {
        status: 'PENDING',
        source: 'EXPLICIT',
        axisVersionId: '0190f000-0000-7000-8000-0000000000d2',
        recordedByPersonId: '0190f000-0000-7000-8000-0000000000e1',
        recordedAt: '2026-08-15T12:01:00.000Z',
      },
      evidence: {
        status: 'AVAILABLE',
        source: 'EXPLICIT',
        axisVersionId: '0190f000-0000-7000-8000-0000000000d3',
        recordedByPersonId: '0190f000-0000-7000-8000-0000000000e1',
        recordedAt: '2026-08-15T12:02:00.000Z',
      },
    });
    const html = renderToStaticMarkup(createElement(RequirementStatusAxes, { status }));

    expect(html).toContain('NOT_APPLICABLE');
    expect(html).toContain('PLANNED');
    expect(html).toContain('PENDING');
    expect(html).toContain('AVAILABLE');
  });

  it('renders parent lineage with a source tag or stable identity fallback', () => {
    const tagged = renderToStaticMarkup(
      createElement(RequirementLineage, {
        parentId: '0190f000-0000-7000-8000-0000000000f1',
        parentTag: 'REQ-PARENT',
      }),
    );
    const fallback = renderToStaticMarkup(
      createElement(RequirementLineage, {
        parentId: '0190f000-0000-7000-8000-0000000000f2',
      }),
    );

    expect(tagged).toContain('Child of REQ-PARENT');
    expect(fallback).toContain('Child of 0190f000-0000-7000-8000-0000000000f2');
  });
});
