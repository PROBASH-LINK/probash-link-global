import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { whatsappChallenge, whatsappWebhook } from "../../app/.server/whatsapp";

const endpoint="http://localhost:5175/webhooks/whatsapp",secret="synthetic-app-secret";
const ch={account:"12345",phone:"23456",capability:"fixture".repeat(8)};
const fixture={object:"whatsapp_business_account",entry:[{id:ch.account,changes:[{field:"messages",value:{
  messaging_product:"whatsapp",metadata:{phone_number_id:ch.phone},messages:[{type:"text",from:"1234567",id:"wamid.qa",timestamp:"1796600000",text:{body:"Synthetic enquiry"}}],
}}]}]};
function request(body:string,signedBody?:string){
  const headers:Record<string,string>={};if(signedBody!==undefined)headers["X-Hub-Signature-256"]="sha256="+createHmac("sha256",secret).update(signedBody).digest("hex");
  return new Request(endpoint,{method:"POST",headers,body});
}
describe("WhatsApp ingress",()=>{
  it("returns only an authenticated subscription challenge",async()=>{
    const url=endpoint+"?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=qa-token";
    expect(await whatsappChallenge(new Request(url),"qa-token").text()).toBe("12345");
    expect(whatsappChallenge(new Request(url),"other").status).toBe(403);
  });
  it("requires the signature over the exact original bytes before storing anything",async()=>{
    const body=JSON.stringify(fixture), store=vi.fn();
    expect((await whatsappWebhook(request(body),secret,[ch],store)).status).toBe(403);
    expect((await whatsappWebhook(request(body+" ",body),secret,[ch],store)).status).toBe(403);
    expect(store).not.toHaveBeenCalled();
    expect((await whatsappWebhook(request(body,body),secret,[ch],store)).status).toBe(200);
    expect(store).toHaveBeenCalledWith(ch,[{id:"wamid.qa",contact:"1234567",timestamp:"1796600000",kind:"text",body:"Synthetic enquiry"}]);
  });
  it("rejects a mismatched destination and returns a retryable failure when saving fails",async()=>{
    const body=JSON.stringify(fixture),store=vi.fn().mockRejectedValue(new Error("fixture failure"));
    expect((await whatsappWebhook(request(body,body),secret,[{...ch,phone:"34567"}],store)).status).toBe(403);
    expect(store).not.toHaveBeenCalled();
    expect((await whatsappWebhook(request(body,body),secret,[ch],store)).status).toBe(503);
  });
});
