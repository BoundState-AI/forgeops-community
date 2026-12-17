# ForgeOps Community

Follow an engineering request from intake through manufacturing, inspection and review.
ForgeOps keeps the work item, traveler, decisions and supporting evidence connected
so the next person can see what happened and what still needs attention.

**Run a fictional workshop on your computer.** The source is available under
[Apache 2.0](LICENSE). No subscription, cloud account or model key is needed.

## Start the workshop

Install Git, Node.js 24, pnpm 11.17.0 and Docker with the Compose v2 plugin.
Start Docker in Linux container mode. Use a short local folder on Windows.
The first run downloads dependencies and the PostgreSQL image, applies the
database migrations, seeds the workshop and builds the apps. Allow several minutes.

```powershell
git clone https://github.com/BoundState-AI/forgeops-community.git
Set-Location forgeops-community
node tools/community.mjs
```

1. Wait for **Workshop ready**. Open [ForgeOps on this computer](http://127.0.0.1:3200).
2. Open the local `.env.community` file in a text editor. Copy only the value of `WORKSHOP_LOGIN` after the equals sign. Keep this file private.
3. Sign in as `erin.engineer@synthetic.invalid`. Open **Work Queue** to inspect a request, its owner and its history.
4. Open **Travelers** to explore operations, then **Traceability** to follow the records. Some actions depend on your role. Use **Directory** to sign out.

The seeded accounts share the generated workshop password. To explore a different
role, sign in as `manny.manufacturing@synthetic.invalid` or `quinn.quality@synthetic.invalid`.
These identities simulate a team on **one trusted computer**. Anyone with the
password can change roles. Keep the service on loopback and use fictional data only.

### Stop and resume

Press Ctrl+C in the running terminal, then run `node tools/community.mjs stop`
to stop PostgreSQL. Repeat `node tools/community.mjs` from the same folder to
start again. The launcher keeps the named database volume and seeds it only
on the initial setup. Keep the settings file with that installation.

The launcher uses ports 3200, 4200 and 55447 on 127.0.0.1. If a port is busy,
identify the other service before retrying. Use one checkout at a time. The
Compose project name is `forgeops-community`. Uploaded fictional files and the
simulated ERP snapshot stay in `.local/` on this computer. The API uses the test
profile and local storage. Do not point this schema or the
test commands at an existing project database.

## What's here

| Area              | Try it                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| Work and projects | Triage a request, assign work, review priority conflicts and follow dependencies.                 |
| Requirements      | Inspect a revision, review tailoring decisions and identify evidence gaps.                        |
| Manufacturing     | Follow a traveler, review competency, equipment and supplier records, and track a nonconformance. |
| Evidence          | Inspect traceability, decision history, baselines and review packages.                            |

Read the [workflow guide](docs/workflows.md) for the checks behind each record.

This is a self-hosted development sandbox. The sample records provide no real
material properties, process limits or engineering approvals. Production release
is disabled in the process assurance workflow. Keep real customer records,
regulated data and operational equipment out of the workshop. The local setup
requires no hosted integrations. The included adapters and simulated actions
demonstrate workflow behavior only.

## Development

The Next.js web interface lives in `apps/web`, the NestJS API in `apps/api`
and the PostgreSQL schema in `apps/api/prisma`. Shared contracts live in
`packages/shared` and decision rules in `packages/policy`.

See [contributing](CONTRIBUTING.md), [security](SECURITY.md),
[third-party notices](THIRD_PARTY.md) and [the license](LICENSE).
The software is provided as is. No support contract is included.
