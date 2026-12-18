import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { departmentLabel, getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import { getDashboardSummary } from "@/server/dashboard-summary";
import { requireActiveUser } from "@/server/require-active-user";
import { DashboardOverview } from "./dashboard-overview";

export const metadata: Metadata = { title: "Dashboard | Housekeeping" };

export default async function DashboardPage() {
  const user = await requireActiveUser();

  if (!hasPermission(user.roles, "dashboard:view")) {
    redirect("/access-denied");
  }

  const departments = getAccessibleDepartments(user.roles);
  const summary = await getDashboardSummary(
    departments,
    { includeActivity: hasPermission(user.roles, "inventory:view") },
  );

  return (
    <DashboardOverview
      summary={summary}
      eyebrow={departmentLabel(departments).replace("Divisi ", "Operasional ").replace("Semua divisi", "Operasional semua divisi")}
      links={{
        inventory: hasPermission(user.roles, "inventory:view"),
        guests: hasPermission(user.roles, "guests:view"),
        maintenance: hasPermission(user.roles, "maintenance:view"),
        audit: hasPermission(user.roles, "audit:view"),
        loss: hasPermission(user.roles, "loss:view"),
      }}
    />
  );
}
