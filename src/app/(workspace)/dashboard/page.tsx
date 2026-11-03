import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { hasPermission } from "@/lib/permissions";
import { getDashboardSummary } from "@/server/dashboard-summary";
import { requireActiveUser } from "@/server/require-active-user";
import { DashboardOverview } from "./dashboard-overview";

export const metadata: Metadata = { title: "Dashboard | Housekeeping" };

export default async function DashboardPage() {
  const user = await requireActiveUser();

  if (!hasPermission(user.roles, "dashboard:view")) {
    redirect("/access-denied");
  }

  const summary = await getDashboardSummary();

  return (
    <DashboardOverview
      summary={summary}
      links={{
        inventory: hasPermission(user.roles, "inventory:view"),
        guests: hasPermission(user.roles, "guests:view"),
        history: hasPermission(user.roles, "history:view"),
      }}
    />
  );
}
