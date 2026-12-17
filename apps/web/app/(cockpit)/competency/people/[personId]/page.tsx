// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  MES0_INSPECTOR_PERSON_ID,
  MES0_OPERATOR_PERSON_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';

import { StateChip } from '../../../../../components/cockpit/chip';
import { AdapterOfflineState, EmptyState } from '../../../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../../../components/cockpit/panel';
import { toneForState } from '../../../../../components/cockpit/tone';
import { fetchMes2PersonCompetency } from '../../../../../lib/mes-api';
import { ForgeOpsApiError } from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';
import { QualificationLifecycleForm } from './qualification-lifecycle-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Person competency' };

const PERSON_LABELS: Readonly<Record<string, string>> = {
  [MES0_OPERATOR_PERSON_ID]: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.displayName,
  [MES0_INSPECTOR_PERSON_ID]: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
};

export default async function PersonCompetencyPage({
  params,
}: {
  params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  const label = PERSON_LABELS[personId] ?? personId;

  const data = await withSession(async (sessionToken) => {
    try {
      return {
        status: 'fulfilled' as const,
        value: await fetchMes2PersonCompetency(sessionToken, personId),
      };
    } catch (error) {
      if (error instanceof ForgeOpsApiError && error.status === 404) {
        return { status: 'missing' as const };
      }
      return { status: 'rejected' as const, reason: error };
    }
  }, `/competency/people/${personId}`);

  if (data.status === 'missing') notFound();

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1400 }}>
      <PageHeading
        title="PERSON COMPETENCY"
        meta={label}
        right={
          <Link
            href="/competency"
            style={{ font: '600 10px var(--mono)', color: 'var(--color-accent-800)' }}
          >
            ← Competency matrix
          </Link>
        }
      />

      {data.status === 'rejected' ? (
        <AdapterOfflineState detail="MES2 person competency read failed. Attainments are not inferred from directory skills JSON." />
      ) : (
        <>
          <Panel style={{ marginBottom: 14 }}>
            <PanelHeader
              title="QUALIFICATIONS"
              meta={`${data.value.qualifications.length} attainment${data.value.qualifications.length === 1 ? '' : 's'}`}
            />
            {data.value.qualifications.length === 0 ? (
              <EmptyState
                heading="No attainments for this person"
                detail="Person competency is projected from MES2 qualification rows, not from Person.skillsAndQualifications."
                icon="users"
              />
            ) : (
              <>
                <div
                  className="fo-row fo-row-head"
                  style={{
                    gridTemplateColumns: 'minmax(160px,1fr) 110px 160px 120px 120px',
                    gap: '0 12px',
                  }}
                >
                  <span>SCOPE REVISION</span>
                  <span>STATUS</span>
                  <span>EFFECTIVE</span>
                  <span>EXPIRES</span>
                  <span>EVIDENCE</span>
                </div>
                {data.value.qualifications.map((qualification) => (
                  <div
                    key={qualification.id}
                    className="fo-row"
                    style={{
                      gridTemplateColumns: 'minmax(160px,1fr) 110px 160px 120px 120px',
                      gap: '0 12px',
                    }}
                  >
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      {qualification.scopeRevisionId}
                    </span>
                    <StateChip
                      label={qualification.status}
                      tone={toneForState(qualification.status)}
                    />
                    <span style={{ font: '500 10px var(--mono)' }}>
                      {qualification.effectiveAt}
                    </span>
                    <span style={{ font: '500 10px var(--mono)' }}>
                      {qualification.expiresAt ?? 'NO EXPIRY'}
                    </span>
                    <span style={{ font: '600 10px var(--mono)' }}>
                      {qualification.evidenceRequired
                        ? qualification.evidenceSatisfied
                          ? 'SATISFIED'
                          : 'REQUIRED'
                        : 'N/A'}
                    </span>
                    <QualificationLifecycleForm qualificationId={qualification.id} />
                  </div>
                ))}
              </>
            )}
          </Panel>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
              gap: 14,
            }}
          >
            <Panel>
              <PanelHeader
                title="EVIDENCE LINKS"
                meta={`${data.value.evidence.length} link${data.value.evidence.length === 1 ? '' : 's'}`}
              />
              {data.value.evidence.length === 0 ? (
                <EmptyState
                  heading="No bound evidence"
                  detail="Evidence uses existing EvidenceRecord rows; MES2 only stores the link."
                  icon="hash"
                />
              ) : (
                data.value.evidence.map((row) => (
                  <div
                    key={row.id}
                    className="fo-row"
                    style={{
                      gridTemplateColumns: 'minmax(140px,1fr) minmax(160px,1.2fr)',
                      gap: '0 12px',
                    }}
                  >
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      {row.evidenceRecordId}
                    </span>
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      {row.contentDigestSha256}
                    </span>
                  </div>
                ))
              )}
            </Panel>

            <Panel>
              <PanelHeader
                title="DEPUTY DELEGATIONS"
                meta={`${data.value.delegations.length} delegation${data.value.delegations.length === 1 ? '' : 's'}`}
              />
              {data.value.delegations.length === 0 ? (
                <EmptyState
                  heading="No deputy delegations"
                  detail="Delegation windows are append-only and re-checked at authorization time."
                  icon="branch"
                />
              ) : (
                data.value.delegations.map((delegation) => (
                  <div
                    key={delegation.id}
                    className="fo-row"
                    style={{
                      gridTemplateColumns: 'minmax(120px,1fr) minmax(120px,1fr) 120px',
                      gap: '0 12px',
                    }}
                  >
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      principal {delegation.principalPersonId}
                    </span>
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      deputy {delegation.deputyPersonId}
                    </span>
                    <span style={{ font: '600 10px var(--mono)' }}>
                      {delegation.revokedAt ? 'REVOKED' : 'ACTIVE WINDOW'}
                    </span>
                  </div>
                ))
              )}
            </Panel>
          </div>
        </>
      )}
    </section>
  );
}
