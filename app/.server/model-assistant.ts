import { z } from "zod";

const choices = ["accept", "pause", "status", "none"] as const;
const proposal = z.object({ action: z.enum(choices) }).strict();
const format = { type: "object", properties: { action: { type: "string", enum: choices } },
  required: ["action"], additionalProperties: false };

// A local operator must install and approve the same model in both the server and tenant policy.
export function approvedModel() {
  return process.env.PLG_LOCAL_ASSISTANT_MODEL?.trim() || null;
}
export async function proposeAvailability(model: string, task: string, accepting: boolean, transport = fetch) {
  if (!model || approvedModel() !== model || !task.trim() || task.length > 480)
    throw new Error("Model or request unavailable");
  const response = await transport("http://127.0.0.1:11434/api/chat", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: false, think: false, format, options: { temperature: 0, num_ctx: 2048, num_predict: 40 },
      messages: [
        { role: "system", content: "Interpret the user's Bangla or English request about their own CRM availability. Use accept or pause only for an explicit request to start or stop new lead assignments. Use status for a question about current availability. Use none for ambiguity or anything else. Output one JSON object with the action field. The only approved workspace fact is current availability: " + (accepting ? "accepting" : "paused") },
        { role: "user", content: task },
      ],
    }),
  });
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
  const body = z.object({ done: z.literal(true), model: z.string(), message: z.object({ content: z.string().max(256) }) })
    .parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  if (body.model !== model) throw new Error("Unexpected model");
  return proposal.parse(JSON.parse(body.message.content)).action;
}
