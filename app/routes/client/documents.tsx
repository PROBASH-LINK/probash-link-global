import { useLabel, LocalText } from "../../components/Language";
import {
  Form,
  Link,
  data,
  useLoaderData,
  useActionData,
  useParams,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "react-router";
import { createHash } from "node:crypto";
import { z } from "zod";
import { member, posted, readBody } from "../../.server/platform";
import { ownOrigin } from "../../.server/release-origin";
export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
});

const bucket = "global-private-applications";
const pageSize = 25;
const storedName = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|png|jpg)$/);
type Version = { series: string; revision: number; name: string; title: string; note: string; recorded: string };

async function owned(request: Request, id?: string) {
  const session = await member(request);
  if (!z.uuid().safeParse(id).success)
    throw data("Application unavailable", {
      status: 404,
      headers: session.headers,
    });
  const { data: record, error } = await session.client
    .from("applications")
    .select("id")
    .eq("id", id!)
    .eq("applicant_id", session.user.id)
    .maybeSingle();
  if (error || !record)
    throw data("Application unavailable", {
      status: 404,
      headers: session.headers,
    });
  return { ...session, prefix: session.user.id + "/" + record.id };
}
export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers, prefix } = await owned(request, params.id);
  const store = client.storage.from(bucket);
  const rawPage = new URL(request.url).searchParams.get("page") ?? "1";
  const page = Number(rawPage);
  const offset = (page - 1) * pageSize;
  if (
    !/^[1-9]\d*$/.test(rawPage) ||
    !Number.isSafeInteger(offset) ||
    offset > 2147483647 - pageSize
  )
    throw data("Invalid document page", { status: 400, headers });
  const { data: files, error } = await store.list(prefix, {
    offset,
    limit: pageSize + 1,
    sortBy: { column: "created_at", order: "desc" },
  });
  if (error)
    throw data("Private storage unavailable", { status: 503, headers });
  const history = await client.rpc("global_document_versions", { item: params.id });
  if (history.error && history.error.code !== "PGRST202") throw data("Document history unavailable", {status:503,headers});
  const selected = storedName.safeParse(new URL(request.url).searchParams.get("previous"));
  return data(
    {
      versions: (history.data ?? []) as Version[], versioning: !history.error, previous: selected.success ? selected.data : null,
      files: (files ?? []).slice(0, pageSize).map((f) => ({
        name: f.name,
        bytes: Number(f.metadata?.size ?? 0),
        created: f.created_at,
      })),
      page,
      hasNext: (files?.length ?? 0) > pageSize,
    },
    { headers },
  );
}
export async function action({ request, params }: ActionFunctionArgs) {
  if (!ownOrigin(request)) throw data("Origin unavailable", { status: 403 });
  const { client, headers, prefix } = await owned(request, params.id);
  const store = client.storage.from(bucket);
  const type = request.headers.get("Content-Type") ?? "";
  if (type.startsWith("application/x-www-form-urlencoded")) {
    const fields = await posted(request);
    if (fields.intent === "revision") {
      const parsed = z.object({previous:storedName, replacement:storedName, title:z.string().trim().min(2).max(80), note:z.string().trim().min(4).max(180)}).safeParse(fields);
      if (!parsed.success) return data({message:"Choose two saved files, a title and a revision reason.",url:null},{headers,status:400});
      const v=parsed.data;
      const result=await client.rpc("global_document_version",{item:params.id,previous_file:v.previous,next_file:v.replacement,document_title:v.title,reason:v.note});
      return data({message:result.error ? "Revision unavailable. Check the latest version and both saved files." : "Document revision recorded.",url:null},{headers,status:result.error?409:200});
    }
    const name = fields.name ?? "";
    if (!/^[0-9a-f-]{36}\.(pdf|png|jpg)$/.test(name))
      throw data("Unknown document", { status: 400, headers });
    const r = await store.createSignedUrl(prefix + "/" + name, 60, {
      download: name,
    });
    if (r.error)
      return data(
        { message: "Download unavailable.", url: null },
        { status: 503, headers },
      );
    return data(
      { message: "Download link valid for one minute.", url: r.data.signedUrl },
      { headers },
    );
  }
  const max = 5 * 1024 * 1024;
  const lengthHeader = request.headers.get("Content-Length");
  const length = lengthHeader === null ? null : Number(lengthHeader);
  if (
    !type.startsWith("multipart/form-data") ||
    (length !== null &&
      (!Number.isSafeInteger(length) || length <= 0 || length > max + 16000))
  )
    return data(
      { message: "Select a PDF, JPEG or PNG up to 5 MB.", url: null },
      { status: 400, headers },
    );
  const bytes = await readBody(request, max + 16000);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": type },
    }).formData();
  } catch {
    return data(
      {
        message: "The upload could not be read. Select the file again.",
        url: null,
      },
      { status: 400, headers },
    );
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size <= 0 || file.size > max)
    return data(
      { message: "Invalid file size.", url: null },
      { status: 400, headers },
    );
  const signature = Buffer.from(await file.slice(0, 8).arrayBuffer());
  const accepted = signature.subarray(0, 5).equals(Buffer.from("%PDF-"))
    ? ["pdf", "application/pdf"]
    : signature.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
      ? ["jpg", "image/jpeg"]
      : signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? ["png", "image/png"]
        : null;
  if (!accepted || file.type !== accepted[1])
    return data(
      { message: "The file format could not be verified.", url: null },
      { status: 400, headers },
    );
  // A retry of the same content in this application addresses the same private object.
  const digest = createHash("sha256").update(prefix).update(await file.bytes()).digest("hex");
  const name = [digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join("-");
  const path = prefix + "/" + name + "." + accepted[0];
  const size = file.size;
  async function alreadyStored() {
    const prior = await store.download(path);
    if (prior.error || prior.data.size !== size) return false;
    return createHash("sha256").update(prefix).update(await prior.data.bytes()).digest("hex") === digest;
  }
  const saved = () => data({ message: "Private document saved.", url: null }, { headers });
  const capacity = await client.rpc("global_application_upload_allowed", { item: params.id, additional: file.size });
  if (!capacity.error && capacity.data === false && await alreadyStored()) return saved();
  if (capacity.error || capacity.data !== true)
    return data(
      { message: capacity.error ? "Upload capacity is temporarily unavailable. Please try again."
        : "The organization’s document allowance is full. You can still view existing documents and contact support.", url: null },
      { headers, status: capacity.error ? 503 : 409 },
    );
  const r = await store.upload(
    path,
    file,
    { contentType: accepted[1], upsert: false },
  );
  if (!r.error || await alreadyStored()) return saved();
  return data({ message: "File could not be stored.", url: null }, { status: 503, headers });
}
export default function Documents() {
  const operationalLabel = useLabel();
  const { id: application } = useParams();
  const { files, page, hasNext, versions = [], versioning, previous } = useLoaderData<typeof loader>(),
    r = useActionData<typeof action>();
  const latest = new Map<string,Version>();
  for (const v of versions) if (!latest.has(v.series) || latest.get(v.series)!.revision < v.revision) latest.set(v.series,v);
  const previousVersion = versions.find(v=>v.name===previous);
  const suffix = previous ? "&previous=" + encodeURIComponent(previous) : "";
  return (
    <section className="wrap page narrow">
      <Link to="/track"><LocalText value={"← Application tracking"} /></Link>
      <h1><LocalText value={"Private documents"} /></h1>
      <p>
        <LocalText value={"Upload synthetic documents for this application. Accepted formats include PDF, JPEG and PNG up to 5 MB."} />
      </p>
      <Form method="post" encType="multipart/form-data">
        <label>
          <LocalText value={"Document"} />
          <input
            type="file"
            name="file"
            accept="application/pdf,image/jpeg,image/png"
            required
          />
        </label>
        <button className="button"><LocalText value={"Upload document"} /></button>
      </Form>
      {r && (
        <p role="status">
          {operationalLabel(r.message ?? "")}{" "}
          {r.url && (
            <a href={r.url} rel="noreferrer">
              <LocalText value={"Download document"} />
            </a>
          )}
        </p>
      )}
      {!files.length && (
        <p>
          {page === 1
            ? operationalLabel("No private documents uploaded.")
            : operationalLabel("There are no documents on this page.")}
        </p>
      )}
      {versioning && previous && <p><LocalText value={"Choose the saved replacement for"} /> {previousVersion?.title ?? previous}. <Link to={"?page="+page}><LocalText value={"End selection"} /></Link></p>}
      {files.map((f) => (
        <article key={f.name}><Form method="post">
          <p>
            {f.name} · {Math.ceil(f.bytes / 1024)} <LocalText value={"KB"} />
          </p>
          <input type="hidden" name="name" value={f.name} />
          <button><LocalText value={"Prepare private download"} /></button>
        </Form>
        {versioning && !previous && !versions.some(v=>v.name===f.name) && <Link to={"?page="+page+"&previous="+encodeURIComponent(f.name)}><LocalText value={"Select as original document"} /></Link>}
        {versioning && previous && f.name!==previous && !versions.some(v=>v.name===f.name) && <details><summary><LocalText value={"Use this file as the next version"} /></summary><Form method="post">
          <input type="hidden" name="intent" value="revision" /><input type="hidden" name="previous" value={previous} />
          <input type="hidden" name="replacement" value={f.name} /><label><LocalText value={"Document title"} /><input name="title" defaultValue={previousVersion?.title ?? ""} readOnly={!!previousVersion} minLength={2} maxLength={80} required /></label>
          <label><LocalText value={"Reason for revision"} /><textarea name="note" required minLength={4} maxLength={180} /></label><button><LocalText value={"Record revision"} /></button></Form></details>}
        </article>
      ))}
      {latest.size>0 && <section><h2><LocalText value={"Document history"} /></h2>{[...latest.values()].map(current=><article key={current.series}>
        <h3>{current.title}</h3><Link to={"?page="+page+"&previous="+encodeURIComponent(current.name)}><LocalText value={"Select replacement for version"} /> {current.revision}</Link>
        <ol>{versions.filter(v=>v.series===current.series).map(v=><li key={v.revision}>
          <strong><LocalText value={"Version"} /> {v.revision} · {v.name===current.name?operationalLabel("Current"):operationalLabel("Superseded")}</strong>
          <p>{v.note} <LocalText value={"· Recorded"} /> <time dateTime={v.recorded}>{v.recorded}</time></p>
          <Form method="post"><input name="name" value={v.name} type="hidden" /><button><LocalText value={"Download version"} /> {v.revision}</button></Form>
          <Link to="/verify" state={{ application, file: v.name }}>
            <LocalText value={"Compare this version’s checksum"} /> · {v.revision}
          </Link>
        </li>)}</ol></article>)}</section>}
      {(page > 1 || hasNext) && (
        <nav className="workspaceLinks" aria-label={operationalLabel("Document pages")}>
          {page > 1 && (
            <Link to={"?page=" + (page - 1) + suffix}><LocalText value={"Previous documents"} /></Link>
          )}
          <span aria-current="page"><LocalText value={"Page"} /> {page}</span>
          {hasNext && <Link to={"?page=" + (page + 1) + suffix}><LocalText value={"Next documents"} /></Link>}
        </nav>
      )}
    </section>
  );
}
