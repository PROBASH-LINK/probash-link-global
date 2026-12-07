import { useLabel } from "../../components/Language";
import {
  Form,
  useLoaderData,
  useActionData,
  redirect,
  data,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { randomUUID } from "node:crypto";
import { member, posted } from "../../.server/platform";
import { serviceInput } from "../../core/validation/forms";
import { services } from "../../config/services";
import {destinations} from "../../config/discovery";
function category(value?: string) {
  const id = value ?? "complaint";
  const title =
    id === "complaint"
      ? "Confidential complaint"
      : services.find((s) => s.slug === id)?.name;
  if (!title) throw new Response(null, { status: 404 });
  return { id, title };
}
export async function loader({ request, params }: LoaderFunctionArgs) {
  const x = category(params.category);
  const { headers } = await member(request);
  const country=destinations.find(d=>d.id===new URL(request.url).searchParams.get("country"));
  const subject=country&&["travel","ticketing"].includes(x.id)?x.title+" · "+country.name:"";
  return data({ ...x, subject, key: randomUUID() }, { headers });
}
export async function action({ request, params }: ActionFunctionArgs) {
  const x = category(params.category);
  const form = await posted(request);
  const { client, headers } = await member(request);
  const input = serviceInput.safeParse(form);
  if (!input.success)
    return data(
      { error: "Check the subject and description." },
      { status: 400, headers },
    );
  const { key, title, detail } = input.data;
  const result = await client.rpc("global_request", {
    retry_key: key,
    category: x.id,
    title,
    description: detail,
  });
  if (result.error)
    return data(
      { error: "Unable to record the request." },
      { status: 409, headers },
    );
  return redirect("/track", { headers });
}
export default function RequestForm() {
  const ui = useLabel();
  const x = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <h1>{ui(x.title)}</h1>
      <Form method="post">
        <input type="hidden" name="key" value={x.key} />
        <label>{ui("Subject")}<input name="title" defaultValue={x.subject} required minLength={4} maxLength={140} />
        </label>
        <label>{ui("Description")}<textarea name="detail" required minLength={10} maxLength={3000} />
        </label>
        {result && <p role="alert">{ui(result.error)}</p>}
        <button className="button">{ui("Submit request")}</button>
      </Form>
    </section>
  );
}
