// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

import { AuthenticatedCockpitShell } from '../../components/cockpit/authenticated-shell';

import '../../components/cockpit/cockpit.css';

export const dynamic = 'force-dynamic';

export default function CockpitLayout({ children }: { children: ReactNode }) {
  return <AuthenticatedCockpitShell>{children}</AuthenticatedCockpitShell>;
}
