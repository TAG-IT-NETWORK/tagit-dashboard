import { cookies } from "next/headers";

import { CONFIRM_COOKIE } from "./config";

/**
 * This person's own Confirm switch, from their browser. SERVER ONLY. It is a
 * preference, not a permission: the Manager check and TAG IT's switch are
 * made on the server every time (confirmAllowed in ./config.ts).
 */
export async function confirmPreferred(): Promise<boolean> {
  try {
    return (await cookies()).get(CONFIRM_COOKIE)?.value === "on";
  } catch {
    return false;
  }
}
