// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export const e2eApiOrigin =
  process.env['FORGEOPS_E2E_API_ORIGIN'] ??
  `http://localhost:${process.env['FORGEOPS_E2E_API_PORT'] ?? '4000'}`;

export const e2eWebOrigin =
  process.env['FORGEOPS_E2E_WEB_ORIGIN'] ??
  `http://localhost:${process.env['FORGEOPS_E2E_WEB_PORT'] ?? '3000'}`;
