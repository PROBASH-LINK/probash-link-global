import { z } from "zod";

const choices = ["accept", "pause", "status", "none"] as const;
const proposal = z.object({ action: z.enum(choices) }).strict();
const format = { type: "object", properties: { action: { type: "string", enum: choices } },
  required: ["action"], additionalProperties: false };

// A local operator must install and approve the same model in both the server and tenant policy.
export function approvedModel() {
  const cloud = process.env.PLG_OPENAI_MODEL?.trim();
  if (cloud && process.env.PLG_PAID_AI_ENABLED === "true") {
    return process.env.OPENAI_API_KEY?.trim() && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,90}$/.test(cloud)
      ? "openai:" + cloud : null;
  }
  const local = process.env.PLG_LOCAL_ASSISTANT_MODEL?.trim();
  return local && !local.startsWith("openai:") ? local : null;
}
export async function proposeAvailability(model: string, task: string, accepting: boolean, transport = fetch) {
  if (!model || model.startsWith("openai:") || approvedModel() !== model || !task.trim() || task.length > 480)
    throw new Error("Model or request unavailable");
  const token = process.env.PLG_LOCAL_ASSISTANT_TOKEN?.trim();
  const headers = new Headers({ "Content-Type":"application/json" });
  if (token) headers.set("Authorization", "Bearer " + token);
  const response = await transport("http://127.0.0.1:11434/api/chat", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers,
    body: JSON.stringify({ model, stream: false, think: false, format, options: { temperature: 0, num_ctx: 2048, num_predict: 40 },
      messages: [
        { role: "system", content: "Interpret the user's Bangla or English request about their own CRM availability. Use accept or pause only for an explicit request to start or stop new lead assignments. Use status for a question about current availability. Use none for ambiguity or anything else. Output one JSON object with the action field. The only approved workspace fact is current availability: " + (accepting ? "accepting" : "paused") },
        { role: "user", content: task },
      ],
    }),
  });
  const body = z.object({ done: z.literal(true), model: z.string(), message: z.object({ content: z.string().max(256) }) })
    .parse(await boundedResponse(response));
  if (body.model !== model) throw new Error("Unexpected model");
  return proposal.parse(JSON.parse(body.message.content)).action;
}

async function boundedResponse(response:Response):Promise<unknown> {
  if (!response.ok) throw new Error("Model unavailable");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing model response");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 16384) { await reader.cancel(); throw new Error("Model response too large"); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// A cloud proposal requires an existing durable cost reservation for this specific model.
export async function proposeReservedAvailability(settings:{model:string;previous:boolean;cloudReserved?:boolean}, task:string, transport=fetch) {
  if (!settings.model.startsWith("openai:")) return proposeAvailability(settings.model,task,settings.previous,transport);
  if (!settings.cloudReserved || settings.model!==approvedModel() || !task.trim() || task.length>480) throw new Error("Cloud proposal unavailable");
  const model=settings.model.slice("openai:".length);
  const name="propose_own_availability";
  const packet=JSON.stringify({model,store:false,service_tier:"default",max_output_tokens:128,parallel_tool_calls:false,
    instructions:"Interpret only the user's own CRM availability in Bangla or English. Accept or pause only on an explicit request. Use status for a question, none for anything else. Current own availability: "+(settings.previous?"accepting":"paused"),
    input:task,tools:[{type:"function",name,description:"Propose a change for the user to review, or report status.",parameters:format,strict:true}],
    tool_choice:{type:"function",name}});
  if (Buffer.byteLength(packet,"utf8")>3584) throw new Error("Request exceeds the reserved input allowance");
  const response=await transport("https://api.openai.com/v1/responses",{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.OPENAI_API_KEY},body:packet});
  const body=z.object({status:z.literal("completed"),model:z.string(),output:z.array(z.union([
    z.object({type:z.literal("reasoning")}),
    z.object({type:z.literal("function_call"),name:z.literal(name),arguments:z.string().max(256)}),
  ])),usage:z.object({input_tokens:z.number().int().nonnegative().max(4096),output_tokens:z.number().int().nonnegative().max(128)})}).parse(await boundedResponse(response));
  if (body.model!==model && !(body.model.startsWith(model+"-") && /^\d{4}-\d{2}-\d{2}$/.test(body.model.slice(model.length+1)))) throw new Error("Unexpected response model");
  const calls=body.output.filter(x=>x.type==="function_call");
  if(calls.length!==1)throw new Error("Expected one availability proposal");
  return proposal.parse(JSON.parse(calls[0].arguments)).action;
}
