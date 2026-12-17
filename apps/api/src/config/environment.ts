// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { config } from 'dotenv';
import { resolve } from 'node:path';

const explicitEnvironmentFile = process.env['FORGEOPS_ENV_FILE'];
const defaultEnvironmentFile = resolve(process.cwd(), '../../.env');

config({
  path: explicitEnvironmentFile ?? defaultEnvironmentFile,
  quiet: true,
});
