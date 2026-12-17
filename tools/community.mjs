// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const settings = '.env.community';
const host = '127.0.0.1';
const api = 'http://127.0.0.1:4200';
const web = 'http://127.0.0.1:3200';
const compose = [
  'compose',
  '-f',
  'compose.yaml',
  '--env-file',
  settings,
  '-p',
  'forgeops-community',
];
// Keep unrelated project, provider and database settings out of the workshop.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(path|home|userprofile|localappdata|appdata|temp|tmp|tmpdir|systemroot|windir|comspec|pathext|programfiles|programdata|homedrive|homepath|pnpm_home|corepack_home|term|lang|xdg_cache_home|xdg_config_home)$/i.test(
      key,
    ),
  ),
);
Object.assign(env, {
  NEXT_TELEMETRY_DISABLED: '1',
  FORGEOPS_CREDENTIALS_ENABLED: 'true',
  FORGEOPS_ENTRA_ENABLED: 'false',
  FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS: 'true',
  FORGEOPS_API_ORIGIN: api,
  NEXT_PUBLIC_API_ORIGIN: api,
  SOURCE_INTAKE_PUBLIC_API_ORIGIN: api,
  WEB_ORIGIN: web,
  API_HOST: host,
  API_PORT: '4200',
  FORGEOPS_TAILORING_ASSISTANT_PROVIDER: 'fake',
  FORGEOPS_ORACLE_EXTRACTION_PROVIDER: 'FAKE',
  FORGEOPS_NOTIFICATIONS_WORKER_ENABLED: 'false',
  FORGEOPS_SOURCE_INTAKE_PRODUCTION_ENABLED: 'false',
  FORGEOPS_ENV_FILE: root + '.env.no-credentials',
  DOTENV_CONFIG_PATH: root + '.env.no-credentials',
});

function run(program, args, environment = env) {
  const result = spawnSync(program, args, { env: environment, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(program + ' failed. See output above.');
}

// Arguments here are fixed by the launcher. Never interpolate CLI input into cmd.
function pnpm(args, environment) {
  if (process.platform === 'win32') {
    run(
      process.env.ComSpec ?? 'cmd.exe',
      ['/d', '/s', '/c', 'pnpm.cmd ' + args.join(' ')],
      environment,
    );
  } else run('pnpm', args, environment);
}

async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, host, () => server.close(resolve));
  });
}

const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}

function serve(args, environment) {
  const child = spawn(process.execPath, args, { env: environment, stdio: 'inherit' });
  children.add(child);
  child.once('error', () => stop(1));
  child.once('exit', (code) => {
    children.delete(child);
    stop(code ?? 1);
  });
}

async function ready(url) {
  for (let attempt = 0; attempt < 90 && !stopping; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // A socket may not be listening yet during startup.
    }
    await delay(500);
  }
  throw new Error('Startup failed at ' + url);
}

async function start() {
  if (process.versions.node.split('.')[0] !== '24') throw new Error('Use Node.js 24.');
  await Promise.all([checkPort(3200), checkPort(4200)]);
  for (const path of ['.', 'apps/api', 'apps/web']) {
    for (const suffix of [
      '',
      '.local',
      '.development',
      '.development.local',
      '.production',
      '.production.local',
    ]) {
      if (existsSync(path + '/.env' + suffix))
        throw new Error('Use a clean checkout without application .env files.');
    }
  }
  const keys = ['WORKSHOP_DB_KEY', 'WORKSHOP_LOGIN', 'WORKSHOP_STORAGE_KEY'];
  if (!existsSync(settings)) {
    writeFileSync(
      settings,
      keys.map((key) => key + '=' + randomBytes(24).toString('hex') + '\n').join(''),
      { flag: 'wx', mode: 0o600 },
    );
  }
  const values = parseEnv(readFileSync(settings, 'utf8'));
  if (keys.some((key) => !/^[a-f0-9]{48}$/.test(values[key])))
    throw new Error('Invalid workshop settings.');
  const db = {
    ...env,
    DATABASE_URL:
      'postgresql://workshop:' + values.WORKSHOP_DB_KEY + '@127.0.0.1:55447/workshop?schema=public',
  };
  pnpm(['install', '--frozen-lockfile']);
  run('docker', [...compose, 'up', '-d', '--wait', 'postgres']);
  pnpm(['db:migrate:deploy'], db);
  const exec = [...compose, 'exec', '-T', '-u', 'postgres', 'postgres'];
  const marker = '/var/lib/postgresql/data/.forgeops-seeded';
  const check = spawnSync('docker', [...exec, 'test', '-f', marker], { env });
  if (check.status === 1) {
    pnpm(['db:seed'], { ...db, FORGEOPS_SEED_ADMIN_PASSWORD: values.WORKSHOP_LOGIN });
    pnpm(['db:verify'], db);
    run('docker', [...exec, 'touch', marker]);
  } else if (check.status !== 0) throw new Error('Could not verify the workshop volume.');
  pnpm(['--filter', '@forgeops/api', 'build']);
  const next = 'apps/web/node_modules/next/dist/bin/next';
  run(process.execPath, [next, 'build', 'apps/web']);
  process.once('SIGINT', () => stop(0));
  process.once('SIGTERM', () => stop(0));
  // The synthetic profile uses the filesystem object store. Keep files local
  // and invalidate outstanding upload capabilities each time we start.
  serve(['apps/api/dist/main.js'], {
    ...db,
    NODE_ENV: 'test',
    SOURCE_INTAKE_CAPABILITY_SECRET: randomBytes(32).toString('hex'),
    SOURCE_INTAKE_LOCAL_ROOT: root + '.local/sources',
    FORGEOPS_MES_ERP_MODE: 'synthetic-json',
    FORGEOPS_MES_ERP_SNAPSHOT_PATH: root + '.local/workshop-erp.json',
  });
  await ready(api + '/api/v1/health/ready');
  serve([next, 'start', 'apps/web', '--hostname', host, '--port', '3200'], env);
  await ready(web);
  console.log(
    'Workshop ready at ' +
      web +
      '\nSign in as erin.engineer@synthetic.invalid with WORKSHOP_LOGIN from .env.community.\nUse Ctrl+C to exit, then node tools/community.mjs stop to stop the database.',
  );
}

try {
  const command = process.argv[2];
  if (command === 'stop') {
    run('docker', [...compose, 'stop']);
  } else if (command === undefined) {
    await start();
  } else throw new Error('Usage: node tools/community.mjs [stop]');
} catch (error) {
  if (!stopping) console.error(error.message);
  stop(1);
}
