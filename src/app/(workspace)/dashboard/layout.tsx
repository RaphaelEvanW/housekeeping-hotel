import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import { DashboardOverview } from "./dashboard-overview";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<DashboardOverview summary={null} />}>{children}</Suspense>;
}
