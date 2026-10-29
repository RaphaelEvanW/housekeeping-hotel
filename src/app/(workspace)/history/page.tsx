import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireActiveUser } from "@/server/require-active-user";
import { GlobalHistoryView } from "./history-view";

export const metadata: Metadata = { title: "Riwayat | Housekeeping" };
export default async function HistoryPage() {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "history:view")) redirect("/access-denied");
  return <GlobalHistoryView state={{ status: "unavailable" }} />;
}
