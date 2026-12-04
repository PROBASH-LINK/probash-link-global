import { useState } from "react";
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
  const [command, setCommand] = useState("");
  const requested = requestedAvailability(command);
  return <details>
    <summary>CRM assistant · লিড সহকারী</summary>
    <label>Command
      <input value={command} onChange={e => setCommand(e.target.value)} placeholder="লিড নেব / লিড বন্ধ" />
    </label>
    <p>Use “accept leads” or “pause leads” to change your own availability.</p>
    {command.trim() && (requested === null ? <p role="status">Command unavailable.</p>
      : requested === accepting ? <p role="status">Your availability already matches.</p>
      : <Form method="post">
        <input type="hidden" name="intent" value="assistant_availability" />
        <input type="hidden" name="previous" value={accepting ? "yes" : "no"} />
        <input type="hidden" name="accepting" value={requested ? "yes" : "no"} />
        <button>Confirm · {requested ? "Accept new leads" : "Pause new assignments"}</button>
      </Form>)}
  </details>;
}
