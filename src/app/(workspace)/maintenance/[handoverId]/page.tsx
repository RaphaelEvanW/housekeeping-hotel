import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { maintenanceLabels } from "@/lib/maintenance-workflow";
import { hasPermission } from "@/lib/permissions";
import { conditionLabels, readinessLabels } from "@/lib/unit-state-labels";
import { unitDisplayName } from "@/lib/unit-display-name";
import { db } from "@/server/db";
import { requireActiveUser } from "@/server/require-active-user";
import { getUnitMaintenance } from "@/server/unit-maintenance";
import { completeMaintenanceInputSchema, maintenanceIdSchema } from "@/server/unit-maintenance-input";
import { getMaintenanceRow } from "@/server/maintenance-log";
import { readMaintenanceCompletion } from "@/server/complete-maintenance";
import { getStockLocations } from "@/server/stock-locations";
import { UnitHistoryPhoto } from "../../inventory/unit-history-photo";
import { UnitHistory } from "../../inventory/unit-history";
import { MaintenanceActionDialog } from "../workflow-dialog";
export const metadata: Metadata = { title: "Detail perawatan | Housekeeping" };
const time = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const box = "space-y-4 rounded-lg border border-ws-divider bg-ws-surface p-4 md:p-5";
export default async function MaintenanceDetailPage({ params }: { params: Promise<{ handoverId: string }> }) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "maintenance:view")) redirect("/access-denied");
  const { handoverId } = await params;
  if (!maintenanceIdSchema.safeParse(handoverId).success) notFound();
  const [row, pair, completion, locations] = await Promise.all([
    getMaintenanceRow(handoverId), getUnitMaintenance(handoverId), readMaintenanceCompletion(handoverId),
    hasPermission(user.roles, "maintenance:receive") ? getStockLocations() : Promise.resolve([]),
  ]);
  if (!row || !pair) notFound();
  const unit = await db.itemUnit.findUnique({ where: { id: row.unitId }, include: { item: { select: { name: true } } } });
  if (!unit) notFound();
  const code = "HK-" + String(unit.unitNumber).padStart(6, "0");
  const unitProps = { id: unit.id, unitCode: code, name: unit.name, serialNumber: unit.serialNumber,
    itemName: unit.item.name, condition: unit.condition, updatedAt: unit.updatedAt.toISOString() };
  const work = completion ? completeMaintenanceInputSchema.pick({
    condition: true, performedBy: true, workPerformed: true, workCompletedAt: true,
  }).safeParse(completion.after) : null;
  if (completion && !work?.success) throw new Error("Invalid maintenance completion record");
  const eligible = row.latest && unit.lifecycle === "ACTIVE" && unit.lossState === "NONE";
  const inEngineering = eligible && unit.custody === "ENGINEERING" && unit.readiness === "ON_HOLD";
  const canVerify = eligible && Boolean(pair.after) && row.status !== "DONE" &&
    unit.custody === "HOUSEKEEPING" && unit.readiness !== "CLEAR";
  return <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
    <WorkspacePageHeading fallbackHref="/maintenance">
      <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Detail perawatan</h1>
      <p className="mt-1 break-words text-sm">{unitDisplayName(unitProps)} · {code}</p>
    </WorkspacePageHeading>
    <section aria-labelledby="maintenance-current" className={box}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="maintenance-current" className="font-medium text-ws-strong">{unit.item.name}</h2>
        <span className="rounded bg-ws-inset px-2 py-1 text-xs text-ws-strong">{maintenanceLabels[row.status]}</span>
      </div>
      <p className="text-sm">Kondisi unit tercatat: {conditionLabels[unit.condition]} · {readinessLabels[unit.readiness]}</p>
      {row.verificationResult === "UNFIT_FOR_USE" ? <p className="text-sm leading-6 text-ws-danger">Hasil verifikasi terakhir: belum layak digunakan. Unit tetap ditahan dari peminjaman.</p> : null}
      {!row.latest ? <p className="text-sm leading-6">Unit memiliki catatan perawatan yang lebih baru. Halaman ini menampilkan riwayat perawatan sebelumnya.</p> : null}
      <div className="flex flex-wrap gap-3">
        {inEngineering && !pair.after && !completion && hasPermission(user.roles, "maintenance:receive")
          ? <MaintenanceActionDialog kind="COMPLETE" unit={unitProps} handoverId={handoverId} /> : null}
        {inEngineering && !pair.after && work?.success && hasPermission(user.roles, "maintenance:receive")
          ? <MaintenanceActionDialog kind="RECEIVE" unit={unitProps} handoverId={handoverId} completedWork={work.data} locations={locations} /> : null}
        {canVerify && hasPermission(user.roles, "inspection:verify")
          ? <MaintenanceActionDialog kind="VERIFY" unit={unitProps} handoverId={handoverId} /> : null}
        <Link href={"/inventory?" + new URLSearchParams({ item: unit.itemId })} className="ws-button-secondary">Lihat inventaris</Link>
      </div>
    </section>
    <section aria-labelledby="maintenance-timeline" className={box}>
      <h2 id="maintenance-timeline" className="font-medium text-ws-strong">Riwayat perawatan</h2>
      <ol className="space-y-5">
        <li className="space-y-2 border-l-2 border-ws-control pl-3">
          <h3 className="text-sm font-semibold text-ws-strong">Maintenance</h3>
          <p className="text-xs">Dicatat {time.format(pair.before.recordedAt)} WIB · {pair.before.recordedBy.name}</p>
          {typeof pair.before.after.occurredAt === "string" ? <p className="text-xs">Mulai {time.format(new Date(pair.before.after.occurredAt))} WIB</p> : null}
          {typeof pair.before.after.handedOverTo === "string" ? <p className="text-sm">Penerima: {pair.before.after.handedOverTo}</p> : null}
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{pair.before.notes}</p>
          <ul className="flex flex-wrap gap-3">{pair.before.photos.map((photo, index) => <UnitHistoryPhoto key={photo.id} url={photo.url} label={"Bukti awal perawatan " + (index + 1)} />)}</ul>
        </li>
        {completion && work?.success ? <li className="space-y-2 border-l-2 border-ws-control pl-3">
          <h3 className="text-sm font-semibold text-ws-strong">Selesai maintenance</h3>
          <p className="text-xs">Pekerjaan selesai {time.format(new Date(work.data.workCompletedAt))} WIB · {work.data.performedBy}</p>
          <p className="text-xs">Dicatat {time.format(completion.recordedAt)} WIB · {completion.recordedBy.name}</p>
          <p className="text-sm">Hasil kondisi: {conditionLabels[work.data.condition]}</p>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{work.data.workPerformed}</p>
        </li> : null}
        {pair.after ? <li className="space-y-2 border-l-2 border-ws-control pl-3">
          <h3 className="text-sm font-semibold text-ws-strong">Menunggu verifikasi</h3>
          <p className="text-xs">Penerimaan dicatat {time.format(pair.after.recordedAt)} WIB · {pair.after.recordedBy.name}</p>
          {typeof pair.after.after.occurredAt === "string" ? <p className="text-xs">Diterima {time.format(new Date(pair.after.after.occurredAt))} WIB</p> : null}
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{pair.after.notes}</p>
          <ul className="flex flex-wrap gap-3">{pair.after.photos.map((photo, index) => <UnitHistoryPhoto key={photo.id} url={photo.url} label={"Bukti penerimaan perawatan " + (index + 1)} />)}</ul>
        </li> : null}
        {row.verificationResult ? <li className="border-l-2 border-ws-control pl-3 text-sm">
          Hasil verifikasi terakhir: {row.verificationResult === "FIT_FOR_USE" ? "Layak digunakan · Selesai" : "Belum layak digunakan"}
        </li> : null}
      </ol>
    </section>
    <section className={box}>
      <h2 className="font-medium text-ws-strong">Riwayat aktivitas unit</h2>
      <p className="text-sm leading-6">Lihat seluruh aktivitas dan putaran pemeriksaan unit beserta petugas dan bukti fotonya.</p>
      <UnitHistory unitId={unit.id} unitCode={code} />
    </section>
  </main>;
}
