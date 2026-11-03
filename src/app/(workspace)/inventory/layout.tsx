import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

import InventoryLoading from "./inventory-loading";

export default async function InventoryLayout({ children }: { children: ReactNode }) {
  const mode = (await headers()).get("sec-fetch-mode");
  if (mode !== "navigate") return children;

  return <Suspense fallback={<InventoryLoading />}>{children}</Suspense>;
}
