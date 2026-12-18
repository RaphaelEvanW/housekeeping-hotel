import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { requireActiveUser } from "@/server/require-active-user";
import { MaintenanceUnitPicker } from "../unit-picker";
export const metadata: Metadata = { title: "Mulai maintenance unit | Housekeeping" };
export default async function NewMaintenancePage() {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "maintenance:handover")) redirect("/access-denied");
  return <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
    <header className="rounded-lg border border-ws-divider border-t-2 border-t-ws-primary bg-ws-surface p-4 md:p-5">
      <WorkspacePageHeading fallbackHref="/maintenance">
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Mulai maintenance unit</h1>
        <p className="mt-1 text-sm leading-6">Pilih unit fisik, lalu isi kondisi, tujuan serah terima, dan foto awal.</p>
      </WorkspacePageHeading>
    </header>
    <MaintenanceUnitPicker />
  </main>;
}
