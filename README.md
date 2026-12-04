# PROBASH LINK GLOBAL

Independent Windows development workspace for the PROBASH LINK recruitment, travel and organization platform. Use synthetic information in the local preview.

## Run locally

Use PowerShell 7, Node 24 LTS and PostgreSQL 17 for Windows. From this directory:

```powershell
npm ci
./scripts/local-db.ps1
npm run dev
```

Reuse the existing server at http://localhost:5175. The database helper initializes or reuses only this repository's local cluster on 127.0.0.1:55435. It verifies the PostgreSQL data directory and migration checksums before changing schema, uses SCRAM, and keeps generated credentials in a Windows ACL-protected, Git-ignored directory.

## Verification

```powershell
npm run typecheck
npm run lint
npm test
node --test tests/integration/native-db.test.mjs
npm run e2e
npm run build
./scripts/rehearse-recovery.ps1
```

Browser tests require the running preview and installed Chrome. Integration tests use a transaction per test and roll back test identities, changes and audit events. The public contact browser journey saves a synthetic support enquiry. Native database tests exercise RLS and procedures with controlled test claims. Production authentication, token issuance, storage, MFA enrollment and external providers have separate acceptance gates.

## Identity and database configuration

The full local Supabase path uses the official CLI-generated supabase/config.jsonc and isolated ports. To enable browser authentication, provision the isolated local runtime, confirm the correct schema and Google provider, and set .env.local using .env.example. The app accepts only the isolated local API address. The local PostgreSQL rehearsal supplies its own minimal auth schema for testing database claims. Never apply scripts/local-auth-contract.sql to Supabase.

The native public preview uses a role with a read-only catalogue and a single contact-intake command. Local application, review, CRM, custody and governance code checks the real Supabase session before protected access. The [checkpoint](WORK-CHECKPOINT.md) records current verification and blockers. [Business rules](docs/BUSINESS-RULES.md) preserve source-specific evidence and commercial activation conditions.

## Recovery and release

Native recovery rehearsal creates a new uniquely named database inside the isolated development cluster, restores a local archive, compares migration checksums, counts, RLS and selected grants, and retains the restore for inspection. It covers application database objects. Hosted provider identity, encryption, recovery time objectives, Auth configuration and Storage objects need a separate provider-specific recovery rehearsal.

Local acceptance, GitHub release approval, Vercel preview and production authorization are separate gates.