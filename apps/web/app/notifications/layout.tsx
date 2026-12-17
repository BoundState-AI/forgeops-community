// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

import { LegacyCockpitLayout } from '../legacy-cockpit-layout';

export default function NotificationsLayout({ children }: { readonly children: ReactNode }) {
  return <LegacyCockpitLayout>{children}</LegacyCockpitLayout>;
}
