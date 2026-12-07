import { useLabel, LocalText } from "../../components/Language";
import { data, Form, Link, useActionData, useLoaderData, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";

type Desk = {
  employees: { id: string; name: string | null; designation: string | null; unit: string | null; revision: number }[];
  units: { id: string; name: string }[];
};

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (!z.uuid().safeParse(params.org).success) throw data("Organization unavailable", { status: 404, headers });
  const result = await client.rpc("global_placement_desk", { target: params.org });
  if (result.error) throw data("Staff assignments unavailable", {
    status: result.error.code === "42501" ? 403 : 503, headers,
  });
  return data({ desk: result.data as Desk, org: params.org }, { headers });
}

const placement = z.object({
  employee: z.uuid(),
  destination: z.union([z.uuid(), z.literal("")]),
  revision: z.string().regex(/^\d{1,9}$/).transform(Number),
});

export async function action({ request, params }: ActionFunctionArgs) {
  const { client, headers } = await member(request);
  const form = placement.safeParse(await posted(request));
  if (!form.success || !z.uuid().safeParse(params.org).success) {
    return data({ message: "Choose a valid employee and location." }, { headers, status: 400 });
  }
  const result = await client.rpc("global_place_employee", {
    target: params.org, employee: form.data.employee,
    destination: form.data.destination || null, expected: form.data.revision,
  });
  if (result.error) {
    const conflict = result.error.code === "40001";
    return data({ message: conflict ? "This assignment changed. Refresh before saving." : "The assignment could not be saved." },
      { headers, status: conflict ? 409 : result.error.code === "42501" ? 403 : 503 });
  }
  return data({ message: "Employee assignment saved." }, { headers });
}

export default function EmployeePlacement() {
  const operationalLabel = useLabel();
  const { desk, org } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return <section className="wrap page narrow">
    <Link to={"/organization/" + org}><LocalText value={"← Organization workspace"} /></Link>
    <h1><LocalText value={"Staff assignments"} /></h1>
    {result && <p role="status">{operationalLabel(result.message ?? "")}</p>}
    {!desk.employees.length && <p><LocalText value={"No active employees available for assignment."} /></p>}
    {desk.employees.map(employee => (
      <article className="card" key={employee.id}>
        <h2>{employee.name || operationalLabel("Member ") + employee.id}</h2>
        {employee.designation && <p>{employee.designation}</p>}
        <Form method="post">
          <input type="hidden" name="employee" value={employee.id} />
          <input type="hidden" name="revision" value={employee.revision} />
          <label><LocalText value={"Assigned location"} />
            <select name="destination" defaultValue={employee.unit ?? ""} key={employee.revision}>
              <option value=""><LocalText value={"Organization only"} /></option>
              {desk.units.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
            </select>
          </label>
          <button className="button"><LocalText value={"Save assignment"} /></button>
        </Form>
      </article>
    ))}
  </section>;
}
