// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE_METADATA = 'forgeops:public-route';

export const PublicRoute = () => SetMetadata(PUBLIC_ROUTE_METADATA, true);
