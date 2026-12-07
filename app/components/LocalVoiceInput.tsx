import { LocalText } from "./Language";
import { useEffect, useRef, useState } from "react";

type Recognition = {
  processLocally: boolean; lang:string; continuous:boolean; interimResults:boolean;
  onresult: ((event:{results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void)|null;
  onerror:(()=>void)|null; onend:(()=>void)|null; start():void; abort():void;
};
type Engine = {new():Recognition; available?(options:{langs:string[];processLocally:true}):Promise<string>};
export function LocalVoiceInput({onText}:{onText:(text:string)=>void}) {
  const active=useRef<Recognition|null>(null),operation=useRef(0);
  const [lang,setLang]=useState("bn-BD"),[stage,setStage]=useState<"idle"|"checking"|"listening">("idle"),[message,setMessage]=useState("");
  useEffect(()=>()=>{operation.current++;const recognizer=active.current;
    if(recognizer){recognizer.onresult=null;recognizer.onend=null;recognizer.onerror=null;recognizer.abort();}},[]);
  async function start() {
    const id=++operation.current;
    const browser=window as Window & {SpeechRecognition?:Engine;webkitSpeechRecognition?:Engine};
    const engine=browser.SpeechRecognition??browser.webkitSpeechRecognition;
    setMessage("");setStage("checking");
    try {
      if(!engine?.available || await engine.available({langs:[lang],processLocally:true})!=="available") throw new Error();
      if(operation.current!==id)return;
      const rec=new engine();
      if(!("processLocally" in rec))throw new Error();
      rec.processLocally=true;rec.lang=lang;rec.continuous=false;rec.interimResults=false;
      rec.onresult=e=>{const last=e.results[e.results.length-1];if(operation.current===id && last?.isFinal)onText(last[0].transcript.trim().slice(0,480));};
      rec.onerror=()=>{if(operation.current===id)setMessage("মাইক্রোফোন বা স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। লিখে চালিয়ে যান।");};
      rec.onend=()=>{if(operation.current===id){active.current=null;setStage("idle");}};
      active.current=rec;rec.start();setStage("listening");
    } catch {
      if(operation.current===id){active.current=null;setStage("idle");setMessage("এই ভাষার স্থানীয় ভয়েস ইনপুট পাওয়া যায়নি। কমান্ডটি লিখুন।");}
    }
  }
  function stop(){operation.current++;active.current?.abort();active.current=null;setStage("idle");}
  return <div><label>ভয়েস ইনপুটের ভাষা<select value={lang} disabled={stage!=="idle"} onChange={e=>setLang(e.target.value)}>
    <option value="bn-BD">বাংলা</option><option value="en-US"><LocalText value={"English"} /></option></select></label>
    {stage==="idle"?<button type="button" onClick={start}>এই ডিভাইসে ভয়েস ইনপুট নিন</button>:<button type="button" onClick={stop}>ভয়েস ইনপুট থামান</button>}
    <span role="status">{message || (stage==="listening"?"শুনছি…":stage==="checking"?"ভাষার সুবিধা যাচাই করছি…":"")}</span></div>;
}
