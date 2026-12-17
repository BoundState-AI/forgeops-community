// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

import { AuthenticatedCockpitShell } from '../components/cockpit/authenticated-shell';

import '../components/cockpit/cockpit.css';

export function LegacyCockpitLayout({ children }: { readonly children: ReactNode }) {
  return (
    <AuthenticatedCockpitShell>
      <div className="fo-legacy-surface">{children}</div>
    </AuthenticatedCockpitShell>
  );
}
