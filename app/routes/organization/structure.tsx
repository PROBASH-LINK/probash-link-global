import { LocalText } from "../../components/Language";
import { randomUUID } from "node:crypto";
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
type Unit = {
  id: string;
  kind: "branch" | "department";
  parent: string | null;
  name: string;
  active: boolean;
  revision: number;
};
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  if (!z.uuid().safeParse(params.org).success)
    throw data("Organization unavailable", { status: 404, headers });
  let r = await client.rpc("global_structure_desk", { target: params.org });
  const limited=r.error?.code==="42501";
  if(limited)r=await client.rpc("global_unit_name_desk",{target:params.org});
  if (r.error)
    throw data("Organization structure unavailable", {
      status: r.error.code === "42501" ? 403 : 503,
      headers,
    });
  return data(
    {
      limited,
      units: r.data as Unit[],
      org: params.org!,
      branchId: randomUUID(),
      departmentId: randomUUID(),
    },
    { headers },
  );
}
const command = z.object({
  unit: z.uuid(),
  operation: z.enum(["branch", "department", "rename", "archive", "scoped_rename"]),
  name: z.string().trim().min(2).max(120).optional(),
  parent: z.uuid().optional(),
  revision: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
});
export async function action({ request, params }: ActionFunctionArgs) {
  const parsed = command.safeParse(await posted(request));
  const { client, headers } = await member(request);
  if (!parsed.success || !z.uuid().safeParse(params.org).success)
    return data(
      { message: "Check the name and branch selection." },
      { status: 400, headers },
    );
  const x = parsed.data;
  const r = x.operation==="scoped_rename" ? await client.rpc("global_unit_name_change",{target:params.org,unit:x.unit,expected:x.revision,label:x.name}) : await client.rpc("global_structure_change", {
    target: params.org,
    unit: x.unit,
    operation: x.operation,
    label: x.name ?? null,
    parent: x.parent ?? null,
    expected: x.revision,
  });
  if (r.error) {
    const denied = r.error.code === "42501";
    return data(
      {
        message: r.error.message === "Contract capacity reached"
          ? "The organization's active branch limit is full. Review the subscription before opening another branch."
          : denied
          ? "Access unavailable."
          : "The change could not be saved. Check for a duplicate name, a newer revision, or active departments.",
      },
      { status: denied ? 403 : 409, headers },
    );
  }
  return data({ message: "Organization structure saved." }, { headers });
}
function Editing({ unit,limited=false }: { unit: Unit; limited?:boolean }) {
  return (
    <details>
      <summary><LocalText value={"Manage"} /> {unit.name}</summary>
      <Form method="post">
        <input type="hidden" name="unit" value={unit.id} />
        <input type="hidden" name="revision" value={unit.revision} />
        <label>
          <LocalText value={"New name"} />
          <input
            name="name"
            defaultValue={unit.name}
            minLength={2}
            maxLength={120}
            required
          />
        </label>
        <button name="operation" value={limited?"scoped_rename":"rename"}>
          <LocalText value={"Rename"} />
        </button>
      </Form>
      {!limited && <Form method="post">
        <input type="hidden" name="unit" value={unit.id} />
        <input type="hidden" name="revision" value={unit.revision} />
        <button name="operation" value="archive">
          <LocalText value={"Archive"} /> {unit.kind}
        </button>
      </Form>}
    </details>
  );
}
export default function Structure() {
  const { units, org, branchId, departmentId, limited } = useLoaderData<typeof loader>(),
    res = useActionData<typeof action>();
  if(limited)return <section className="wrap page narrow"><Link to={"/organization/"+org}><LocalText value={"Organization workspace"} /></Link>
    <h1><LocalText value={"Assigned branch and department names"} /></h1>{res && <p role="status"><LocalText value={res.message} /></p>}
    {units.map(u=><article className="card" key={u.id}><h2>{u.name}</h2><Editing unit={u} limited/></article>)}</section>;
  const branches = units.filter((u) => u.kind === "branch" && u.active),
    archived = units.filter((u) => !u.active);
  return (
    <section className="wrap page narrow">
      <Link to={"/organization/" + org}><LocalText value={"← Organization workspace"} /></Link>
      <h1><LocalText value={"Branches and departments"} /></h1>
      {res && <p role="status"><LocalText value={res.message} /></p>}
      <Form method="post">
        <input type="hidden" name="unit" value={branchId} />
        <input type="hidden" name="revision" value="0" />
        <label>
          <LocalText value={"Branch name"} />
          <input name="name" required minLength={2} maxLength={120} />
        </label>
        <button name="operation" value="branch">
          <LocalText value={"Add branch"} />
        </button>
      </Form>
      {branches.length > 0 && (
        <Form method="post">
          <input type="hidden" name="unit" value={departmentId} />
          <input type="hidden" name="revision" value="0" />
          <label>
            <LocalText value={"Branch"} />
            <select name="parent">
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <LocalText value={"Department name"} />
            <input name="name" required minLength={2} maxLength={120} />
          </label>
          <button name="operation" value="department">
            <LocalText value={"Add department"} />
          </button>
        </Form>
      )}
      {!branches.length && <p><LocalText value={"No active branches."} /></p>}
      {branches.map((b) => (
        <article className="card" key={b.id}>
          <h2>{b.name}</h2>
          <Editing unit={b} />
          {units
            .filter((d) => d.active && d.parent === b.id)
            .map((d) => (
              <div key={d.id}>
                <h3>{d.name}</h3>
                <Editing unit={d} />
              </div>
            ))}
        </article>
      ))}
      {archived.length > 0 && (
        <details>
          <summary><LocalText value={"Archived units"} /></summary>
          <ul>
            {archived.map((u) => (
              <li key={u.id}>
                {u.name} · {u.kind}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
