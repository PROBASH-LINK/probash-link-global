import { destinations, marketFilters, marketPath } from "../config/discovery";
const name = "plg_application_return";
function publicApplication(value: string) {
  const [path, search = ""] = value.split("?", 2);
  const country = destinations.find(
    (d) => d.id === new URLSearchParams(search).get("country"),
  );
  const suffix = country ? "?country=" + country.id : "";
  if (
    /^\/(jobs|careers)\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(path)
  )
    return marketPath(path, marketFilters(new URLSearchParams(search), { freeText: false }));
  return /^\/request\/(travel|ticketing|pilgrimage|digital)$/.test(path)
    ? path + suffix
    : null;
}
export function saveApplicationReturn(request: Request, headers: Headers) {
  const url = new URL(request.url);
  const path = publicApplication(url.pathname + url.search);
  if (path)
    headers.append(
      "Set-Cookie",
      name +
        "=" +
        encodeURIComponent(path) +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=600" +
        (url.protocol === "https:" ? "; Secure" : ""),
    );
}
export function takeApplicationReturn(request: Request, headers: Headers) {
  const raw = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(name + "="));
  if (!raw) return null;
  headers.append(
    "Set-Cookie",
    name + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  );
  try {
    return publicApplication(decodeURIComponent(raw.slice(name.length + 1)));
  } catch {
    return null;
  }
}
