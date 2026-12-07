# GLOBAL V3.5 release approval checklist

| Gate | Evidence or action |
| --- | --- |
| Local candidate | Review the committed diff from 765a7bd on release/v3.5-rc. Use WORK-CHECKPOINT.md for the exact verified results. |
| Product acceptance | Use the existing [requirements matrix](REQUIREMENTS-MATRIX.md) for every open ID, owner and acceptance criterion. Record independent report, device, recovery and two-tenant evidence there. |
| GitHub | Owner will supply the exact GLOBAL repository and approve the target branch. Confirm repository ownership and protected review rules before any push. |
| Vercel | Owner will supply the team, project and exact HTTPS preview origin. Keep automatic Git deployments disabled. Project root is the repository root, Node 24, React Router SSR and npm run build. |
| Preview authentication | In the approved Preview environment set PLG_PREVIEW_ORIGIN to the exact HTTPS origin, SUPABASE_URL to the authorized dev project and SUPABASE_PUBLISHABLE_KEY to its matching publishable key. Keep credentials in the host settings. Add only the exact preview /auth/callback URL to the dev Auth redirect allowlist. Keep Google provider callback at the dev Supabase Auth endpoint. |
| Hosted contact | Hosted Preview and Production show the unavailable notice and reject submissions before reading contact details. Local submissions use the restricted loopback database role. Verify a separately authorized hosted intake connection and trusted rate limiting before opening contact submissions to the public. |
| Preview acceptance | After explicit preview approval, verify secure session cookies, Google callback, MFA, both executive roles, independent tenant permissions, private file access, reports and representative forms against the approved dev project. |
| Production decision | Obtain separate sign-off for the destination, data environment, open requirements, recovery evidence, DNS and release commit. Keep PLG_PAID_AI_ENABLED and external delivery disabled until specifically approved. Paid inference also requires the approved model, server credential and tenant budget reservation. |

The Vercel configuration disables automatic Git deployments on every branch. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)

## Prepared pull request

**Title** — Prepare the GLOBAL V3.5 release candidate for controlled preview

**Head** — `release/v3.5-rc`. The repository and base branch will be supplied by the owner. The local review range starts at `765a7bd`.

**Review summary** — The candidate localizes public and operational workflows, guards Preview Auth redirects and retains React Router server rendering. The release QA preparation creates two independent ordinary applicant and application chains in a separate local database. The VS Code preview continues to use the existing development server.

**Verification** — The application baseline at `bbd6bfa` passed TypeScript, ESLint, 88 unit tests, 51 Chrome tests and the Vercel SSR build. PostgreSQL evidence from the candidate series covers 108 passing checks and one skip. Local QA preparation checked independent ownership, unpublished openings, unconfirmed test identities, absence of elevated privileges and identical IDs on reuse. The subsequent localization delta passed TypeScript, changed-file ESLint and seven affected Chrome scenarios.

**Review decision** — The matrix has 133 of 165 requirements verified, including D14. Review the remaining acceptance criteria before approving publication. The next remote steps, after the owner supplies the destinations, are review of the proposed GitHub base and approval of a Preview-only deployment. The deployment configuration and exact redirect allowlist are specified above.

## Two-tenant Storage acceptance

The local QA manifest is in `.local/release-qa-bbd6bfa.json`. It belongs exclusively to the isolated native database. Its UUIDs and reserved email addresses are local fixtures.

1. For hosted acceptance, use two ordinary mailbox-backed QA accounts on dev project `sbrgxhsbpvtatayizjbg`. Each owner completes verification privately in a separate session. Existing executive sessions keep their governance roles.
2. Reuse approved dev QA organizations and published test openings when available. Otherwise register the two synthetic organizations through `/organizations/register`, obtain the applicable independent approvals and publish one designated QA opening per tenant through the existing workflow.
3. Each ordinary owner applies to their own designated opening through `/jobs/:id`. Use the resulting hosted application and its document workspace with that owner's session. Use synthetic file bytes only. Before creating any objects the verifier checks each authenticated user’s office through global_my_account and requires an explicit null office for both users.
4. Run the existing hosted private-file check with both dev application IDs and private session inputs. Record the owner reads and signed downloads, matching bytes and both peer denials against M12-04. Store session material outside Git and the release evidence.
