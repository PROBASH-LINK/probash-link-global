import { test, expect } from "@playwright/test";
import { build } from "esbuild";
test("offline Bangla dictation fills the command and waits for confirmation",async({page})=>{
  const fixture=await build({write:false,bundle:true,jsx:"automatic",platform:"browser",define:{"process.env.NODE_ENV":JSON.stringify("production")},stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {createMemoryRouter,RouterProvider} from "react-router";
    import {AvailabilityAssistant} from "./app/components/AvailabilityAssistant";

    window.SpeechRecognition=class{
      processLocally=false;
      static available(options){return Promise.resolve(options.processLocally && options.langs[0]==='bn-BD'?'available':'unavailable')}
      start(){if(!this.processLocally)throw Error();this.onresult({results:[{isFinal:true,0:{transcript:'আমার সময়সীমা'}}]});queueMicrotask(()=>this.onend())}
      abort(){}
    };
    const router=createMemoryRouter([{path:"/",element:<AvailabilityAssistant accepting={false}/>}]);
    createRoot(document.querySelector('#app')).render(<RouterProvider router={router}/>);
    ` }});
  await page.route("**/__qa/assistant-voice.js",route=>route.fulfill({contentType:"text/javascript",body:fixture.outputFiles[0].text}));
  await page.route("**/__qa/assistant-voice",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:'<div id="app"></div><script src="/__qa/assistant-voice.js"></script>'}));
  const submitted:string[]=[];page.on("request",r=>{if(r.method()==="POST")submitted.push(r.url())});
  await page.goto("/__qa/assistant-voice");await page.getByText("CRM assistant · লিড সহকারী").click();
  await page.getByRole("button",{name:"এই ডিভাইসে ভয়েস ইনপুট নিন"}).click();
  await expect(page.getByRole("textbox",{name:"Command"})).toHaveValue("আমার সময়সীমা");
  await expect(page.getByRole("button",{name:"নিশ্চিত করুন · আমার কাজের সময়সীমা"})).toBeVisible();
  expect(submitted).toEqual([]);
  await page.getByRole("combobox").selectOption("en-US");
  await page.getByRole("button",{name:"এই ডিভাইসে ভয়েস ইনপুট নিন"}).click();
  await expect(page.getByRole("status")).toContainText("কমান্ডটি লিখুন");
});
