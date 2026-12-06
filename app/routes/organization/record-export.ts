import { data, type ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { member, posted } from "../../.server/platform";
export async function action({request,params}:ActionFunctionArgs) {
  const form=await posted(request);
  const {client,headers}=await member(request);
  const input=z.object({category:z.enum(["contracts","journals"]),id:z.uuid()}).safeParse(form);
  if(!input.success || !z.uuid().safeParse(params.org).success) throw data("Unknown record",{status:400,headers});
  const {category,id}=input.data;
  const result=await client.rpc("global_retained_export",{target:params.org,category,item:id});
  if(result.error) throw data("Export unavailable",{status:result.error.code==="42501"?403:503,headers});
  headers.set("Content-Type","application/json; charset=utf-8");
  headers.set("Content-Disposition",'attachment; filename="'+category+'-'+id+'.json"');
  headers.set("Cache-Control","private, no-store");
  headers.set("X-Content-Type-Options","nosniff");
  return new Response(JSON.stringify(result.data,null,2),{headers});
}
