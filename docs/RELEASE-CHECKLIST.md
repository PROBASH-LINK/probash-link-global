# GLOBAL V3.5 release approval checklist

| Gate | Evidence or action |
| --- | --- |
| Local candidate | Review the committed diff from 765a7bd on release/v3.5-rc. Use WORK-CHECKPOINT.md for the exact verified results. |
| Product acceptance | Use the existing [requirements matrix](REQUIREMENTS-MATRIX.md) for every open ID, owner and acceptance criterion. Record independent report, device, recovery and two-tenant evidence there. |
| GitHub | Owner will supply the exact GLOBAL repository and approve the target branch. Confirm repository ownership and protected review rules before any push. |
| Vercel | Owner will supply the team, project and exact HTTPS preview origin. Keep automatic Git deployments disabled. Project root is the repository root, Node 24, React Router SSR and npm run build. |
| Preview authentication | In the approved Preview environment set PLG_PREVIEW_ORIGIN to the exact HTTPS origin, SUPABASE_URL to the authorized dev project and SUPABASE_PUBLISHABLE_KEY to its matching publishable key. Keep credentials in the host settings. Add only the exact preview /auth/callback URL to the dev Auth redirect allowlist. Keep Google provider callback at the dev Supabase Auth endpoint. |
| Hosted contact | The current contact intake requires its local restricted database role. Verify a separately authorized hosted intake connection and trusted rate limiting before opening contact submissions to the public. |
| Preview acceptance | After explicit preview approval, verify secure session cookies, Google callback, MFA, both executive roles, independent tenant permissions, private file access, reports and representative forms against the approved dev project. |
| Production decision | Obtain separate sign-off for the destination, data environment, open requirements, recovery evidence, DNS and release commit. Keep paid AI and external delivery disabled until specifically approved. |

The Vercel configuration disables automatic Git deployments on every branch. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)
