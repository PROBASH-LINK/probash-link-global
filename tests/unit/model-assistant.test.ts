import { afterEach, describe, expect, it, vi } from "vitest";
import { proposeAvailability } from "../../app/.server/model-assistant";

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
