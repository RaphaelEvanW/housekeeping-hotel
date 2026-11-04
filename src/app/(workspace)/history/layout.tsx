import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import { GlobalHistoryView } from "./history-view";

export default async function HistoryLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<GlobalHistoryView state={{ status: "loading" }} />}>{children}</Suspense>;
}
