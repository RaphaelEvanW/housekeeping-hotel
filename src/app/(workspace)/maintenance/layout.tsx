import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import MaintenanceLoading from "./maintenance-loading";

export default async function MaintenanceLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<MaintenanceLoading />}>{children}</Suspense>;
}
