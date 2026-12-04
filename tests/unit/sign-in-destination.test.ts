import { expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { signInDestination } from "../../app/.server/sign-in-destination";

it.each([
  ["platform_founder", "aal2", true, true, "/executive"],
  ["platform_executive", "aal2", true, true, "/executive"],
  ["platform_founder", "aal1", true, true, "/auth/mfa?next=executive"],
  ["platform_executive", "aal1", true, true, "/auth/mfa?next=executive"],
  [null, "aal2", true, true, "/account?onboarding=invite"],
  [null, "aal1", false, true, "/track"],
  ["platform_founder", "aal2", true, false, "/login?reason=confirm_email"],
] as const)(
  "routes verified account %s at %s (invited=%s, confirmed=%s)",
  async (office, level, invited, confirmed, path) => {
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: { office } }),
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: async () => ({
            data: { currentLevel: level },
          }),
        },
      },
    };
    const user = {
      email_confirmed_at: confirmed ? "verified" : undefined,
      invited_at: invited ? "invited" : undefined,
    } as User;
    expect(
      await signInDestination(
        client as unknown as SupabaseClient,
        user,
        new Headers(),
        "/track",
      ),
    ).toBe(path);
    if (!confirmed) expect(client.rpc).not.toHaveBeenCalled();
  },
);
