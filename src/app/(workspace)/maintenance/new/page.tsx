import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { requireActiveUser } from "@/server/require-active-user";
import { MaintenanceUnitPicker } from "../unit-picker";
export const metadata: Metadata = { title: "Catat perawatan | Housekeeping" };
export default async function NewMaintenancePage() {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "maintenance:handover")) redirect("/access-denied");
  return <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
    <WorkspacePageHeading fallbackHref="/maintenance">
      <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Catat perawatan</h1>
      <p className="mt-1 text-sm leading-6">Pilih unit inventaris, lalu catat masalah dan bukti awal perawatannya.</p>
    </WorkspacePageHeading>
    <MaintenanceUnitPicker />
  </main>;
}
