// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { NotificationIdParamSchema } from '@forgeops/shared';

import { ForgeOpsApiError, markNotificationRead } from '../../lib/forgeops-api';
import { requireSessionToken } from '../../lib/session';

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const notificationId = NotificationIdParamSchema.safeParse(
    `${formData.get('notificationId') ?? ''}`,
  );

  if (!notificationId.success) {
    return;
  }

  try {
    await markNotificationRead(await requireSessionToken(), notificationId.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 401) {
      redirect('/login');
    }

    throw error;
  }

  revalidatePath('/notifications');
}
