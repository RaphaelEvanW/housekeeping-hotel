"use client";

import { useState } from "react";
import { FieldError } from "@/components/field-error";
import { conditionLabels } from "@/lib/unit-state-labels";
import {
  methodLabels,
  normalizeMoney,
  prepareLossAttempt,
  wibInput,
  wibToIso,
  type Condition,
  type Method,
  type resolutionLabels,
} from "@/lib/loss-workflow";
import { ItemFilter } from "../inventory/deactivation-requests/item-filter";
import { UnitPhotoField } from "../inventory/unit-photo-field";
import {
  LossFieldIssue,
  LossInput,
  LossNotes,
  LossOperationDialog,
  lossInputClass,
  type FormView,
} from "./operation-dialog";

const text = (data: FormData, name: string) =>
  String(data.get(name) ?? "").trim();
function receiptTime(data: FormData, id: string) {
  let value: string;
  try {
    value = wibToIso(text(data, "receivedAt"));
  } catch {
    throw new LossFieldIssue(
      id + "-receivedAt",
      "Periksa tanggal dan waktu penerimaan.",
    );
  }
  if (new Date(value).getTime() > Date.now())
    throw new LossFieldIssue(
      id + "-receivedAt",
      "Waktu penerimaan tidak boleh di masa depan.",
    );
  return value;
}
const photos = (data: FormData) =>
  data
    .getAll("photo-0")
    .filter((value): value is File => value instanceof File);
