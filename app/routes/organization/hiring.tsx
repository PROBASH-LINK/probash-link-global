import { useLabel, LocalText, WorkflowState } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Entry = {
  id: string;
  title: string;
  organization: string;
  revision: number;
  stage: string;
  arrangements: string | null;
  interviewAt: string | null;
  assessment: string | null;
  terms: string | null;
  offerUntil: string | null;
  review: boolean;
  approve: boolean;
  onboard: boolean;
};

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (params.org && !z.uuid().safeParse(params.org).success)
    throw data("Organization unavailable", { status: 404, headers });
  const { data: rows, error } = await client.rpc("global_hiring_desk", {
    target: params.org ?? null,
  });
  if (error)
    throw data("Hiring records unavailable", {
      status: error.code === "42501" ? 403 : 503,
      headers,
    });
  const inviteAccess = params.org && (rows as Entry[]).some(row => row.stage === "onboarded")
    ? await client.rpc("global_hire_invitation_access", { target: params.org })
    : null;
  return data({ rows: rows as Entry[], org: params.org, canInvite: inviteAccess?.data === true }, { headers });
}

const input = z.object({
  application: z.uuid(),
  expected: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
  operation: z.enum([
    "schedule",
    "recommend",
    "waitlist",
    "reject",
    "offer",
    "accept",
    "decline",
    "withdraw",
    "onboard",
    "invite",
  ]),
  note: z.string().trim().max(4000).optional(),
  time: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .optional(),
});
export async function action({ request, params }: ActionFunctionArgs) {
  const fields = input.safeParse(await posted(request));
  const { client, headers } = await member(request);
  const invalid = () =>
    data(
      { message: "Check the decision details and UTC time." },
      { status: 400, headers },
    );
  if (
    !fields.success ||
    (params.org && !z.uuid().safeParse(params.org).success)
  )
    return invalid();
  const { application, expected, operation, note, time } = fields.data;
  if (operation === "invite") {
    const invitation = await client.rpc("global_invite_hire", { target: params.org, application });
    return data({ message: invitation.error ? "Invitation unavailable. Check existing membership and permissions." : "The employee can now accept their staff invitation." },
      { headers, status: invitation.error ? 409 : 200 });
  }
  const eventTime = time ? new Date(time + ":00Z") : null;
  if (
    eventTime &&
    (!Number.isFinite(eventTime.getTime()) ||
      eventTime.toISOString().slice(0, 16) !== time)
  )
    return invalid();
  const { error } = await client.rpc("global_hiring_step", {
    target: params.org ?? null,
    application,
    expected,
    operation,
    note: note ?? null,
    event_time: eventTime?.toISOString() ?? null,
  });
  if (!error) return data({ message: "Decision recorded." }, { headers });
  if (error.code === "40001")
    return data(
      {
        message:
          "This record changed. Review its current stage before trying again.",
      },
      { status: 409, headers },
    );
  if (error.code === "42501")
    return data(
      { message: "This decision is unavailable for this account or stage." },
      { status: 403, headers },
    );
  if (["P0001", "23514"].includes(error.code)) return invalid();
  return data(
    { message: "Unable to save the hiring decision." },
    { status: 503, headers },
  );
}

function RecordId({ entry }: { entry: Entry }) {
  return (
    <>
      <input type="hidden" name="application" value={entry.id} />
      <input type="hidden" name="expected" value={entry.revision} />
    </>
  );
}
function utc(value: string) {
  return new Date(value).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}
