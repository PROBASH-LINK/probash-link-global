import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { approvedModel, proposeReservedAvailability } from "../../app/.server/model-assistant.ts";

// Run only with a dedicated test worker in an isolated dev organization, a real session and approved durable limits.
test("hosted OpenAI proposal and confirmed tool update for a dedicated QA worker",{
  skip:process.env.PLG_AI_HOSTED_ACCEPTANCE!=="1" && "Requires an authorized real model and dedicated dev worker session",
},async()=>{
  const url=process.env.SUPABASE_URL,model=approvedModel(),target=process.env.PLG_AI_QA_ORG;
  assert.equal(url,"https://sbrgxhsbpvtatayizjbg.supabase.co");
  assert.ok(model?.startsWith("openai:") && target && process.env.PLG_AI_QA_USER && process.env.PLG_AI_QA_SESSION,"Missing private QA configuration");
  const client=createClient(url,process.env.SUPABASE_PUBLISHABLE_KEY,{global:{headers:{Authorization:"Bearer "+process.env.PLG_AI_QA_SESSION}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const identity=await client.auth.getUser(process.env.PLG_AI_QA_SESSION);
  assert.ok(!identity.error && identity.data.user?.id===process.env.PLG_AI_QA_USER,"Dedicated worker identity mismatch");
  const rpc=async(name,args)=>{
    const result=await client.rpc(name,args);
    if(result.error)throw new Error(name+" failed ("+result.error.code+")");
    return result.data;
  };
  const before=await rpc("global_assistant_status",{target});
  assert.equal(typeof before,"boolean");
  const request_id=randomUUID();
  const reserved=await rpc("global_cloud_model_reserve",{target,request_id,policy_model:model});
  assert.equal(reserved.previous,before);assert.equal(reserved.cloudReserved,true);
  let choice;
  try {
    choice=await proposeReservedAvailability(reserved,before?"Pause my new lead assignments.":"Start accepting new lead assignments for me.");
    assert.equal(choice,before?"pause":"accept");
  } catch(error) {
    await rpc("global_model_proposal",{target,item:request_id,choice:"failed"});
    throw error;
  }
  await rpc("global_model_proposal",{target,item:request_id,choice});
  assert.equal(await rpc("global_assistant_status",{target}),before);
  try {
    assert.equal(await rpc("global_model_confirm",{target,item:request_id}),!before);
    assert.equal(await rpc("global_assistant_status",{target}),!before);
    const history=await rpc("global_model_history",{target});assert.equal(history.find(j=>j.id===request_id)?.state,"confirmed");
  } finally {
    if(await rpc("global_assistant_status",{target})!==before) await rpc("global_assistant_availability",{target,expected:!before,accepting:before});
    assert.equal(await rpc("global_assistant_status",{target}),before);
  }
});
