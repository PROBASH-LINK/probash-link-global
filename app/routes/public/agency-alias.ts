import { redirect, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";

const originalAgencyNames: Record<string, string[]> = {
  alislah: ["AL ISLAH INTERNATIONAL"],
  srp: ["SRP INTERNATIONAL", "S.R.P. INTERNATIONAL LTD."],
  thawabet: ["THAWABET RECRUITING AGENCY"],
  mahmuda: ["MAHMUDA GLOBAL"],
  ayman: ["FLY AYMAN", "FLYAYMAN", "AYMAN TOURS & TRAVELS"],
};

export async function loader({ params, request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (!params.id) return redirect("/directory" + url.search);
  const { organizations } = await catalog(request);
  const alias = Object.hasOwn(originalAgencyNames, params.id)
    ? originalAgencyNames[params.id]
    : [];
  const matches = organizations.filter((organization) =>
    organization.id === params.id || alias.includes(organization.name.trim().toUpperCase()),
  );
  if (matches.length !== 1) return redirect("/directory");
  const section = url.searchParams.get("tab") === "licence" ? "#registration" : "";
  return redirect("/directory/" + matches[0].id + section);
}
