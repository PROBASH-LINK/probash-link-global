import { takeApplicationReturn } from "./application-return";
import { data } from "react-router";
import type { SupabaseClient, User } from "@supabase/supabase-js";

export async function signInDestination(
  client: SupabaseClient,
  user: User,
  headers: Headers,
  fallback: "/track" | "/account",
  request?: Request,
) {
  if (!user.email_confirmed_at) return "/login?reason=confirm_email";
  const account = await client.rpc("global_my_account");
  if (account.error)
    throw data("Unable to load your workspace. Please try again.", {
      status: 503,
      headers,
    });
  const office = account.data?.office;
  const application=request?takeApplicationReturn(request,headers):null;
  if (office !== "platform_founder" && office !== "platform_executive")
    return user.invited_at ? "/account?onboarding=invite" : application??fallback;
  const level = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level.error)
    throw data("Unable to verify session assurance.", { status: 503, headers });
  return level.data.currentLevel === "aal2"
    ? "/executive"
    : "/auth/mfa?next=executive";
}
