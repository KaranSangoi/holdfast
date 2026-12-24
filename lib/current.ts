import { cookies } from "next/headers";
import { COOKIE, isKey, openWorkspace } from "./workspace";

/** The space this visitor is in. proxy.ts makes sure pages always have a cookie. */
export async function currentWorkspace() {
  const key = (await cookies()).get(COOKIE)?.value;
  if (!isKey(key)) throw new Error("No space yet. Reload the page.");
  return openWorkspace(key);
}
