// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function ReadinessPage() {
  return (
    <ProjectModuleDirectory
      title="READINESS"
      meta="pre-spray evidence · independent review · G3 release"
      description="Readiness reviews are pilot-scoped. Select the project and pilot whose pre-spray record you intend to evaluate."
      actionLabel="Select pilot"
      hrefForProject={(project) => `/projects/${encodeURIComponent(project.id)}/process-assurance`}
    />
  );
}
