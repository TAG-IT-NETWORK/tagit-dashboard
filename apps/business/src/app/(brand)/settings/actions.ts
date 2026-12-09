"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SIGN_IN_PATH } from "@/lib/access";
import { assistantConfirmEnabled, assistantEnabled, CONFIRM_COOKIE } from "@/lib/assistant/config";
import { loadBrand } from "@/lib/brand-request";

/**
 * A Manager's own switch: confirm changes Ask TAG IT drafts, from the chat.
 * SERVER ONLY. Stored as a cookie on the Manager's browser, so it is theirs
 * alone. It only ever narrows what is allowed: the confirm action still
 * checks the session, the Manager role and TAG IT's own switch
 * (ASSISTANT_CONFIRM) on every press.
 */

export interface ConfirmSwitchState {
  on: boolean;
  problem: string | null;
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

export async function setChatConfirm(
  previous: ConfirmSwitchState,
  formData: FormData,
): Promise<ConfirmSwitchState> {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  if (!assistantEnabled() || !assistantConfirmEnabled()) {
    return { on: false, problem: "This is not available yet. Your TAG IT contact can turn it on." };
  }
  if (brand.session.role !== "admin") {
    return { on: previous.on, problem: "Only a Manager of your brand can turn this on." };
  }
  const on = formData.get("on") === "on";
  const jar = await cookies();
  if (on) {
    jar.set(CONFIRM_COOKIE, "on", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: YEAR_SECONDS,
    });
  } else {
    jar.delete(CONFIRM_COOKIE);
  }
  return { on, problem: null };
}
