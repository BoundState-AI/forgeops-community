# Contributing

Use a focused pull request with a fictional example, expected behavior and the
tests you ran. Submit only material you can share under the repository license.
Remove identifying information from logs and screenshots. Keep environment
files, data exports and built applications out of Git.

## Verification

Use Node.js 24 and pnpm 11.17.0. Start in a clean development checkout.

```powershell
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
```

The [verification workflow](.github/workflows/ci.yml) shows the complete sequence.
Integration and browser tests mutate data, including role assignments and audit fixtures.
Run them only in an empty disposable PostgreSQL 16 database. The workflow provisions
its own test service. Keep it separate from your workshop and any persistent data.
Never set the disposable database flag on a server you want to keep.

For workflow changes, include a successful example and a rejected case.
Test permission boundaries, cross-organization access and audit history.
Preserve previously applied migrations. Add a new migration for schema changes.
Have a human review changes to authorization, marking, isolation and audit behavior.
Report unexpected access or disclosure through the [security policy](SECURITY.md).
