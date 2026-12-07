import { useLabel } from "../../components/Language";
import { data, Link, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { session } from "../../.server/platform";
import { pages } from "../../config/services";
import { SubscriptionLimitTerms, type SubscriptionLimits } from "../../components/SubscriptionLimits";
type Package=SubscriptionLimits & {id:string;label:string;version:string;period:string;days:number|null;amount:string;currency:string;modules:string[]};
export async function loader({ request }:LoaderFunctionArgs){
  const {client,headers}=session(request);
  const result=client ? await client.rpc("global_subscription_catalog") : null;
  return data({ offers:(result?.data??[]) as Package[], unavailable:!result || Boolean(result.error) },{headers});
}
export const meta=()=>[{title:"Organization subscriptions | PROBASH LINK"}];
export default function PublicSubscriptions(){
  const label = useLabel();
  const {offers,unavailable}=useLoaderData<typeof loader>(),page=pages.subscriptions;
  return <section className="wrap page narrow"><Link className="back" to="/services">{label("← Service directory")}</Link>
    <h1>{label(page.title)}</h1><p className="lead">{label(page.intro)}</p>
    {unavailable&&<p role="status">{label("Package details are temporarily unavailable.")}</p>}
    {!unavailable && offers.length === 0 && <p>{label("No packages have been published.")}</p>}
    {offers.map(o=><article className="card" key={o.id}><h2>{o.label}</h2><p>{o.period==="trial"?o.days+label(" day free trial"):o.period} · {o.currency} {o.amount}</p>
      <p>{label("Version")} {o.version} · {o.modules.join(", ")}</p><SubscriptionLimitTerms {...o}/></article>)}
    <div className="linklist">{page.links.map(([name,to])=><Link to={to} key={to}>{label(name)} →</Link>)}</div></section>;
}
