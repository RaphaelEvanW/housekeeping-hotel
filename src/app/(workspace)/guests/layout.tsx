import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import GuestsLoading from "./guests-loading";

export default async function GuestsLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<GuestsLoading />}>{children}</Suspense>;
}