function condition(data: FormData): Condition {
  const value = text(data, "condition");
  if (
    value !== "GOOD" &&
    value !== "MINOR_DAMAGE" &&
    value !== "DAMAGED" &&
    value !== "MISSING_PART"
  )
    throw new Error("Pilih kondisi unit yang valid.");
  return value;
}
function ConditionField({
  id,
  errors,
  initial = "GOOD",
  fixed = false,
}: FormView & { initial?: Condition; fixed?: boolean }) {
  return (
    <div>
      <label
        htmlFor={id + "-condition"}
        className="block text-sm font-medium text-ws-strong"
      >
        Kondisi unit <span aria-hidden="true">*</span>
      </label>
      <select
        id={id + "-condition"}
        name="condition"
        required
        defaultValue={initial}
        aria-invalid={Boolean(errors[id + "-condition"])}
        aria-describedby={id + "-condition-error"}
        className={lossInputClass}
      >
        {Object.entries(conditionLabels)
          .filter(([value]) => !fixed || value === initial)
          .map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
      </select>
      {fixed ? (
        <p className="mt-2 text-xs leading-5">
          Klasifikasi kerusakan yang sudah tercatat tetap dipertahankan. Hasil
          perbaikan dicatat melalui alur perawatan.
        </p>
      ) : null}
      <FieldError
        id={id + "-condition-error"}
        message={errors[id + "-condition"]}
      />
    </div>
  );
}
function ReceiptFields({ id, errors }: FormView) {
  return (
    <LossInput
      id={id + "-receivedAt"}
      name="receivedAt"
      label="Waktu penerimaan (WIB)"
      type="datetime-local"
      step="1"
      required
      defaultValue={wibInput(new Date())}
      error={errors[id + "-receivedAt"]}
    />
  );
}
function ReplacementFields(view: FormView) {
  const [item, setItem] = useState<{ id: string; name: string } | null>(null);
  const { id, errors } = view;
  return (
    <>
      <div
        id={id + "-replacementItemId"}
        tabIndex={-1}
        role="group"
        aria-label="Jenis barang pengganti"
        aria-describedby={id + "-replacementItemId-error"}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-ws-primary"
      >
        <ItemFilter activeOnly initialItem={null} onSelect={setItem} />
        <input type="hidden" name="replacementItemId" value={item?.id ?? ""} />
        <FieldError
          id={id + "-replacementItemId-error"}
          message={item ? undefined : errors[id + "-replacementItemId"]}
        />
      </div>
      <LossInput
        id={id + "-name"}
        name="name"
        label="Nama unit (opsional)"
        maxLength={100}
        error={errors[id + "-name"]}
      />
      <LossInput
        id={id + "-serialNumber"}
        name="serialNumber"
        label="Nomor seri (opsional)"
        maxLength={200}
        error={errors[id + "-serialNumber"]}
      />
      <ConditionField {...view} />
      <ReceiptFields {...view} />
      <LossInput
        id={id + "-receiptConfirmed"}
        name="receiptConfirmed"
        type="checkbox"
        value="yes"
        required
        label="Barang pengganti sudah diterima secara fisik"
        className="mt-2 size-5 accent-ws-primary"
        error={errors[id + "-receiptConfirmed"]}
      />
      <UnitPhotoField
        index={0}
        purpose="receipt"
        error={errors["receipt-unit-photo-0"]}
      />
    </>
  );
}
export function ProposeSettlementDialog({
  reportId,
  method,
}: {
  reportId: string;
  method: Method;
}) {
  return (
    <LossOperationDialog
      trigger={"Ajukan " + methodLabels[method].toLocaleLowerCase("id-ID")}
      title={"Pengajuan " + methodLabels[method].toLocaleLowerCase("id-ID")}
      description={
        method === "WRITE_OFF"
          ? "Ajukan dasar penghapusan kewajiban untuk keputusan Management."
          : "Catat penyelesaian yang diterima untuk ditinjau Supervisor. Kewajiban baru selesai setelah disetujui."
      }
      build={async (data, id) => {
        const requestId = crypto.randomUUID(),
          notes = text(data, "notes");
        if (method === "COMPENSATION") {
          const amount = normalizeMoney(text(data, "amount"));
          if (!amount)
            throw new LossFieldIssue(
              id + "-amount",
              "Masukkan nominal positif, maksimal 15 digit bulat dan 4 digit desimal.",
            );
          return prepareLossAttempt({
            kind: "proposal",
            reportId,
            method,
            payload: {
              requestId,
              amount,
              currencyCode: text(data, "currencyCode").toUpperCase(),
              notes,
            },
          });
        }
        if (method === "REPLACEMENT") {
          const replacementItemId = text(data, "replacementItemId");
          if (!replacementItemId)
            throw new LossFieldIssue(
              id + "-replacementItemId",
              "Pilih jenis barang pengganti.",
            );
          return prepareLossAttempt(
            {
              kind: "proposal",
              reportId,
              method,
              payload: {
                requestId,
                replacementItemId,
                name: text(data, "name").replace(/\s+/gu, " ") || null,
                serialNumber: text(data, "serialNumber") || null,
                condition: condition(data),
                receivedAt: receiptTime(data, id),
                receiptConfirmed: true,
                notes,
              },
            },
            photos(data),
          );
        }
        return prepareLossAttempt({
          kind: "proposal",
          reportId,
          method,
          payload: { requestId, notes },
        });
      }}
    >
      {(view) => (
        <>
          {method === "COMPENSATION" ? (
            <>
              <LossInput
                id={view.id + "-amount"}
                name="amount"
                label="Nominal kompensasi"
                required
                inputMode="decimal"
                pattern="(?=.*[1-9])(?:0|[1-9][0-9]{0,14})(?:[.][0-9]{1,4})?"
                placeholder="Contoh: 150000.50"
                error={view.errors[view.id + "-amount"]}
              />
              <p className="text-xs leading-5">
                Gunakan titik untuk desimal, tanpa pemisah ribuan.
              </p>
              <LossInput
                id={view.id + "-currencyCode"}
                name="currencyCode"
                label="Kode mata uang"
                required
                minLength={3}
                maxLength={3}
                pattern="[A-Za-z]{3}"
                placeholder="Contoh: IDR"
                error={view.errors[view.id + "-currencyCode"]}
              />
            </>
          ) : method === "REPLACEMENT" ? (
            <ReplacementFields {...view} />
          ) : null}
          <LossNotes
            id={view.id + "-notes"}
            error={view.errors[view.id + "-notes"]}
            label={
              method === "WRITE_OFF" ? "Dasar pengajuan" : "Catatan penerimaan"
            }
          />
        </>
      )}
    </LossOperationDialog>
  );
}
export function DecideSettlementDialog({
  reportId,
  settlementId,
  method,
  canApprove,
}: {
  reportId: string;
  settlementId: string;
  method: Method;
  canApprove: boolean;
}) {
  return (
    <LossOperationDialog
      trigger="Tinjau penyelesaian"
      title={"Tinjau " + methodLabels[method].toLocaleLowerCase("id-ID")}
      description={
        canApprove
          ? "Persetujuan menyelesaikan kewajiban unit ini. Unit asli tetap dicatat hilang sampai diterima secara fisik."
          : "Kewajiban atau keadaan unit sudah berubah. Pengajuan yang masih menunggu keputusan dapat ditolak."
      }
      build={async (data) => {
        const decision = text(data, "decision");
        if (decision !== "APPROVE" && decision !== "REJECT")
          throw new Error("Pilih keputusan.");
        return prepareLossAttempt({
          kind: "decision",
          reportId,
          settlementId,
          method,
          payload: {
            requestId: crypto.randomUUID(),
            decision,
            notes: text(data, "notes"),
          },
        });
      }}
    >
      {({ id, errors }) => (
        <>
          <div>
            <label
              htmlFor={id + "-decision"}
              className="block text-sm font-medium text-ws-strong"
            >
              Keputusan <span aria-hidden="true">*</span>
            </label>
            <select
              id={id + "-decision"}
              name="decision"
              required
              defaultValue=""
              aria-invalid={Boolean(errors[id + "-decision"])}
              aria-describedby={id + "-decision-error"}
              className={lossInputClass}
            >
              <option value="">Pilih keputusan</option>
              {canApprove ? (
                <option value="APPROVE">Setujui pengajuan</option>
              ) : null}
              <option value="REJECT">Tolak pengajuan</option>
            </select>
            <FieldError
              id={id + "-decision-error"}
              message={errors[id + "-decision"]}
            />
          </div>
          <LossNotes
            id={id + "-notes"}
            error={errors[id + "-notes"]}
            required={method === "WRITE_OFF"}
            label="Alasan keputusan"
          />
        </>
      )}
    </LossOperationDialog>
  );
}
export function RecoverLossDialog({
  reportId,
  unitId,
  lineId,
  expectedUpdatedAt,
  initialCondition,
  resolutionMethod,
  locations,
}: {
  reportId: string;
  unitId: string;
  lineId: string;
  expectedUpdatedAt: string;
  initialCondition: Condition;
  resolutionMethod: keyof typeof resolutionLabels;
  locations: { id: string; name: string }[];
}) {
  return (
    <LossOperationDialog
      trigger="Terima barang ditemukan"
      title="Penerimaan barang ditemukan"
      description={
        resolutionMethod === "PHYSICAL_RECOVERY"
          ? "Penerimaan fisik ini sekaligus menyelesaikan kewajiban unit yang masih terbuka."
          : "Catat penerimaan unit asli. Penyelesaian kewajiban yang sudah disetujui tetap dipertahankan."
      }
      build={async (data, id) =>
        prepareLossAttempt(
          {
            kind: "recovery",
            reportId,
            unitId,
            lineId,
            resolutionMethod,
            payload: {
              requestId: crypto.randomUUID(),
              expectedUpdatedAt,
              occurredAt: receiptTime(data, id),
              locationId: text(data, "locationId"),
              condition: condition(data),
              notes: text(data, "notes"),
            },
          },
          photos(data),
        )
      }
    >
      {(view) => (
        <>
          <ReceiptFields {...view} />
          <div>
            <label
              htmlFor={view.id + "-locationId"}
              className="block text-sm font-medium text-ws-strong"
            >
              Lokasi penerimaan <span aria-hidden="true">*</span>
            </label>
            <select
              id={view.id + "-locationId"}
              name="locationId"
              required
              defaultValue=""
              aria-invalid={Boolean(view.errors[view.id + "-locationId"])}
              aria-describedby={view.id + "-locationId-error"}
              className={lossInputClass}
            >
              <option value="">Pilih lokasi Housekeeping</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
            <FieldError
              id={view.id + "-locationId-error"}
              message={view.errors[view.id + "-locationId"]}
            />
            {!locations.length ? (
              <p role="status" className="mt-2 text-sm">
                Lokasi aktif belum tersedia. Hubungi penanggung jawab lokasi.
              </p>
            ) : null}
          </div>
          <ConditionField
            {...view}
            initial={initialCondition}
            fixed={initialCondition !== "GOOD"}
          />
          <LossNotes
            id={view.id + "-notes"}
            error={view.errors[view.id + "-notes"]}
          />
          <UnitPhotoField
            index={0}
            purpose="receipt"
            error={view.errors["receipt-unit-photo-0"]}
          />
        </>
      )}
    </LossOperationDialog>
  );
}
