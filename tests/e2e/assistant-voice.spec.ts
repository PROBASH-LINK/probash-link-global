import { test, expect, type Page } from "@playwright/test";
import { build } from "esbuild";
async function mountVoiceAssistant(page: Page) {
  const fixture=await build({write:false,bundle:true,jsx:"automatic",platform:"browser",define:{"process.env.NODE_ENV":JSON.stringify("production")},stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {createMemoryRouter,RouterProvider} from "react-router";
    import {AvailabilityAssistant} from "./app/components/AvailabilityAssistant";

    const mode = new URLSearchParams(location.search);
    const errorOnly = mode.has("speech-error");
    let installed = false;
    let installAttempts = 0;
    window.SpeechRecognition=class{
      processLocally=false;
      static available(options) {
        if (!options.processLocally) return Promise.resolve('unavailable');
        if (options.langs[0] === 'bn-BD') return Promise.resolve('available');
        if (mode.has("download") && options.langs[0] === 'en-US') return Promise.resolve(installed ? 'available' : 'downloadable');
        return Promise.resolve('unavailable');
      }
      static install(options) {
        if (!options.processLocally || options.langs[0] !== 'en-US') return Promise.resolve(false);
        if (installAttempts++ === 0) return Promise.resolve(false);
        installed = true;
        return Promise.resolve(true);
      }
      start(){
        if(!this.processLocally)throw Error();
        document.documentElement.dataset.recordingStarted = "true";
        const transcript = this.lang === 'en-US' ? 'My deadlines' : 'আমার সময়সীমা';
        const event={results:[{isFinal:true,0:{transcript}}]};
        if (mode.has("listening")) {
          const lateResult = this.onresult;
          this.afterAbort = () => lateResult(event);
          return;
        }
        if (errorOnly) {
          this.onerror();
          this.onresult(event);
          return;
        }
        this.onresult(event);
        queueMicrotask(()=>this.onend());
      }
      abort(){
        document.documentElement.dataset.speechAborted = "true";
        this.afterAbort?.();
      }
    };
    const router=createMemoryRouter([{path:"/",element:<AvailabilityAssistant accepting={false}/>}]);
    createRoot(document.querySelector('#app')).render(<RouterProvider router={router}/>);
    ` }});
  await page.route("**/__qa/assistant-voice.js",route=>route.fulfill({contentType:"text/javascript",body:fixture.outputFiles[0].text}));
  await page.route(url=>url.pathname==="/__qa/assistant-voice",route=>route.fulfill({contentType:"text/html; charset=utf-8",body:'<div id="app"></div><script src="/__qa/assistant-voice.js"></script>'}));
  const submitted: string[] = [];
  page.on("request", request => { if (request.method() === "POST") submitted.push(request.url()); });
  return submitted;
}

test("on-device dictation localizes controls, waits for confirmation and recovers after a speech error", async ({ page }) => {
  const submitted = await mountVoiceAssistant(page);
  await page.goto("/__qa/assistant-voice");await page.getByText("CRM assistant · লিড সহকারী").click();
  const language = page.getByRole("combobox",{name:"Voice input language"});
  const start = page.getByRole("button",{name:"Use on-device voice input"});
  await expect(language).toHaveValue("en-US");
  await start.click();
  await expect(page.getByRole("status")).toContainText("Type your command");
  await language.selectOption("bn-BD");
  await start.click();
  await expect(page.getByRole("textbox",{name:"Command"})).toHaveValue("আমার সময়সীমা");
  await expect(page.getByRole("button",{name:"Confirm · My deadlines"})).toBeVisible();
  expect(submitted).toEqual([]);

  await page.goto("/__qa/assistant-voice?speech-error");
  await page.getByText("CRM assistant · লিড সহকারী").click();
  await language.selectOption("bn-BD");
  await start.click();
  await expect(page.getByRole("status")).toContainText("Microphone or on-device speech input is unavailable");
  await expect(start).toBeVisible();
  await expect(page.getByRole("textbox",{name:"Command"})).toHaveValue("");
  expect(submitted).toEqual([]);

  await page.goto("/__qa/assistant-voice?listening");
  const panel = page.getByText("CRM assistant · লিড সহকারী");
  await panel.click();
  await language.selectOption("bn-BD");
  await start.click();
  await expect(page.getByRole("button",{name:"Stop voice input"})).toBeVisible();
  await panel.click();
  await expect(page.locator("html")).toHaveAttribute("data-speech-aborted", "true");
  await panel.click();
  await expect(page.getByRole("textbox",{name:"Command"})).toHaveValue("");
  await expect(language).toHaveValue("bn-BD");
  expect(submitted).toEqual([]);
});

test("installing a downloadable language pack requires a second action to start local dictation", async ({ page }) => {
  const submitted = await mountVoiceAssistant(page);
  await page.goto("/__qa/assistant-voice?download");
  await page.getByText("CRM assistant · লিড সহকারী").click();
  const start = page.getByRole("button", { name: "Use on-device voice input" });
  await start.click();
  await expect(page.getByRole("status")).toContainText("Install this language pack");
  const install = page.getByRole("button", { name: "Install on-device language pack" });
  await install.click();
  await expect(page.getByRole("status")).toContainText("The browser could not install the language pack");
  expect(await page.locator("html").getAttribute("data-recording-started")).toBeNull();
  await install.click();
  await expect(page.getByRole("status")).toContainText("Language pack ready");
  expect(await page.locator("html").getAttribute("data-recording-started")).toBeNull();
  await expect(page.getByRole("textbox", { name: "Command" })).toHaveValue("");
  await start.click();
  await expect(page.getByRole("textbox", { name: "Command" })).toHaveValue("My deadlines");
  await expect(page.getByRole("button", { name: "Confirm · My deadlines" })).toBeVisible();
  expect(submitted).toEqual([]);
});
