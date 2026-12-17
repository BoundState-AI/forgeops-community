// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function RisksPage() {
  return (
    <ProjectModuleDirectory
      title="RISKS"
      meta="revisioned exposure · mitigation · ownership · disposition"
      description="Risk records are project-owned. Select a project to open its live risk register and preserve the correct authority boundary."
      actionLabel="Open risks"
      hrefForProject={(project) => `/projects/${encodeURIComponent(project.id)}/governance#risks`}
    />
  );
}
