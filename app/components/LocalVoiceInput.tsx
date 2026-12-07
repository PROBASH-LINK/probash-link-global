import { LocalText, useText } from "./Language";
import { useEffect, useRef, useState } from "react";

type Recognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
};
type Engine = {
  new(): Recognition;
  available?(options: { langs: string[]; processLocally: true }): Promise<string>;
};

function cancel(recognizer: Recognition | null) {
  if (!recognizer) return;
  recognizer.onresult = recognizer.onend = recognizer.onerror = null;
  recognizer.abort();
}

export function LocalVoiceInput({ onText, enabled = true }: { onText: (text: string) => void; enabled?: boolean }) {
  const t = useText();
  const active = useRef<Recognition | null>(null);
  const operation = useRef(0);
  const [chosenLanguage, setLanguage] = useState("");
  const [stage, setStage] = useState<"idle" | "checking" | "listening">("idle");
  const [failure, setFailure] = useState<"device" | "language" | null>(null);
  const lang = chosenLanguage || t("en-US", "bn-BD", "en-US");

  useEffect(() => {
    if (!enabled) {
      setStage("idle");
      setFailure(null);
    }
    return () => {
      operation.current++;
      cancel(active.current);
      active.current = null;
    };
  }, [enabled]);

  async function start() {
    if (!enabled) return;
    const id = ++operation.current;
    const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
    const engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    setFailure(null);
    setStage("checking");

    function finish(reason: typeof failure) {
      if (operation.current !== id) return;
      operation.current++;
      active.current = null;
      setFailure(reason);
      setStage("idle");
    }

    try {
      if (!engine?.available || await engine.available({ langs: [lang], processLocally: true }) !== "available")
        throw new Error();
      if (operation.current !== id) return;
      const recognition = new engine();
      if (!("processLocally" in recognition)) throw new Error();
      recognition.processLocally = true;
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const result = event.results[event.results.length - 1];
        if (operation.current === id && result?.isFinal) onText(result[0].transcript.trim().slice(0, 480));
      };
      recognition.onerror = () => finish("device");
      recognition.onend = () => finish(null);
      active.current = recognition;
      setStage("listening");
      recognition.start();
    } catch {
      finish("language");
    }
  }

  function stop() {
    operation.current++;
    const recognition = active.current;
    active.current = null;
    setStage("idle");
    cancel(recognition);
  }

  const message = failure === "device"
    ? t("Microphone or on-device speech input is unavailable. Type your command.", "মাইক্রোফোন বা স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। লিখে চালিয়ে যান।", "الميكروفون أو الإدخال الصوتي على الجهاز غير متاح. اكتب طلبك.")
    : failure === "language"
      ? t("On-device speech input for this language is unavailable. Type your command.", "এই ভাষার স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। কমান্ডটি লিখুন।", "الإدخال الصوتي على الجهاز غير متاح لهذه اللغة. اكتب طلبك.")
      : stage === "listening"
        ? t("Listening…", "শুনছি…", "جارٍ الاستماع…")
        : stage === "checking" ? t("Checking the language…", "ভাষার সুবিধা যাচাই করছি…", "جارٍ التحقق من اللغة…") : "";

  return (
    <div>
      <label>{t("Voice input language", "ভয়েস ইনপুটের ভাষা", "لغة الإدخال الصوتي")}
        <select value={lang} disabled={stage !== "idle"} onChange={(event) => setLanguage(event.target.value)}>
          <option value="bn-BD">বাংলা</option>
          <option value="en-US"><LocalText value={"English"} /></option>
        </select>
      </label>
      {stage === "idle"
        ? <button type="button" onClick={start}>{t("Use on-device voice input", "এই ডিভাইসে ভয়েস ইনপুট নিন", "استخدم الإدخال الصوتي على الجهاز")}</button>
        : <button type="button" onClick={stop}>{t("Stop voice input", "ভয়েস ইনপুট থামান", "أوقف الإدخال الصوتي")}</button>}
      <span role="status">{message}</span>
    </div>
  );
}
