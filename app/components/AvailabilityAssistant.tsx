import { useLabel, LocalText } from "./Language";
import { useState } from "react";
import { LocalVoiceInput } from "./LocalVoiceInput";
import { Form } from "react-router";

function requestedAvailability(command: string) {
  switch (command.trim().toLowerCase().replace(/[.!।]+$/, "")) {
    case "accept leads":
    case "লিড নেব":
      return true;
    case "pause leads":
    case "লিড বন্ধ":
      return false;
    default:
      return null;
  }
}

export function AvailabilityAssistant({ accepting }: { accepting: boolean }) {
  const operationalLabel = useLabel();
  const [command, setCommand] = useState("");
  const requested = requestedAvailability(command);
  const phrase = command.trim().toLowerCase().replace(/[.!।]+$/, "");
  const brief = ["আমার লিড","my leads"].includes(phrase) ? "own_leads" : ["আমার সময়সীমা","my deadlines"].includes(phrase) ? "own_deadlines" : null;
  return <details>
    <summary><LocalText value={"CRM assistant · লিড সহকারী"} /></summary>
    <label><LocalText value={"Command"} />
      <input value={command} onChange={e => setCommand(e.target.value)} placeholder="লিড নেব / লিড বন্ধ" />
    </label>
    <LocalVoiceInput onText={setCommand}/>
    <p>আমার লিড · আমার সময়সীমা · লিড নেব · লিড বন্ধ</p>
    <p><LocalText value={"English commands: my leads, my deadlines, accept leads, pause leads."} /></p>
    {command.trim() && (brief ? <Form method="post">
      <input type="hidden" name="intent" value="assistant_brief"/><input type="hidden" name="tool" value={brief}/>
      <button>নিশ্চিত করুন · {brief==="own_leads"?"আমার লিডের হিসাব":"আমার কাজের সময়সীমা"}</button>
    </Form> : requested === null ? <p role="status"><LocalText value={"Command unavailable."} /></p>
      : requested === accepting ? <p role="status"><LocalText value={"Your availability already matches."} /></p>
      : <Form method="post">
        <input type="hidden" name="intent" value="assistant_availability" />
        <input type="hidden" name="previous" value={accepting ? "yes" : "no"} />
        <input type="hidden" name="accepting" value={requested ? "yes" : "no"} />
        <button><LocalText value={"Confirm ·"} /> {requested ? operationalLabel("Accept new leads") : operationalLabel("Pause new assignments")}</button>
      </Form>)}
  </details>;
}
