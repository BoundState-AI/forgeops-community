// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function ProcessEnvelopesPage() {
  return (
    <ProjectModuleDirectory
      title="PROCESS ENVELOPES"
      meta="equipment · setpoints · measured actuals · G2 evidence"
      description="Process envelopes belong to a project pilot. Select the project, then its pilot, to inspect observed and development envelopes without combining unrelated process contexts."
      actionLabel="Select pilot"
      hrefForProject={(project) => `/projects/${encodeURIComponent(project.id)}/process-assurance`}
    />
  );
}
