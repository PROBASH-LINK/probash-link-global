import { expect, it } from "vitest";
import { verifiedClearance } from "../../app/routes/organization/clearance-evidence";

it("prints only a visible, independently verified stage with matching cleared outcome",()=>{
  const stage = {position:2,label:"Visa verification",verified:true,evidence:"SYNTHETIC-REF"};
  const cases=[{id:"current",stages:[stage]}], outcome={item:"current",step:2,result:"cleared"};
  expect(verifiedClearance(cases,[outcome],"current",2)).toEqual({label:stage.label,reference:stage.evidence});
  for (const change of [{item:"different"},{step:1},{result:"refused"},{result:"further_information"}])
    expect(verifiedClearance(cases,[{...outcome,...change}],"current",2)).toBeNull();
  expect(verifiedClearance([],[outcome],"current",2)).toBeNull();
  expect(verifiedClearance([{id:"current",stages:[{...stage,verified:false}]}],[outcome],"current",2)).toBeNull();
});
