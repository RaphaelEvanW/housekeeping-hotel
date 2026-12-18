import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import {
  lossStatusLabels,
  methodLabels,
  resolutionLabels,
} from "@/lib/loss-workflow";
import { unitDisplayName } from "@/lib/unit-display-name";
import {
  conditionLabels,
  custodyLabels,
  readinessLabels,
} from "@/lib/unit-state-labels";
import { borrowingLossReportIdSchema } from "@/server/borrowing-loss-input";
import { getBorrowingRecovery } from "@/server/recover-borrowed-unit";
import { db } from "@/server/db";
import { isLossReportOutsideDepartments } from "@/server/department-scope";
import { requireActiveUser } from "@/server/require-active-user";
import { getStockLocations } from "@/server/stock-locations";
import { ReportBorrowingLossDialog } from "../../guests/report-borrowing-loss-dialog";
import { UnitHistoryPhoto } from "../../inventory/unit-history-photo";
import {
  DecideSettlementDialog,
  ProposeSettlementDialog,
  RecoverLossDialog,
} from "../workflow-dialogs";

export const metadata: Metadata = { title: "Detail kehilangan | Housekeeping" };
const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});
const box =
  "space-y-4 rounded-lg border border-ws-divider bg-ws-surface p-4 md:p-5";
export default async function LossDetailPage({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "loss:view")) redirect("/access-denied");
  const { reportId } = await params;
  if (!borrowingLossReportIdSchema.safeParse(reportId).success) notFound();
  if (await isLossReportOutsideDepartments(reportId, getAccessibleDepartments(user.roles))) notFound();
  const result = await getBorrowingRecovery(reportId);
  if (!result) notFound();
  const { report, recovery } = result;
  const [line, locations] = await Promise.all([
    db.borrowingLine.findUnique({
      where: { id: report.borrowingLineId },
      select: {
        status: true,
        resolutionMethod: true,
        resolvedAt: true,
        unit: {
          select: {
            id: true,
            itemId: true,
            unitNumber: true,
            name: true,
            serialNumber: true,
            condition: true,
            custody: true,
            readiness: true,
            lossState: true,
            updatedAt: true,
            item: { select: { name: true } },
          },
        },
      },
    }),
    hasPermission(user.roles, "loss:recover")
      ? getStockLocations()
      : Promise.resolve([]),
  ]);
  if (!line) notFound();
  const unit = line.unit,
    code = "HK-" + String(unit.unitNumber).padStart(6, "0");
  const displayName = unitDisplayName({ ...unit, unitCode: code });
  const visit = report.borrowingLine.borrowing;
  const visitId = visit.guestVisitId;
  const approved = report.status === "APPROVED";
  const openLoss =
    approved &&
    line.status === "OUTSTANDING" &&
    unit.custody === "GUEST" &&
    unit.lossState === "LOST";
  const pending = report.settlements.some((s) => s.status === "PENDING");
  const previousSettlement =
    line.status === "SETTLED" &&
    report.settlements.some(
      (s) => s.status === "APPROVED" && s.method === line.resolutionMethod,
    );
  const canRecover =
    approved &&
    !recovery &&
    unit.custody === "GUEST" &&
    unit.lossState === "LOST" &&
    unit.readiness === "ON_HOLD" &&
    (openLoss || previousSettlement);
  const resolution =
    line.resolutionMethod && line.resolutionMethod in resolutionLabels
      ? resolutionLabels[line.resolutionMethod]
      : "Diselesaikan";
  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading fallbackHref="/loss">
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">
          Detail kehilangan
        </h1>
        <p className="mt-1 break-words text-sm">
          {displayName} · {code}
        </p>
      </WorkspacePageHeading>
      <section aria-labelledby="loss-report-heading" className={box}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="loss-report-heading" className="font-medium text-ws-strong">
            Laporan kehilangan
          </h2>
          <span className="rounded bg-ws-inset px-2 py-1 text-xs text-ws-strong">
            {lossStatusLabels[report.status]}
          </span>
        </div>
        <p className="break-words text-sm">
          {visit.primaryGuestNameSnapshot} · Kamar {visit.roomNumberSnapshot}
        </p>
        <p className="break-words text-sm">{unit.item.name}</p>
        <p className="text-xs">
          {time.format(report.reportedAt)} WIB · {report.reportedBy.name}
        </p>
        <p className="whitespace-pre-wrap break-words text-sm leading-6">
          {report.notes}
        </p>
        {report.closedAt ? (
          <p className="text-xs">
            Keputusan {time.format(report.closedAt)} WIB ·{" "}
            {report.closedBy?.name ?? "Petugas tidak tersedia"}
          </p>
        ) : null}
        {report.closureNotes ? (
          <p className="whitespace-pre-wrap break-words text-sm">
            {report.closureNotes}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Link
            href={"/guests/" + visitId + "#riwayat-peminjaman"}
            className="ws-button-secondary"
          >
            Riwayat tamu
          </Link>
          {report.status === "PENDING" &&
          hasPermission(user.roles, "loss:decide") ? (
            <ReportBorrowingLossDialog
              visit={{
                id: visitId,
                primaryGuestName: visit.primaryGuestNameSnapshot,
                roomNumber: visit.roomNumberSnapshot,
              }}
              line={{
                id: report.borrowingLineId,
                displayName,
                itemName: unit.item.name,
                unitCode: code,
              }}
              review={{ id: report.id, notes: report.notes }}
            />
          ) : null}
        </div>
      </section>
      <section aria-labelledby="loss-obligation-heading" className={box}>
        <h2 id="loss-obligation-heading" className="font-medium text-ws-strong">
          Status pinjaman dan barang
        </h2>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt>Penyelesaian pinjaman</dt>
            <dd className="mt-1 text-ws-strong">
              {line.status === "OUTSTANDING"
                ? "Belum diselesaikan"
                : line.status === "RETURNED"
                  ? "Dikembalikan"
                  : resolution}
            </dd>
          </div>
          <div>
            <dt>Penanganan kehilangan</dt>
            <dd className="mt-1 text-ws-strong">
              {recovery
                ? "Barang sudah diterima kembali"
                : report.status === "PENDING"
                  ? "Menunggu keputusan laporan"
                  : report.status === "REJECTED"
                    ? "Laporan kehilangan ditolak"
                    : report.status === "CANCELLED"
                      ? "Laporan kehilangan dibatalkan"
                      : unit.lossState === "LOST"
                        ? "Barang belum diterima kembali"
                        : unit.lossState === "MISSING"
                          ? "Barang hilang"
                          : "Tidak ada kehilangan aktif"}
            </dd>
          </div>
          <div>
            <dt>Kondisi tercatat</dt>
            <dd className="mt-1 text-ws-strong">
              {conditionLabels[unit.condition]}
            </dd>
          </div>
          <div>
            <dt>Barang tercatat pada</dt>
            <dd className="mt-1 text-ws-strong">
              {custodyLabels[unit.custody]}
            </dd>
          </div>
          <div>
            <dt>Status siap tercatat</dt>
            <dd className="mt-1 text-ws-strong">
              {readinessLabels[unit.readiness]}
            </dd>
          </div>
          {line.resolvedAt ? (
            <div>
              <dt>Waktu penyelesaian</dt>
              <dd className="mt-1 text-ws-strong">
                {time.format(line.resolvedAt)} WIB
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="flex flex-wrap gap-3">
          {openLoss &&
          !pending &&
          hasPermission(user.roles, "loss:settle:propose") ? (
            <>
              <ProposeSettlementDialog
                reportId={report.id}
                method="COMPENSATION"
              />
              <ProposeSettlementDialog
                reportId={report.id}
                method="REPLACEMENT"
              />
            </>
          ) : null}
          {openLoss &&
          !pending &&
          hasPermission(user.roles, "write-off:propose") ? (
            <ProposeSettlementDialog reportId={report.id} method="WRITE_OFF" />
          ) : null}
          {canRecover && hasPermission(user.roles, "loss:recover") ? (
            <RecoverLossDialog
              reportId={report.id}
              unitId={unit.id}
              lineId={report.borrowingLineId}
              expectedUpdatedAt={unit.updatedAt.toISOString()}
              initialCondition={unit.condition}
              resolutionMethod={
                line.status === "OUTSTANDING"
                  ? "PHYSICAL_RECOVERY"
                  : (line.resolutionMethod ?? "PHYSICAL_RECOVERY")
              }
              locations={locations}
            />
          ) : null}
        </div>
        {pending ? (
          <p className="text-sm leading-6">
            Ada pengajuan penyelesaian yang menunggu keputusan. Pengajuan baru
            tersedia setelah keputusan tercatat.
          </p>
        ) : null}
      </section>
      <section aria-labelledby="loss-settlements-heading" className={box}>
        <h2
          id="loss-settlements-heading"
          className="font-medium text-ws-strong"
        >
          Riwayat penyelesaian
        </h2>
        {!report.settlements.length ? (
          <p className="text-sm">Belum ada pengajuan penyelesaian.</p>
        ) : (
          <ol className="divide-y divide-ws-divider">
            {report.settlements.map((s) => (
              <li key={s.id} className="space-y-3 py-4 first:pt-0">
                <h3 className="text-sm font-semibold text-ws-strong">
                  {methodLabels[s.method]} · {lossStatusLabels[s.status]}
                </h3>
                <p className="text-xs">
                  Diajukan {time.format(s.proposedAt)} WIB · {s.proposedBy.name}
                </p>
                {s.method === "COMPENSATION" ? (
                  <p className="text-sm tabular-nums">
                    {s.currencyCode} {s.amount}
                  </p>
                ) : null}
                {s.method === "REPLACEMENT" ? (
                  <div className="space-y-2 text-sm">
                    <p className="break-words">
                      {s.replacementItem?.name} ·{" "}
                      {s.replacementName || "Nama unit belum diisi"}
                    </p>
                    <p className="break-words">
                      Nomor seri: {s.replacementSerialNumber || "Belum diisi"}
                    </p>
                    {s.replacementCondition ? (
                      <p>
                        Kondisi diterima:{" "}
                        {conditionLabels[s.replacementCondition]}
                      </p>
                    ) : null}
                    {s.receivedAt ? (
                      <p>Diterima fisik {time.format(s.receivedAt)} WIB</p>
                    ) : null}
                    {s.replacementUnit ? (
                      <p>
                        Unit baru: HK-
                        {String(s.replacementUnit.unitNumber).padStart(6, "0")}{" "}
                        · {readinessLabels[s.replacementUnit.readiness]}
                      </p>
                    ) : null}
                    {s.replacementItemId ? (
                      <Link
                        href={
                          "/inventory?" +
                          new URLSearchParams({ item: s.replacementItemId })
                        }
                        className="ws-button-secondary"
                      >
                        Lihat jenis barang pengganti
                      </Link>
                    ) : null}
                  </div>
                ) : null}
                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                  {s.notes}
                </p>
                {s.decidedAt ? (
                  <p className="text-xs">
                    Diputuskan {time.format(s.decidedAt)} WIB ·{" "}
                    {s.decidedBy?.name ?? "Petugas tidak tersedia"}
                  </p>
                ) : null}
                {s.decisionNotes ? (
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {s.decisionNotes}
                  </p>
                ) : null}
                {s.photos.length ? (
                  <ul className="flex flex-wrap gap-3">
                    {s.photos.map((photo, index) => (
                      <UnitHistoryPhoto
                        key={photo.id}
                        url={photo.url}
                        label={
                          "Bukti penerimaan barang pengganti " + (index + 1)
                        }
                      />
                    ))}
                  </ul>
                ) : null}
                {approved &&
                s.status === "PENDING" &&
                hasPermission(
                  user.roles,
                  s.method === "WRITE_OFF"
                    ? "write-off:approve"
                    : "loss:settle:decide",
                ) ? (
                  <DecideSettlementDialog
                    reportId={report.id}
                    settlementId={s.id}
                    method={s.method}
                    canApprove={openLoss}
                  />
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
      <section aria-labelledby="loss-recovery-heading" className={box}>
        <h2 id="loss-recovery-heading" className="font-medium text-ws-strong">
          Penerimaan unit asli
        </h2>
        {recovery ? (
          <>
            <p className="text-xs">
              Dicatat {time.format(recovery.recordedAt)} WIB ·{" "}
              {recovery.recordedBy.name}
            </p>
            {typeof recovery.after.occurredAt === "string" ? (
              <p className="text-sm">
                Diterima {time.format(new Date(recovery.after.occurredAt))} WIB
              </p>
            ) : null}
            {typeof recovery.after.locationName === "string" ? (
              <p className="text-sm">Lokasi: {recovery.after.locationName}</p>
            ) : null}
            {typeof recovery.after.condition === "string" &&
            recovery.after.condition in conditionLabels ? (
              <p className="text-sm">
                Kondisi diterima:{" "}
                {
                  conditionLabels[
                    recovery.after.condition as keyof typeof conditionLabels
                  ]
                }
              </p>
            ) : null}
            <p className="whitespace-pre-wrap break-words text-sm leading-6">
              {recovery.notes}
            </p>
            <ul className="flex flex-wrap gap-3">
              {recovery.photos.map((photo, index) => (
                <UnitHistoryPhoto
                  key={photo.id}
                  url={photo.url}
                  label={"Foto penerimaan unit asli " + (index + 1)}
                />
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm">
            Belum ada penerimaan unit asli melalui laporan ini.
          </p>
        )}
      </section>
    </main>
  );
}
