import { LocalText, WorkflowState } from "../../components/Language";
import { data, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";

import { ReceivingArrangements, type ArrivalArrangements } from "../../components/ReceivingArrangements";

type ReceivingContact = {flight:string;destination:string;name:string;phone:string;receivingArrangements?:ArrivalArrangements};
type CaseHistory = {
  title: string;
  events: { at: string; label: string; detail: string | null }[];
  flights: {
    number: string; origin: string; destination: string;
    departure: string; arrival: string; state: string;
  }[];
};

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { client, headers } = await member(request);
  const unavailable = () => data("Case not found.", { status: 404, headers });
  if (!z.uuid().safeParse(params.item).success) throw unavailable();
  const result = await client.rpc("global_my_case_history", { item: params.item });
  if (result.error) throw data("Case history is temporarily unavailable.", { status: 503, headers });
  if (!result.data) throw unavailable();
  const contacts = await client.rpc("global_my_receiving_contacts",{item:params.item});
  return data({ ...result.data as CaseHistory, contacts: (contacts.data ?? []) as ReceivingContact[],
    contactsUnavailable: Boolean(contacts.error) }, { headers });
}

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toUTCString()}</time>;
}

export default function ClientCaseHistory() {
  const { title, events, flights, contacts = [], contactsUnavailable } = useLoaderData<typeof loader>();
  return (
    <section className="wrap page narrow">
      <Link to="/track/cases"><LocalText value={"← My employment cases"} /></Link>
      <h1>{title}</h1>
      {flights.length > 0 && <section aria-labelledby="case-itinerary">
        <h2 id="case-itinerary"><LocalText value={"Flight itinerary"} /></h2>
        <ul>{flights.map((f, i) => <li key={i}>
          <strong>{f.number} · {f.origin} → {f.destination}</strong> · <WorkflowState value={f.state} />
          <p><LocalText value={"Scheduled departure ·"} /> <Timestamp value={f.departure} /><br />
            <LocalText value={"Scheduled arrival ·"} /> <Timestamp value={f.arrival} /></p>
        </li>)}</ul>
      </section>}
      {contactsUnavailable && <p role="status"><LocalText value={"Airport contact details are temporarily unavailable."} /></p>}
      {contacts.length > 0 && <section aria-labelledby="receiving-contact"><h2 id="receiving-contact"><LocalText value={"Airport receiving contact"} /></h2>
        {contacts.map((c,i)=><div key={i}><p><strong>{c.name}</strong> · {c.flight} <LocalText value={"to"} /> {c.destination}<br/>
          <a href={"tel:"+c.phone}>{c.phone}</a></p><ReceivingArrangements details={c.receivingArrangements}/></div>)}
      </section>}
      <h2><LocalText value={"Case history"} /></h2>
      <ol>{events.map((event, i) => <li key={i}>
        <strong>{event.label}</strong>{event.detail && <> · {event.detail}</>}
        <br /><Timestamp value={event.at} />
      </li>)}</ol>
    </section>
  );
}
