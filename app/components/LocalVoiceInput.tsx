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
type LocalOptions = { langs: string[]; processLocally: true };
type Engine = {
  new(): Recognition;
  available?(options: LocalOptions): Promise<string>;
  install?(options: LocalOptions): Promise<boolean>;
};

function localEngine() {
  const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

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
  const [stage, setStage] = useState<"idle" | "checking" | "installing" | "listening">("idle");
  const [status, setStatus] = useState<"device" | "language" | "downloadable" | "downloading" | "install-failed" | "ready" | null>(null);
  const lang = chosenLanguage || t("en-US", "bn-BD", "en-US");

  useEffect(() => {
    if (!enabled) {
      setStage("idle");
      setStatus(null);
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
    const engine = localEngine();
    setStatus(null);
    setStage("checking");

    function finish(reason: typeof status) {
      if (operation.current !== id) return;
      operation.current++;
      active.current = null;
      setStatus(reason);
      setStage("idle");
    }

    try {
      const availability = await engine?.available?.({ langs: [lang], processLocally: true });
      if (availability !== "available" || !engine) {
        finish(availability === "downloadable" && engine?.install ? "downloadable"
          : availability === "downloading" ? "downloading" : "language");
        return;
      }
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

  async function install() {
    const engine = localEngine();
    if (!enabled || !engine?.install) return;
    const id = ++operation.current;
    setStatus(null);
    setStage("installing");
    let installed = false;
    try {
      installed = await engine.install({ langs: [lang], processLocally: true });
    } catch {
      // Browser policy or a failed download can leave typed commands as the fallback.
    }
    if (operation.current !== id) return;
    setStatus(installed ? "ready" : "install-failed");
    setStage("idle");
  }

  function stop() {
    operation.current++;
    const recognition = active.current;
    active.current = null;
    setStage("idle");
    cancel(recognition);
  }

  let message = "";
  switch (status ?? stage) {
    case "device":
      message = t("Microphone or on-device speech input is unavailable. Type your command.", "মাইক্রোফোন বা স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। লিখে চালিয়ে যান।", "الميكروفون أو الإدخال الصوتي على الجهاز غير متاح. اكتب طلبك.");
      break;
    case "language":
      message = t("On-device speech input for this language is unavailable. Type your command.", "এই ভাষার স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। কমান্ডটি লিখুন।", "الإدخال الصوتي على الجهاز غير متاح لهذه اللغة. اكتب طلبك.");
      break;
    case "downloadable":
      message = t("Install this language pack for on-device voice input, or type your command.", "এই ডিভাইসে ভয়েস ইনপুটের জন্য ভাষা প্যাক ইনস্টল করুন অথবা কমান্ডটি লিখুন।", "ثبّت حزمة اللغة للإدخال الصوتي على الجهاز أو اكتب طلبك.");
      break;
    case "install-failed":
      message = t("The browser could not install the language pack. Retry or type your command.", "ব্রাউজার ভাষা প্যাক ইনস্টল করতে পারেনি। আবার চেষ্টা করুন অথবা কমান্ডটি লিখুন।", "تعذّر تثبيت حزمة اللغة في المتصفح. أعد المحاولة أو اكتب طلبك.");
      break;
    case "ready":
      message = t("Language pack ready. Start voice input when you are ready.", "ভাষা প্যাক প্রস্তুত। চাইলে এখন ভয়েস ইনপুট চালু করুন।", "حزمة اللغة جاهزة. ابدأ الإدخال الصوتي عندما تكون مستعدًا.");
      break;
    case "installing":
    case "downloading":
      message = t("Downloading the language pack. You can still type your command.", "ভাষা প্যাক ডাউনলোড হচ্ছে। এর মধ্যেও কমান্ড লিখতে পারবেন।", "جارٍ تنزيل حزمة اللغة. لا يزال بإمكانك كتابة طلبك.");
      break;
    case "listening":
      message = t("Listening…", "শুনছি…", "جارٍ الاستماع…");
      break;
    case "checking":
      message = t("Checking the language…", "ভাষার সুবিধা যাচাই করছি…", "جارٍ التحقق من اللغة…");
      break;
  }

  return (
    <div>
      <label>{t("Voice input language", "ভয়েস ইনপুটের ভাষা", "لغة الإدخال الصوتي")}
        <select value={lang} disabled={stage !== "idle"} onChange={(event) => {
          setLanguage(event.target.value);
          setStatus(null);
        }}>
          <option value="bn-BD">বাংলা</option>
          <option value="en-US"><LocalText value={"English"} /></option>
        </select>
      </label>
      {stage === "idle" && (status === "downloadable" || status === "install-failed"
        ? <button type="button" onClick={install}>{t("Install on-device language pack", "ডিভাইসে ভাষা প্যাক ইনস্টল করুন", "ثبّت حزمة اللغة على الجهاز")}</button>
        : <button type="button" onClick={start}>{t("Use on-device voice input", "এই ডিভাইসে ভয়েস ইনপুট নিন", "استخدم الإدخال الصوتي على الجهاز")}</button>)}
      {(stage === "checking" || stage === "listening") &&
        <button type="button" onClick={stop}>{t("Stop voice input", "ভয়েস ইনপুট থামান", "أوقف الإدخال الصوتي")}</button>}
      <span role="status">{message}</span>
    </div>
  );
}
