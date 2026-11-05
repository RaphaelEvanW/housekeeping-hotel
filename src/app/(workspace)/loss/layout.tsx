import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import LossLoading from "./loss-loading";

export default async function LossLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<LossLoading />}>{children}</Suspense>;
}
