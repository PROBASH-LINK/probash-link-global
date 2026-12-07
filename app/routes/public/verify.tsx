import { createHash } from "node:crypto";
import { z } from "zod";
import {
  data,
  Form,
  Link,
  useActionData,
  type ActionFunctionArgs,
} from "react-router";
import { preferences } from "../../config/presentation";
import { translate, useLabel } from "../../components/Language";
import { member, posted } from "../../.server/platform";
import type { Invoice } from "../../components/MarketplaceInvoice";
const documentInput = z.object({
  application: z.uuid(),
  file: z
    .string()
    .regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|png|jpg)$/),
  checksum: z.string().regex(/^[0-9a-f]{64}$/i),
});
export async function action({ request }: ActionFunctionArgs) {
  const form = await posted(request);
  const { client, headers, user } = await member(request);
  const { lang } = preferences(request.headers.get("Cookie") ?? "");
  const local = (message: string) => translate(message, lang);
  const reply = (message: string, status = 200) =>
    data({ message: local(message) }, { status, headers });
  if (form.kind === "document") {
    const input = documentInput.safeParse(form);
    if (!input.success)
      return reply(
        "Check the application ID, stored filename and SHA-256 checksum.",
        400,
      );
    const { application, file, checksum } = input.data;
    const owner = await client
      .from("applications")
      .select("id")
      .eq("id", application)
      .eq("applicant_id", user.id)
      .maybeSingle();
    if (owner.error)
      return reply("Document verification is temporarily unavailable.", 503);
    if (!owner.data) return reply("No matching document in your applications.");
    const history = await client.rpc("global_document_versions", {
      item: application,
    });
    if (history.error)
      return reply("Version records are temporarily unavailable.", 503);
    const version = (history.data as { name: string; revision: number }[]).find(
      (row) => row.name === file,
    );
    if (!version)
      return reply("No matching recorded version in your applications.");
    const stored = await client.storage
      .from("global-private-applications")
      .download(user.id + "/" + application + "/" + file);
    if (stored.error || !stored.data)
      return reply("The stored version could not be verified.", 503);
    const digest = createHash("sha256")
      .update(Buffer.from(await stored.data.arrayBuffer()))
      .digest("hex");
    return reply(
      digest === checksum.toLowerCase()
        ? local("SHA-256 matches stored document version") +
            " " +
            version.revision +
            "."
        : "The checksum differs from the recorded document.",
    );
  }
  const ref = z.string().trim().min(4).max(140).safeParse(form.reference);
  if (form.kind !== "receipt" || !ref.success)
    return reply("Enter a valid receipt or invoice reference.", 400);
  const orders = await client.rpc("global_orders", { target: null });
  if (orders.error)
    return reply("Order records are temporarily unavailable.", 503);
  const own = orders.data as {
    id: string;
    provider: string;
    delivery: string | null;
    status: string;
  }[];
  const delivery = own.filter((row) => row.delivery === ref.data);
  const bills = own.some((row) => row.status === "completed")
    ? await client.rpc("global_order_invoice_desk", {
        target: null,
        finance: false,
      })
    : null;
  if (bills?.error)
    return reply("Invoice records are temporarily unavailable.", 503);
  const matches = ((bills?.data as Invoice[]) ?? []).filter(
    (row) => row.invoice === ref.data && own.some((o) => o.id === row.order),
  );
  if (matches.length + delivery.length !== 1)
    return reply(
      matches.length + delivery.length
        ? "Multiple matching records. Review the original order."
        : "No matching reference in your records.",
    );
  if (delivery.length)
    return reply(
      local("Delivery receipt recorded for") + " " + delivery[0].provider + ".",
    );
  const bill = matches[0];
  return reply(
    local("Invoice recorded") +
      " · " +
      own.find((o) => o.id === bill.order)!.provider +
      " · " +
      bill.currency +
      " " +
      bill.total +
      " · " +
      bill.status +
      ".",
  );
}
export default function Verify() {
  const label = useLabel();
  const result = useActionData<typeof action>();
  return (
    <section className="wrap page narrow">
      <p className="eyebrow">{label("Client records")}</p>
      <h1>{label("Document and receipt verification")}</h1>
      <p>{label("Sign in to check a reference against your own records.")}</p>
      <h2>{label("Receipt or invoice")}</h2>
      <Form method="post">
        <input type="hidden" name="kind" value="receipt" />
        <label>
          {label("Recorded reference")}
          <input name="reference" minLength={4} maxLength={140} required />
        </label>
        <button className="button">{label("Check reference")}</button>
      </Form>
      <h2>{label("Document version")}</h2>
      <Form method="post">
        <input type="hidden" name="kind" value="document" />
        <label>
          {label("Application ID")}
          <input name="application" required />
        </label>
        <label>
          {label("Stored filename")}
          <input name="file" required />
        </label>
        <label>
          {label("File SHA-256 checksum")}
          <input name="checksum" minLength={64} maxLength={64} required />
        </label>
        <button className="button">{label("Compare checksum")}</button>
      </Form>
      {result && <p role="status">{label(result.message ?? "")}</p>}
      <div className="actions">
        <Link to="/track">{label("My application documents")}</Link>
        <Link to="/track/orders">
          {label("My service orders and receipts")}
        </Link>
      </div>
    </section>
  );
}
