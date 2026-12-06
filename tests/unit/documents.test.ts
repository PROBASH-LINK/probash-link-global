import { beforeEach, expect, it, vi } from "vitest";
import { action, loader } from "../../app/routes/client/documents";

const fake = vi.hoisted(() => ({
  list: vi.fn(),
  upload: vi.fn(),
  capacity: vi.fn(),
  download: vi.fn(),
  eq: vi.fn(),
  record: vi.fn(),
}));
const id = "20000000-0000-4000-8000-000000000001";
const owner = "10000000-0000-4000-8000-000000000001";
const address = "http://localhost:5175/track/documents/" + id;

vi.mock("../../app/.server/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/.server/platform")>()),
  member: async () => ({
    user: { id: owner },
    headers: new Headers({ "Cache-Control": "private, no-store" }),
    client: {
      from: () => ({ select: () => ({ eq: fake.eq }) }),
      rpc: fake.capacity,
      storage: { from: () => ({ list: fake.list, upload: fake.upload, download: fake.download }) },
    },
  }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  fake.record.mockResolvedValue({ data: { id }, error: null });
  fake.eq.mockImplementation(() => ({ eq: fake.eq, maybeSingle: fake.record }));
  fake.list.mockResolvedValue({ data: [], error: null });
  fake.capacity.mockImplementation(async (name: string) => ({ data: name === "global_document_versions" ? [] : true, error: null }));
  fake.download.mockResolvedValue({ data: null, error: { code: "not_found" } });
  fake.upload.mockResolvedValue({ data: {}, error: null });
});
const args = (request: Request) => ({
  request,
  params: { id },
  context: {},
  url: new URL(request.url),
  pattern: "/track/documents/:id",
});
it("lists subsequent private documents under the authenticated application prefix", async () => {
  const names = Array.from({ length: 26 }, (_, i) => ({
    name: "doc-" + i,
    metadata: { size: 17 },
  }));
  fake.list.mockResolvedValue({ data: names, error: null });
  const result = await loader(args(new Request(address + "?page=5")));
  expect(fake.eq).toHaveBeenCalledWith("applicant_id", owner);
  expect(fake.list).toHaveBeenCalledWith(
    owner + "/" + id,
    expect.objectContaining({ limit: 26, offset: 100 }),
  );
  expect(result.data.files).toHaveLength(25);
  expect(result.data.hasNext).toBe(true);
  expect(result.data.page).toBe(5);
});
it("rejects an invalid index before listing objects", async () => {
  await expect(
    loader(args(new Request(address + "?page=-1"))),
  ).rejects.toMatchObject({ init: { status: 400 } });
  expect(fake.list).not.toHaveBeenCalled();
});
it("does not list another person's application", async () => {
  fake.record.mockResolvedValue({ data: null, error: null });
  await expect(loader(args(new Request(address)))).rejects.toMatchObject({
    init: { status: 404 },
  });
  expect(fake.list).not.toHaveBeenCalled();
});
it("reads a bounded multipart upload even when its length is omitted", async () => {
  const form = new FormData();
  form.set(
    "file",
    new File(["%PDF-1.4 synthetic"], "fixture.pdf", {
      type: "application/pdf",
    }),
  );
  const request = new Request(address, {
    method: "POST",
    headers: { Origin: new URL(address).origin },
    body: form,
  });
  expect(request.headers.has("Content-Length")).toBe(false);
  const result = await action(args(request));
  expect(result.data.message).toBe("Private document saved.");
  expect(fake.upload).toHaveBeenCalledWith(
    expect.stringContaining(owner + "/" + id + "/"),
    expect.any(File),
    { contentType: "application/pdf", upsert: false },
  );
});
it("returns a validation error for an incomplete multipart upload", async () => {
  const request = new Request(address, {
    method: "POST",
    headers: {
      Origin: new URL(address).origin,
      "Content-Type": "multipart/form-data",
    },
    body: "",
  });
  const result = await action(args(request));
  expect(result.init?.status).toBe(400);
  expect(fake.upload).not.toHaveBeenCalled();
});
it("enforces the streamed size limit when the browser omits Content-Length", async () => {
  const request = new Request(address, {
    method: "POST",
    headers: { Origin: new URL(address).origin, "Content-Type": "multipart/form-data; boundary=test" },
    body: new Uint8Array(6 * 1024 * 1024),
  });
  await expect(action(args(request))).rejects.toMatchObject({
    init: { status: 413 },
  });
  expect(fake.upload).not.toHaveBeenCalled();
});
it("recovers a completed upload on retry at the limit only for identical content", async () => {
  const body = "%PDF-1.4 synthetic";
  const request = () => {
    const form = new FormData();
    form.set("file",new File([body],"test.pdf",{ type:"application/pdf" }));
    return new Request(address,{method:"POST",headers:{Origin:new URL(address).origin},body:form});
  };
  await action(args(request()));
  const path = fake.upload.mock.calls[0][0];
  fake.capacity.mockResolvedValue({data:false,error:null});
  fake.download.mockResolvedValue({data:new Blob([body]),error:null});
  expect((await action(args(request()))).data.message).toBe("Private document saved.");
  expect(fake.download).toHaveBeenCalledWith(path);
  fake.download.mockResolvedValue({data:new Blob(["%PDF-1.4 different"]),error:null});
  expect((await action(args(request()))).init?.status).toBe(409);
  expect(fake.capacity).toHaveBeenCalledWith("global_application_upload_allowed",{item:id,additional:body.length});
  expect(fake.upload).toHaveBeenCalledTimes(1);
});
