import { LocalText } from "../../components/Language";
import { Link, data, useLoaderData, type LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { member } from "../../.server/platform";
type Certificate = {id:string; learner:string; course:string; issued:string; assessment:string; revision:number};
export async function loader({request,params}: LoaderFunctionArgs) {
  const {client,headers}=await member(request);
  headers.set("Cache-Control","private, no-store");
  if (!z.uuid().safeParse(params.certificate).success) throw data("Certificate unavailable.",{headers,status:404});
  const result=await client.rpc("global_training_certificate",{target:params.org,certificate:params.certificate});
  if (result.error) throw data("Certificate unavailable.",{headers,status:result.error.code==="42501"?404:503});
  return data({certificate:result.data as Certificate,org:params.org},{headers});
}
export default function TrainingCertificate() {
  const {certificate:c,org}=useLoaderData<typeof loader>();
  return <section className="wrap page narrow"><Link to={"/organization/"+org+"/training"}><LocalText value={"Staff training"} /></Link><h1><LocalText value={"Verified training certificate"} /></h1>
    <article className="card"><h2>{c.course}</h2><dl><dt><LocalText value={"Certificate ID"} /></dt><dd>{c.id}</dd><dt><LocalText value={"Employee ID"} /></dt><dd>{c.learner}</dd>
      <dt><LocalText value={"Issued"} /></dt><dd>{new Date(c.issued).toUTCString()}</dd><dt><LocalText value={"Passed assessment reference"} /></dt><dd>{c.assessment}</dd>
      <dt><LocalText value={"Assessment revision"} /></dt><dd>{c.revision}</dd></dl></article></section>;
}
