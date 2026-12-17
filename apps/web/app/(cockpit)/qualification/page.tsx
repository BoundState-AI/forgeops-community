// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function QualificationPage() {
  return (
    <ProjectModuleDirectory
      title="QUALIFICATION"
      meta="requirements · deviations · independent review · G4 claim"
      description="Qualification packages are pilot-scoped and remain separate from production release. Select the project and pilot whose package you intend to review."
      actionLabel="Select pilot"
      hrefForProject={(project) => `/projects/${encodeURIComponent(project.id)}/process-assurance`}
    />
  );
}
