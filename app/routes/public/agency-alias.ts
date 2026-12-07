import { redirect, type LoaderFunctionArgs } from "react-router";
import { catalog } from "../../.server/platform";

const originalAgencyNames: Record<string, string[]> = {
  alislah: ["AL ISLAH INTERNATIONAL"],
  srp: ["SRP INTERNATIONAL"],
  thawabet: ["THAWABET RECRUITING AGENCY"],
  mahmuda: ["MAHMUDA GLOBAL"],
  ayman: ["FLY AYMAN", "FLYAYMAN"],
};

export async function loader({ params, request }: LoaderFunctionArgs) {
  if (!params.id) return redirect("/directory" + new URL(request.url).search);
  const { organizations } = await catalog(request);
  const alias = Object.hasOwn(originalAgencyNames, params.id)
    ? originalAgencyNames[params.id]
    : [];
  const matches = organizations.filter((organization) =>
    organization.id === params.id || alias.includes(organization.name.trim().toUpperCase()),
  );
  return redirect(matches.length === 1 ? "/directory/" + matches[0].id : "/directory");
}
