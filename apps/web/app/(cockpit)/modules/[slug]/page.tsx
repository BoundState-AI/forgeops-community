// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { notFound, redirect } from 'next/navigation';

import { LEGACY_MODULE_ROUTES } from '../../../../components/cockpit/surface-registry';

export const dynamic = 'force-dynamic';

export default async function LegacyModuleRedirectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const destination = LEGACY_MODULE_ROUTES[slug];
  if (destination === undefined) {
    notFound();
  }
  redirect(destination);
}
