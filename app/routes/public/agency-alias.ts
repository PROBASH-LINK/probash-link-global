import { redirect, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";
import { originalOrganization } from "../../config/original-organizations";

export async function loader({ params, request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (!params.id) return redirect("/directory" + url.search);
  const { organizations } = await catalog(request);
  const original = originalOrganization(params.id);
  const alias = original
    ? [original.legalName.toUpperCase(), ...original.aliases]
    : [];
  const matches = organizations.filter((organization) =>
    organization.id === params.id || alias.includes(organization.name.trim().toUpperCase()),
  );
  if (matches.length !== 1) return redirect("/directory");
  const section = url.searchParams.get("tab") === "licence" ? "#registration" : "";
  return redirect("/directory/" + matches[0].id + section);
}
