// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import { PageHeading } from '../../../components/cockpit/panel';
import { TailoringProjectDirectory } from '../../../components/cockpit/tailoring-project-directory';
import { fetchProgramPortfolio } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export default async function TailoringHomePage() {
  const portfolio = await withSession(fetchProgramPortfolio);

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1320 }}>
      <PageHeading
        title="REQUIREMENTS TAILORING"
        meta="frozen source corpus → assessment → evidence → gaps → traceability"
        right={
          <Link
            className="fo-btn fo-btn-secondary"
            href="/extraction-runs"
            style={{ textDecoration: 'none' }}
          >
            Extraction history
          </Link>
        }
      />

      <div
        style={{
          border: '1px solid var(--color-divider)',
          borderLeft: '3px solid var(--color-accent)',
          padding: '11px 14px',
          marginBottom: 14,
          background: 'var(--color-accent-100)',
        }}
      >
        <strong>THE TOOL IS ACTIVE.</strong>{' '}
        <span style={{ color: 'var(--neutral)' }}>
          Select a project, then select its frozen requirement set. ForgeOps never guesses which
          corpus governs a project.
        </span>
      </div>

      <TailoringProjectDirectory portfolio={portfolio} />
    </section>
  );
}
