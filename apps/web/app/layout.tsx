// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'ForgeOps Community',
    template: '%s · ForgeOps Community',
  },
  description:
    'Manage engineering work, requirements, manufacturing records, evidence, and reviews with ForgeOps Community.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
