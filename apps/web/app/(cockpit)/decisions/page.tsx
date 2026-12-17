// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function DecisionsPage() {
  return (
    <ProjectModuleDirectory
      title="DECISIONS"
      meta="revisioned choices · alternatives · rationale · linked evidence"
      description="Decision records are project-owned. Select the project whose decision register you intend to read or change; ForgeOps will not infer that scope from your last visit."
      actionLabel="Open decisions"
      hrefForProject={(project) =>
        `/projects/${encodeURIComponent(project.id)}/governance#decisions`
      }
    />
  );
}
