import { useLabel, useText, LocalText } from "./Language";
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
  const t = useText();
  const [command, setCommand] = useState("");
  const [open, setOpen] = useState(false);
  const requested = requestedAvailability(command);
  const phrase = command.trim().toLowerCase().replace(/[.!।]+$/, "");
  const brief = ["আমার লিড","my leads"].includes(phrase) ? "own_leads" : ["আমার সময়সীমা","my deadlines"].includes(phrase) ? "own_deadlines" : null;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><LocalText value={"CRM assistant · লিড সহকারী"} /></summary>
    <label><LocalText value={"Command"} />
      <input value={command} onChange={e => setCommand(e.target.value)} placeholder={t("Accept leads / pause leads", "লিড নেব / লিড বন্ধ", "Accept leads / pause leads")} />
    </label>
    <LocalVoiceInput onText={setCommand} enabled={open} />
    <p>আমার লিড · আমার সময়সীমা · লিড নেব · লিড বন্ধ</p>
    <p><LocalText value={"English commands: my leads, my deadlines, accept leads, pause leads."} /></p>
    {command.trim() && (brief ? <Form method="post">
      <input type="hidden" name="intent" value="assistant_brief"/><input type="hidden" name="tool" value={brief}/>
      <button>{brief === "own_leads"
        ? t("Confirm · My leads", "নিশ্চিত করুন · আমার লিডের হিসাব", "تأكيد · عملائي المحتملون")
        : t("Confirm · My deadlines", "নিশ্চিত করুন · আমার কাজের সময়সীমা", "تأكيد · مواعيدي النهائية")}</button>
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
