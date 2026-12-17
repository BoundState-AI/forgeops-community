// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { notFound, redirect } from 'next/navigation';

import { TOUR_CATALOG } from '../../../../components/tour/catalog';
import { fetchPrincipal } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';

export default async function GuidedTourEntryPage({
  params,
}: {
  readonly params: Promise<{ readonly tourId: string; readonly stepId: string }>;
}) {
  const { tourId, stepId } = await params;
  const tour = TOUR_CATALOG.tours.find((candidate) => candidate.id === tourId);
  const step = tour?.steps.find((candidate) => candidate.id === stepId);
  if (tour === undefined || step === undefined) notFound();

  const returnTo = `/tour/${tour.id}/${step.id}`;
  await withSession((sessionToken) => fetchPrincipal(sessionToken), returnTo);
  redirect(`/command?tour=${tour.id}&step=${step.id}`);
}
