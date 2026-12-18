import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import { listGlobalHistory } from "@/server/global-history";
import { globalHistoryInputSchema } from "@/server/global-history-input";
import { requireActiveUser } from "@/server/require-active-user";
import { GlobalHistoryView } from "./history-view";

export const metadata: Metadata = { title: "Riwayat | Housekeeping" };

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "history:view")) {
    redirect("/access-denied");
  }

  const raw = await searchParams;
  const parsed = globalHistoryInputSchema.safeParse(raw);

  if (!parsed.success) {
    return <GlobalHistoryView state={{ status: "invalid" }} />;
  }

  const { q, activity, from, to, page } = parsed.data;
  const result = await listGlobalHistory({
    q,
    activity,
    from,
    to,
    page: String(page),
    pageSize: "10",
  }, { departments: getAccessibleDepartments(user.roles) });

  return <GlobalHistoryView state={{ status: "ready", ...result }} />;
}
