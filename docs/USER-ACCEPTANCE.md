# PROBASH LINK GLOBAL final user acceptance

Baseline `ce72930`. Local UAT uses the existing [VS Code preview](http://localhost:5175). The [requirements matrix](REQUIREMENTS-MATRIX.md) and [approved acceptance criteria](ACCEPTANCE-TESTS.md) provide the business criteria and earlier engineering evidence. A local user decision applies to the observed journey, in the stated session and data environment.

## Local UAT checklist

| Order | Journey and acceptance observation | HIRU decision |
| --- | --- | --- |
| 1 | **Public website.** From Home, change the hero scene and open and close Explore. Follow Work permits through Saudi Arabia and Warehouse worker to filtered opportunities, then open a clearly labelled training opportunity from Home. Review the footer's Privacy link, Contact page and the directory's RL verification view. Review the navigation and layout on the current device. | **Awaiting review.** These paths opened in actual Chrome on the running preview. The browser exercised the hero selector and Escape dismissal and preserved the country and profession filters. Job and contact forms were viewed. |
| 2 | **Executive dashboards.** Open the [executive desk](http://localhost:5175/executive) in HIRU's existing DMD session. Review office and portfolio context, permissions, proposal visibility, learning and report navigation. Review the Founder desk in an independently authorized existing session. Use the isolated two-organization evidence for branches absent from the connected DMD portfolio. | Queued after public review. |
| 3 | **Role-based workspaces.** Start at [My workspaces](http://localhost:5175/workspace). Follow the actor's authorized sidebar and actions through organization/branch administration, HR and staff, Finance, recruitment and client tracking, processing and providers, overseas representative and employer, service/travel/pilgrimage partners, and complaint investigation. Use existing isolated fixtures for ordinary roles and confirm their own case and actor boundaries. | Queued. Fixture observations and live account observations are recorded separately. |
| 4 | **Complete workflow trials.** Follow the module bundles below in order. Record the original action, the next actor's view and the outcome through the existing test case. | Queued. |

### Modules and end-to-end outcomes

| Order | Approved modules | What the user should observe |
| --- | --- | --- |
| A | M01–M05 · Identity, governance, organizations, permissions, subscriptions | Open the appropriate workspace from an existing verified session. Follow the organization and role decision to bounded access, then verify what the permitted user sees when an entitlement changes. |
| B | M06–M09 · Agreements, orders, campaigns, CRM | Follow the test agreement to a consented enquiry, correct tenant/handler, service quote and authorized acceptance or escalation. |
| C | M10–M12 · Employer demand, applicant portal, documents and custody | Follow published demand to an application, owner-visible tracking and protected document or custody history. |
| D | M13–M19 · Assessments, processing, clearance, departure, receiving, employment and closure | Follow the same synthetic case through recorded medical payment and assessment, evidence approvals, visa/clearance, ticket and departure, assigned airport receiving and employment verification. Review permitted closure and exception or complaint behavior. |
| E | M20–M22 · Finance, HRMS, complaints | Follow separate posting and reconciliation, an employee action under its own scope, and an independent complaint or appeal outcome. |
| F | M23–M25 · Travel, pilgrimage, brand and digital services | Follow approved ticket change or cancellation with consent and reconciliation, a pilgrimage service, and a digital-delivery decision against the approved terms. Review domain branding using its available fixture evidence. |
| G | M26–M28 · Reporting, assistant, audit and recovery | Compare a saved synthetic report with its source and export, use an approved assistant command with its confirmation step, and match each action to its audit or recovery evidence. |

## Findings and decisions

The public browser walkthrough reached the National RL verification view with the official OEP handoff. Hosted National RL dataset acceptance remains separately gated. No confirmed new defect was observed in the public actions covered above. No HIRU acceptance decision has been recorded yet.

Record confirmed findings and decisions here using the affected journey, observed behavior and environment, expected outcome, decision and any verified fix.

## Hosted and production acceptance

- **Hosted acceptance** uses separately authorized existing sessions, verified provider/authority evidence and the approved recovery destination. See the [release checklist](RELEASE-CHECKLIST.md) for the named open gates. Local observations and isolated synthetic outcomes remain in the local checklist above.
- **Production acceptance** requires the exact approved destination and release decision. Current status is awaiting approval.
