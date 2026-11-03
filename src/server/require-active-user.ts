import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { getActiveUser } from "@/server/get-active-user";

export const requireActiveUser = cache(async function requireActiveUser() {
  const user = await getActiveUser();

  if (!user) {
    redirect("/login");
  }

  return user;
});
