import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const channel=z.object({account:z.string().regex(/^\d{4,32}$/),phone:z.string().regex(/^\d{4,32}$/),capability:z.string().min(43).max(128)});
type Channel=z.infer<typeof channel>;
export type IncomingMessage={id:string;contact:string;timestamp:string;kind:string;body:string};
export type DeliveryUpdate={id:string;contact:string;status:"sent"|"delivered"|"read"|"failed";timestamp:string};
type Receiver=(channel:Channel,messages:IncomingMessage[])=>Promise<void>;
type StatusReceiver=(channel:Channel,events:DeliveryUpdate[])=>Promise<void>;
const message=z.object({id:z.string().min(1).max(200),from:z.string().regex(/^\d{4,20}$/),timestamp:z.string().regex(/^\d{1,11}$/),
  type:z.string().min(1).max(50),text:z.object({body:z.string().max(5000)}).optional()});
const envelope=z.object({object:z.literal("whatsapp_business_account"),entry:z.array(z.object({id:z.string(),
  changes:z.array(z.object({field:z.string(),value:z.unknown()})).max(1000)})).max(1000)});
const changeValue=z.object({messaging_product:z.literal("whatsapp"),metadata:z.object({phone_number_id:z.string()}),messages:z.array(message).max(1000).optional(),statuses:z.array(z.object({id:z.string().min(1).max(200),recipient_id:z.string().regex(/^\d{4,20}$/),status:z.string(),timestamp:z.string().regex(/^\d{1,11}$/)})).max(1000).optional()});
const maxBody=1024*1024;
function reply(status:number,body=""){return new Response(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"}});}
function sameText(a:string,b:string){
  return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());
}
export function whatsappChallenge(request:Request,token=process.env.PLG_WHATSAPP_VERIFY_TOKEN){
  const q=new URL(request.url).searchParams;
  const challenge=q.get("hub.challenge");
  if(!token || q.get("hub.mode")!=="subscribe" || !challenge || challenge.length>300 || !sameText(q.get("hub.verify_token") ?? "",token)) return reply(403);
  return reply(200,challenge);
}
async function limitedBytes(request:Request){
  const reader=request.body?.getReader();
  if(!reader) return Buffer.alloc(0);
  const chunks:Uint8Array[]=[];let bytes=0;
  try{
    for(;;){
      const next=await reader.read();if(next.done) break;
      bytes+=next.value.byteLength;
      if(bytes>maxBody){await reader.cancel();return null;}
      chunks.push(next.value);
    }
    return Buffer.concat(chunks);
  }finally{reader.releaseLock();}
}
export async function whatsappWebhook(request:Request,secret:string|undefined,channels:Channel[],receive:Receiver,receiveStatus?:StatusReceiver){
  if(request.method!=="POST") return reply(405);
  if(!secret || !channels.length) return reply(503);
  const signature=request.headers.get("x-hub-signature-256") ?? "";
  if(!/^sha256=[a-f0-9]{64}$/i.test(signature)) return reply(403);
  if(Number(request.headers.get("content-length"))>maxBody) return reply(413);
  const bytes=await limitedBytes(request);
  if(!bytes) return reply(413);
  const mac=createHmac("sha256",secret).update(bytes).digest();
  if(!timingSafeEqual(mac,Buffer.from(signature.slice(7),"hex"))) return reply(403);
  let payload:unknown;try{payload=JSON.parse(bytes.toString("utf8"));}catch{return reply(400);}
  const parsed=envelope.safeParse(payload);if(!parsed.success)return reply(400);
  const batches:{channel:Channel;messages:IncomingMessage[]}[]=[];
  const statuses:{channel:Channel;events:DeliveryUpdate[]}[]=[];
  for(const entry of parsed.data.entry){
    for(const change of entry.changes){
      if(change.field!=="messages") continue;
      const value=changeValue.safeParse(change.value);if(!value.success)return reply(400);
      const target=channels.find(c=>c.account===entry.id && c.phone===value.data.metadata.phone_number_id);
      if(!target)return reply(403);
      const updates:DeliveryUpdate[]=[];
      for(const s of value.data.statuses ?? []){
        if(s.status==="sent" || s.status==="delivered" || s.status==="read" || s.status==="failed"){
          updates.push({id:s.id,contact:s.recipient_id,timestamp:s.timestamp,status:s.status});
        }
      }
      if(updates.length)statuses.push({channel:target,events:updates});
      if(value.data.messages?.length)batches.push({channel:target,messages:value.data.messages.map(m=>({
        id:m.id,contact:m.from,timestamp:m.timestamp,kind:m.type,body:m.type==="text"?m.text?.body ?? "":"",
      }))});
    }
  }
  try{
    for(const batch of batches)await receive(batch.channel,batch.messages);
    if(statuses.length && !receiveStatus)return reply(503);
    if(receiveStatus) for(const batch of statuses)await receiveStatus(batch.channel,batch.events);
  }catch{return reply(503);}
  return reply(200);
}
export function providerChannels(){
  try{return z.array(channel).parse(JSON.parse(process.env.PLG_WHATSAPP_CHANNELS_JSON ?? "[]"));}catch{return [];}
}
export const storeWhatsAppMessages:Receiver=(ch,events)=>storeProviderBatch("global_whatsapp_inbound",ch,events);
export const storeWhatsAppStatuses:StatusReceiver=(ch,events)=>storeProviderBatch("global_whatsapp_statuses",ch,events);
async function storeProviderBatch(method:"global_whatsapp_inbound"|"global_whatsapp_statuses",ch:Channel,events:IncomingMessage[]|DeliveryUpdate[]){
  const base=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(base!=="https://sbrgxhsbpvtatayizjbg.supabase.co" || !key?.startsWith("sb_publishable_"))throw Error("Dev receiver unavailable");
  const result=await fetch(base+"/rest/v1/rpc/"+method,{method:"POST",redirect:"error",
    headers:{apikey:key,"Content-Type":"application/json"},signal:AbortSignal.timeout(8000),
    body:JSON.stringify({phone:ch.phone,account:ch.account,capability:ch.capability,events})});
  if(!result.ok)throw Error("Inbox unavailable");
}


export function sendingEnabled(){
  return process.env.SUPABASE_URL==="https://sbrgxhsbpvtatayizjbg.supabase.co" && process.env.PLG_WHATSAPP_SEND_ENABLED==="true"
    && Boolean(process.env.PLG_WHATSAPP_SEND_TOKEN) && /^v[0-9]{1,2}\.0$/.test(process.env.PLG_WHATSAPP_GRAPH_VERSION ?? "");
}
export async function sendApprovedTemplate(phone:string,to:string,name:string,language:string,send:typeof fetch=fetch){
  if(!sendingEnabled() || !providerChannels().some(ch=>ch.phone===phone) || !/^\d{4,20}$/.test(to) ||
    !/^[a-z0-9_]{1,128}$/.test(name) || !/^[A-Za-z_]{2,12}$/.test(language))throw Error("Outbound disabled");
  const url="https://graph.facebook.com/"+process.env.PLG_WHATSAPP_GRAPH_VERSION+"/"+phone+"/messages";
  try{
    const result=await send(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bearer "+process.env.PLG_WHATSAPP_SEND_TOKEN,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",to,type:"template",template:{name,language:{code:language}}})});
    if(!result.ok)return {outcome:result.status>=400 && result.status<500?"rejected":"unknown",message_id:null};
    const parsed=z.object({messages:z.array(z.object({id:z.string().min(1).max(200)})).length(1)}).safeParse(await result.json());
    return parsed.success?{outcome:"accepted",message_id:parsed.data.messages[0].id}:{outcome:"unknown",message_id:null};
  }catch{return {outcome:"unknown",message_id:null};}
}
