// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

import { resolveWebCommitId } from '../../lib/deployment-revision';
import {
  fetchApiDeployment,
  fetchNotificationDigest,
  fetchPrincipal,
} from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';
import { TourProvider } from '../tour/provider';
import { CockpitShell } from './shell';

export async function AuthenticatedCockpitShell({ children }: { readonly children: ReactNode }) {
  const { principal, unreadCount, apiCommitId } = await withSession(async (sessionToken) => {
    const principal = await fetchPrincipal(sessionToken);

    let unreadCount: number | undefined;
    try {
      unreadCount = (await fetchNotificationDigest(sessionToken)).unreadCount;
    } catch {
      // Notification chrome is non-load-bearing. An unavailable digest must not
      // prevent the operator from reaching the governed application surface.
      unreadCount = undefined;
    }

    let apiCommitId: string | null = null;
    try {
      apiCommitId = (await fetchApiDeployment(sessionToken)).deployment.commitId;
    } catch {
      // Runtime identity is diagnostic chrome. An unavailable health endpoint is
      // rendered as unknown and must not block access to governed work.
    }

    return { principal, unreadCount, apiCommitId };
  }, '/command');

  return (
    <TourProvider principal={{ roleKeys: principal.roleKeys }}>
      <CockpitShell
        principal={{ displayName: principal.displayName, roleKeys: principal.roleKeys }}
        notificationCount={unreadCount}
        deployment={{ webCommitId: resolveWebCommitId(), apiCommitId }}
      >
        {children}
      </CockpitShell>
    </TourProvider>
  );
}
