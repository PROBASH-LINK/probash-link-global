import { afterEach, describe, expect, it, vi } from "vitest";
import { approvedModel, proposeAvailability, proposeReservedAvailability } from "../../app/.server/model-assistant";

const model = "test:local";
afterEach(() => vi.unstubAllEnvs());
describe("local CRM model adapter", () => {
  it("sends only the bounded request and approved availability fact to loopback",async () => {
    vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL",model);
    const transport = vi.fn(async () => Response.json({ model, done:true, message:{content:'{"action":"pause"}'} }));
    await expect(proposeAvailability(model,"লিড বন্ধ",true,transport)).resolves.toBe("pause");
    const [url,init] = (transport.mock.calls as unknown as [string,RequestInit][])[0];
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(init.redirect).toBe("error");
    const packet=JSON.parse(String(init.body));
    expect(packet.messages).toHaveLength(2);
    expect(packet.options.num_predict).toBe(40);
    expect(packet.messages[1].content).toBe("লিড বন্ধ");
    expect(packet.format.additionalProperties).toBe(false);
  });
  it("denies unapproved models and oversized requests before inference",async () => {
    vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL",model);
    const transport=vi.fn();
    await expect(proposeAvailability("other","hello",false,transport)).rejects.toThrow();
    await expect(proposeAvailability(model,"x".repeat(481),false,transport)).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it("rejects arbitrary tools, extra arguments and oversized provider responses",async () => {
    vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL",model);
    for (const content of ['{"action":"pay"}','{"action":"pause","account":"other"}',"x".repeat(20000)]) {
      const transport=async () => Response.json({model,done:true,message:{content}});
      await expect(proposeAvailability(model,"hello",false,transport)).rejects.toThrow();
    }
  });
});

it("keeps authenticated gateway credentials in the loopback authorization header",async()=>{
  vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL",model);
  vi.stubEnv("PLG_LOCAL_ASSISTANT_TOKEN","synthetic-test-credential");
  const transport=vi.fn(async (url:RequestInfo | URL,init?:RequestInit)=>{
    expect(String(url)).toBe("http://127.0.0.1:11434/api/chat");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer synthetic-test-credential");
    expect(init?.redirect).toBe("error");
    expect(String(init?.body)).not.toContain("synthetic-test-credential");
    return Response.json({model,done:true,message:{content:'{"action":"status"}'}});
  });
  await expect(proposeAvailability(model,"Am I available?",true,transport)).resolves.toBe("status");
});

describe("OpenAI availability tool proposals",()=>{
  const cloud="openai:fixture-model";
  function configured() {
    vi.stubEnv("PLG_PAID_AI_ENABLED","true");
    vi.stubEnv("PLG_OPENAI_MODEL","fixture-model");vi.stubEnv("OPENAI_API_KEY","synthetic-fixture-only");
  }
  it("keeps paid inference off with stored credentials and a prior reservation", async () => {
    configured();
    vi.stubEnv("PLG_PAID_AI_ENABLED", "false");
    vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL", model);
    expect(approvedModel()).toBe(model);
    const transport = vi.fn();
    await expect(proposeReservedAvailability({model:cloud, previous:true, cloudReserved:true}, "Pause", transport)).rejects.toThrow();
    vi.stubEnv("PLG_LOCAL_ASSISTANT_MODEL", cloud);
    expect(approvedModel()).toBeNull();
    expect(transport).not.toHaveBeenCalled();
  });
  const valid={status:"completed",model:"fixture-model-2025-01-01",usage:{input_tokens:120,output_tokens:20},
    output:[{type:"function_call",name:"propose_own_availability",arguments:'{"action":"pause"}'}]};
  it("requires a cloud cost reservation before making a request",async()=>{
    configured();const transport=vi.fn();
    await expect(proposeReservedAvailability({model:cloud,previous:true},"Pause",transport)).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it("sends one strict tool to the fixed provider with bounded input and no stored response",async()=>{
    configured();
    const transport=vi.fn(async (url:RequestInfo|URL,init?:RequestInit)=>{
      expect(url).toBe("https://api.openai.com/v1/responses");expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer synthetic-fixture-only");
      const b=JSON.parse(String(init?.body));expect(b.store).toBe(false);expect(b.max_output_tokens).toBe(128);
      expect(b.tools).toHaveLength(1);expect(b.tools[0].strict).toBe(true);expect(b.input).toBe("Pause");
      expect(b.service_tier).toBe("default");expect(b.parallel_tool_calls).toBe(false);
      expect(String(init?.body)).not.toContain("synthetic-fixture-only");return Response.json(valid);
    });
    await expect(proposeReservedAvailability({model:cloud,previous:true,cloudReserved:true},"Pause",transport)).resolves.toBe("pause");
  });
  it("rejects incomplete, unapproved, duplicate and oversized tool results",async()=>{
    configured();
    for(const value of [{...valid,status:"incomplete"},{...valid,model:"different"},{...valid,output:[...valid.output,...valid.output]},
      {...valid,output:[{...valid.output[0],name:"assign_executive"}]},{...valid,usage:{input_tokens:400,output_tokens:130}}])
      await expect(proposeReservedAvailability({model:cloud,previous:true,cloudReserved:true},"Pause",async()=>Response.json(value))).rejects.toThrow();
  });
});
