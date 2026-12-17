// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Domain and package cycles make transaction and policy boundaries ambiguous.',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'packages-do-not-import-apps',
      severity: 'error',
      comment: 'Reusable packages are lower-level than deployable applications.',
      from: {
        path: '^packages/',
      },
      to: {
        path: '^apps/',
      },
    },
    {
      name: 'web-does-not-import-api',
      severity: 'error',
      comment: 'The web application consumes the API contract, not API implementation code.',
      from: {
        path: '^apps/web/',
      },
      to: {
        path: '^apps/api/',
      },
    },
    {
      name: 'shared-does-not-import-policy',
      severity: 'error',
      comment:
        'Shared validation is dependency-neutral; policy may depend on shared, not vice versa.',
      from: {
        path: '^packages/shared/',
      },
      to: {
        path: '^packages/policy/',
      },
    },
    {
      name: 'ai-providers-only-through-gateway',
      severity: 'error',
      comment:
        'Production domain modules use AiProviderGateway; raw provider imports could bypass tenant routing and AIExecutionRecord.',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ai/', '\\.spec\\.ts$', '\\.provider\\.ts$'],
      },
      to: {
        path: '^apps/api/src/tailoring/(tailoring-assistant|oracle-extraction)\\.provider\\.ts$',
      },
    },
    {
      name: 'ai-execution-store-owned-by-ai-module',
      severity: 'error',
      comment: 'Only the AI module may append or query AIExecutionRecord provenance.',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ai/', '\\.spec\\.ts$'],
      },
      to: {
        path: '^apps/api/src/ai/(ai-execution\\.store|prisma-ai-execution\\.store)\\.ts$',
      },
    },
    {
      name: 'ai-retrieval-store-and-ranker-private-to-ai-module',
      severity: 'error',
      comment:
        'M3.2 permission-aware retrieval internals are private to the AI module. Feature modules must use AiRetrievalService only.',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ai/', '\\.spec\\.ts$'],
      },
      to: {
        path: '^apps/api/src/ai/(ai-citation\\.resolver|ai-retrieval\\.store|prisma-ai-retrieval\\.store|ai-retrieval\\.ranker)\\.ts$',
      },
    },
    {
      name: 'ai-interaction-internals-private-to-ai-module',
      severity: 'error',
      comment:
        'M3.3 interaction persistence, hashing, and citation revalidation stay private; feature modules may use only the proposal validator port.',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ai/', '\\.spec\\.ts$'],
      },
      to: {
        path: '^apps/api/src/ai/(ai-interaction\\.store|prisma-ai-interaction\\.store|ai-json|ai-citation\\.resolver)\\.ts$',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    exclude: {
      path: '(^|/)(dist|generated|\\.next|coverage|test-results)(/|$)',
    },
    includeOnly: '^(apps|packages)',
    tsConfig: {
      fileName: 'tsconfig.base.json',
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'require', 'node', 'default'],
    },
  },
};