export default function Hiring() {
  const operationalLabel = useLabel();
  const { rows, org, canInvite } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return (
    <section className="wrap page">
      <p className="eyebrow">
        {org ? operationalLabel("Organization workspace") : operationalLabel("Applicant workspace")}
      </p>
      <h1>{org ? operationalLabel("Corporate hiring") : operationalLabel("My interviews and offers")}</h1>
      <Link to={org ? "/organization/" + org : "/track"}>
        <LocalText value={"Back to workspace"} />
      </Link>
      {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
      {!rows.length && <p><LocalText value={"No shortlisted career applications."} /></p>}
      {rows.map((entry) => (
        <article className="card" key={entry.id}>
          <h2>{entry.title}</h2>
          <p>
            {entry.organization} · <WorkflowState value={entry.stage.replaceAll("_", " ")} />
          </p>
          <p><LocalText value={"Application reference ·"} /> {entry.id}</p>
          {entry.interviewAt && (
            <p>
              <LocalText value={"Interview ·"} /> {utc(entry.interviewAt)} · {entry.arrangements}
            </p>
          )}
          {entry.assessment && <p><LocalText value={"Internal assessment ·"} /> {entry.assessment}</p>}
          {entry.terms && (
            <>
              <h3><LocalText value={"Offer terms"} /></h3>
              <p>{entry.terms}</p>
              {entry.offerUntil && (
                <p><LocalText value={"Decision deadline ·"} /> {utc(entry.offerUntil)}</p>
              )}
            </>
          )}
          {entry.review &&
            ["shortlisted", "scheduled"].includes(entry.stage) && (
              <Form method="post">
                <RecordId entry={entry} />
                <label>
                  <LocalText value={"Interview time (UTC)"} />
                  <input name="time" type="datetime-local" required />
                </label>
                <label>
                  <LocalText value={"Interview arrangements"} />
                  <textarea
                    name="note"
                    minLength={3}
                    maxLength={500}
                    required
                  />
                </label>
                <button name="operation" value="schedule">
                  {entry.stage === "scheduled"
                    ? operationalLabel("Reschedule interview")
                    : operationalLabel("Schedule interview")}
                </button>
              </Form>
            )}
          {entry.review && entry.stage === "scheduled" && (
            <Form method="post">
              <RecordId entry={entry} />
              <label>
                <LocalText value={"Post-interview assessment"} />
                <textarea
                  name="note"
                  minLength={10}
                  maxLength={2000}
                  required
                />
              </label>
              <label>
                <LocalText value={"Outcome"} />
                <select name="operation">
                  <option value="recommend"><LocalText value={"Recommend for offer"} /></option>
                  <option value="waitlist"><LocalText value={"Place on waiting list"} /></option>
                  <option value="reject"><LocalText value={"Do not select"} /></option>
                </select>
              </label>
              <button><LocalText value={"Record assessment"} /></button>
            </Form>
          )}
          {entry.approve &&
            ["assessed", "waitlisted"].includes(entry.stage) && (
              <Form method="post">
                <RecordId entry={entry} />
                <label>
                  <LocalText value={"Offer terms"} />
                  <textarea
                    name="note"
                    minLength={10}
                    maxLength={4000}
                    required
                  />
                </label>
                <label>
                  <LocalText value={"Offer deadline (UTC)"} />
                  <input name="time" type="datetime-local" required />
                </label>
                <button name="operation" value="offer">
                  <LocalText value={"Approve and issue offer"} />
                </button>
              </Form>
            )}
          {!org && entry.stage === "offered" && (
            <Form method="post">
              <RecordId entry={entry} />
              <button name="operation" value="accept">
                <LocalText value={"Accept offer"} />
              </button>
              <button name="operation" value="decline">
                <LocalText value={"Decline offer"} />
              </button>
            </Form>
          )}
          {!org &&
            [
              "shortlisted",
              "scheduled",
              "assessed",
              "waitlisted",
              "offered",
            ].includes(entry.stage) && (
              <Form method="post">
                <RecordId entry={entry} />
                <button name="operation" value="withdraw">
                  <LocalText value={"Withdraw application"} />
                </button>
              </Form>
            )}
          {canInvite && entry.stage === "onboarded" && (
            <Form method="post">
              <RecordId entry={entry} />
              <button name="operation" value="invite"><LocalText value={"Invite to organization workspace"} /></button>
            </Form>
          )}
          {!org && entry.stage === "onboarded" && <Link to="/employee/invitations"><LocalText value={"View staff invitations"} /></Link>}
          {entry.onboard && entry.stage === "accepted" && (
            <Form method="post">
              <RecordId entry={entry} />
              <label>
                <LocalText value={"Identity verification record reference"} />
                <input name="note" minLength={4} maxLength={180} required />
              </label>
              <button name="operation" value="onboard">
                <LocalText value={"Complete employee onboarding"} />
              </button>
            </Form>
          )}
        </article>
      ))}
    </section>
  );
}
