import {
  data,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { member, readBody } from "../../.server/platform";
import { ownOrigin } from "../../.server/release-origin";
const limit = 2 * 1024 * 1024;
const bucket = "global-private-avatars";
async function imageType(blob: Blob) {
  const bytes = Buffer.from(await blob.slice(0, 8).arrayBuffer());
  if (bytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return "image/jpeg";
  return null;
}
export async function loader({ request }: LoaderFunctionArgs) {
  const { client, user, headers } = await member(request);
  const { data: file, error } = await client.storage
    .from(bucket)
    .download(user.id + "/profile");
  if (error || !file || file.size > limit)
    throw data("Photo unavailable", { status: 404, headers });
  const type = await imageType(file);
  if (!type) throw data("Photo unavailable", { status: 415, headers });
  headers.set("Content-Type", type);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  return new Response(file, { headers });
}
export async function action({ request }: ActionFunctionArgs) {
  if (!ownOrigin(request)) throw data("Origin unavailable", { status: 403 });
  const { client, user, headers } = await member(request);
  const msg = (message: string, status: number) =>
    data({ message }, { headers, status });
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data"))
    return msg("Choose a PNG or JPEG image.", 415);
  const bytes = await readBody(request, limit + 16384);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": type },
    }).formData();
  } catch {
    return msg("Unable to read image.", 400);
  }
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0 || photo.size > limit)
    return msg("Choose an image up to 2 MiB.", 400);
  const verified = await imageType(photo);
  if (!verified || verified !== photo.type)
    return msg("Choose a PNG or JPEG image.", 415);
  const result = await client.storage
    .from(bucket)
    .upload(user.id + "/profile", photo, {
      contentType: verified,
      upsert: true,
    });
  return result.error
    ? msg("Photo could not be saved.", 503)
    : msg("Profile photo saved.", 200);
}
