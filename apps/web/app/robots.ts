// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}
