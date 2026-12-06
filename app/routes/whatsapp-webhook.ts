import { type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { authConfigured } from "../.server/platform";
import { providerChannels, storeWhatsAppMessages, storeWhatsAppStatuses, whatsappChallenge, whatsappWebhook } from "../.server/whatsapp";

export function loader({request}:LoaderFunctionArgs){return whatsappChallenge(request);}
export function action({request}:ActionFunctionArgs){
  if(!authConfigured())return new Response(null,{status:503});
  return whatsappWebhook(request,process.env.PLG_WHATSAPP_APP_SECRET,providerChannels(),storeWhatsAppMessages,storeWhatsAppStatuses);
}
