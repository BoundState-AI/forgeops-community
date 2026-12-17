// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export interface ProjectSetupActionState {
  status: 'idle' | 'error';
  message: string;
}

export const INITIAL_PROJECT_SETUP_ACTION_STATE: ProjectSetupActionState = {
  status: 'idle',
  message: '',
};
