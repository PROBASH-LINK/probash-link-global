import { useLabel } from "../../components/Language";
import {
  Form,
  useActionData,
  useLoaderData,
  data,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { randomUUID } from "node:crypto";
import { contact, contactIntakeAvailable, posted } from "../../.server/platform";
import { contactInput } from "../../core/validation/forms";
export function loader({ request }: LoaderFunctionArgs) {
  return {
    available: contactIntakeAvailable(request),
    key: randomUUID(),
    topic: new URL(request.url).searchParams.get("topic"),
  };
}
export async function action({ request }: ActionFunctionArgs) {
  if (!contactIntakeAvailable(request)) {
    return data({ ok: false, message: "Contact intake is temporarily unavailable." }, { status: 503 });
  }
  const input = contactInput.safeParse(await posted(request));
  if (!input.success)
    return data(
      { ok: false, message: "Check the email, subject and consent fields." },
      { status: 400 },
    );
  try {
    await contact(request, input.data);
  } catch (error) {
    const limited = (error as { code?: string }).code === "PL429";
    return data(
      {
        ok: false,
        message: limited
          ? "Too many requests. Try again after ten minutes."
          : "Contact intake is temporarily unavailable.",
      },
      { status: limited ? 429 : 503 },
    );
  }
  return {
    ok: true,
    message: "Your enquiry was recorded in the local workspace.",
  };
}
export default function Contact() {
  const label = useLabel();
  const x = useLoaderData<typeof loader>(),
    result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <p className="eyebrow">{label("Support & partnerships")}</p>
      <h1>{label("Contact the team")}</h1>
      {x.available && <p className="lead">{label("Choose a topic and leave a short enquiry. Use a fictional address in this local preview.")}</p>}
      {!x.available ? (
        <p role="status">{label("Contact intake is temporarily unavailable.")}</p>
      ) : result?.ok ? (
        <div className="notice" role="status">
          {label(result.message)}
        </div>
      ) : (
        <Form method="post">
          <input type="hidden" name="key" value={x.key} />
          <label>{label("Topic")}<select name="topic" defaultValue={x.topic ?? "support"}>
              <option value="support">{label("Support")}</option>
              <option value="partnership">{label("Business partnerships")}</option>
              <option value="subscription">{label("Subscription enquiry")}</option>
            </select>
          </label>
          <label>{label("Reply email")}<input type="email" name="email" maxLength={254} required />
          </label>
          <label>{label("Subject")}<input name="subject" minLength={4} maxLength={140} required />
          </label>
          <label className="check">
            <input type="checkbox" name="consent" value="yes" required />{label("I agree to store this enquiry for follow-up.")}</label>
          {result && <p role="alert">{label(result.message ?? "")}</p>}
          <button className="button">{label("Submit enquiry →")}</button>
        </Form>
      )}
    </section>
  );
}
