// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProjectModuleDirectory } from '../../../components/cockpit/project-module-directory';

export const dynamic = 'force-dynamic';

export default function AdjudicationPage() {
  return (
    <ProjectModuleDirectory
      title="ADJUDICATION"
      meta="bounded claims · human judgment · explicit resolution"
      description="Adjudication sessions are bound to one project and one frozen source context. Select the project before opening or starting a session."
      actionLabel="Open sessions"
      hrefForProject={(project) =>
        `/projects/${encodeURIComponent(project.id)}/adjudication-sessions`
      }
    />
  );
}
