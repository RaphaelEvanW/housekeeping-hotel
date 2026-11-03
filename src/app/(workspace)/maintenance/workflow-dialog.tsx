"use client";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { FieldError } from "@/components/field-error";
import {
  WorkspaceOperationDialog, WorkspaceInput, WorkspaceFieldIssue, workspaceInputClass, type FormView,
} from "@/components/workspace-operation-dialog";
import {
  prepareMaintenanceAttempt, maintenanceFailure, maintenanceLocalInput, maintenanceIsoTime,
  type MaintenanceCommand, type MaintenanceCondition,
} from "@/lib/maintenance-workflow";
import { conditionLabels } from "@/lib/unit-state-labels";
import { unitDisplayName } from "@/lib/unit-display-name";
import { UnitPhotoField } from "../inventory/unit-photo-field";

export type MaintenanceUnit = {
  id: string; unitCode: string; name: string | null; serialNumber: string | null;
  itemName: string; condition: MaintenanceCondition; updatedAt: string;
};
export type CompletedWork = {
  condition: MaintenanceCondition; performedBy: string; workCompletedAt: string; workPerformed: string;
};
const labels = { HANDOVER: "Serahkan unit untuk perawatan", COMPLETE: "Selesai maintenance",
  RECEIVE: "Catat penerimaan", VERIFY: "Verifikasi" };
const conditionSchema = z.enum(["GOOD", "MINOR_DAMAGE", "DAMAGED", "MISSING_PART"]);
const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
function time(data: FormData, name: string, id: string) {
  let value: string;
  try { value = maintenanceIsoTime(text(data, name)); }
  catch { throw new WorkspaceFieldIssue(id + "-" + name, "Periksa tanggal dan waktu."); }
  if (Date.parse(value) > Date.now()) throw new WorkspaceFieldIssue(id + "-" + name, "Waktu tidak boleh di masa depan.");
  return value;
}
function Notes({ name, label, id, errors }: FormView & { name: string; label: string }) {
  const field = id + "-" + name;
  return <div><label htmlFor={field} className="block text-sm font-medium text-ws-strong">{label} <span aria-hidden="true">*</span></label>
    <textarea id={field} name={name} required maxLength={2000} rows={4} aria-invalid={Boolean(errors[field])}
      aria-describedby={field + "-error"} className={workspaceInputClass + " resize-y"} />
    <FieldError id={field + "-error"} message={errors[field]} />
  </div>;
}
export function MaintenanceActionDialog({ kind, unit, handoverId, completedWork, locations = [] }: {
  kind: MaintenanceCommand["kind"]; unit: MaintenanceUnit; handoverId?: string;
  completedWork?: CompletedWork; locations?: { id: string; name: string }[];
}) {
  const router = useRouter(), newHandoverId = useRef("");
  return <WorkspaceOperationDialog trigger={labels[kind]}
    triggerClassName={kind === "HANDOVER" ? "ws-button-gold" : undefined} title={labels[kind]}
    description={unitDisplayName(unit) + " · " + unit.unitCode + " · " + unit.itemName}
    parseFailure={maintenanceFailure}
    onSaved={() => {
      if (kind === "HANDOVER") router.push("/maintenance/" + newHandoverId.current);
      else router.refresh();
    }}
    build={async (data, id) => {
      const requestId = crypto.randomUUID(), expectedUpdatedAt = unit.updatedAt;
      const photos = data.getAll("photo-0").filter((value): value is File => value instanceof File);
      let command: MaintenanceCommand;
      if (kind === "VERIFY") {
        const result = text(data, "result");
        if (result !== "FIT_FOR_USE" && result !== "UNFIT_FOR_USE") throw new WorkspaceFieldIssue(id + "-result", "Pilih hasil verifikasi.");
        command = { kind, unitId: unit.id, condition: unit.condition,
          payload: { requestId, units: [{ unitId: unit.id, expectedUpdatedAt, result, notes: text(data, "notes"), maintenanceHandoverId: handoverId }] } };
      } else {
        const condition = conditionSchema.parse(text(data, "condition"));
        if (kind === "HANDOVER") {
          if (condition === "GOOD") throw new WorkspaceFieldIssue(id + "-condition", "Pilih kondisi yang perlu ditangani.");
          newHandoverId.current = requestId;
          command = { kind, payload: { requestId, expectedUpdatedAt, unitId: unit.id, condition,
            occurredAt: time(data, "occurredAt", id), handedOverTo: text(data, "handedOverTo"), notes: text(data, "notes") } };
        } else if (kind === "COMPLETE") {
          if (!handoverId) throw new Error("Catatan perawatan belum tersedia. Muat ulang halaman.");
          command = { kind, unitId: unit.id, payload: { requestId, expectedUpdatedAt, handoverId, condition,
            performedBy: text(data, "performedBy"), workPerformed: text(data, "workPerformed"),
            workCompletedAt: time(data, "workCompletedAt", id) } };
        } else {
          if (!handoverId || !completedWork) throw new Error("Hasil perawatan belum tersedia. Muat ulang halaman.");
          command = { kind, unitId: unit.id, payload: { requestId, expectedUpdatedAt, handoverId, condition,
            occurredAt: time(data, "occurredAt", id), receivedFrom: text(data, "receivedFrom"),
            locationId: text(data, "locationId"), performedBy: completedWork.performedBy,
            workCompletedAt: completedWork.workCompletedAt, workPerformed: completedWork.workPerformed } };
        }
      }
      const attempt = await prepareMaintenanceAttempt(command, photos);
      return { url: attempt.url, body: attempt.upload.body, contentType: attempt.upload.contentType,
        acceptCreated: true, confirm: attempt.confirm };
    }}>
    {view => {
      const { id, errors } = view;
      const field = (name: string) => id + "-" + name;
      const input = (name: string, label: string, datetime = false) => <WorkspaceInput
        id={field(name)} name={name} label={label} required
        type={datetime ? "datetime-local" : "text"} step={datetime ? "1" : undefined}
        defaultValue={datetime ? maintenanceLocalInput() : undefined}
        maxLength={datetime ? undefined : 100} error={errors[field(name)]} />;
      const purpose = kind === "VERIFY" ? "verification" : kind === "HANDOVER" ? "handover" : "receipt";
      return <>
        {kind === "VERIFY" ? <>
          <div><label htmlFor={field("result")} className="block text-sm font-medium text-ws-strong">Hasil verifikasi <span aria-hidden="true">*</span></label>
            <select id={field("result")} name="result" required defaultValue="" className={workspaceInputClass}
              aria-invalid={Boolean(errors[field("result")])} aria-describedby={field("result") + "-error"}>
              <option value="">Pilih hasil</option><option value="FIT_FOR_USE">Layak digunakan</option>
              <option value="UNFIT_FOR_USE">Belum layak digunakan</option>
            </select><FieldError id={field("result") + "-error"} message={errors[field("result")]} />
          </div>
          <Notes {...view} name="notes" label="Catatan pemeriksaan" />
        </> : <div>
          <label htmlFor={field("condition")} className="block text-sm font-medium text-ws-strong">Kondisi unit <span aria-hidden="true">*</span></label>
          <select id={field("condition")} name="condition" required
            defaultValue={kind === "HANDOVER" && unit.condition === "GOOD" ? "" : completedWork?.condition ?? unit.condition}
            className={workspaceInputClass} aria-invalid={Boolean(errors[field("condition")])}
            aria-describedby={field("condition") + "-error"}>
            {kind === "HANDOVER" && unit.condition === "GOOD" ? <option value="">Pilih kondisi yang perlu ditangani</option> : null}
            {Object.entries(conditionLabels).filter(([value]) => kind !== "HANDOVER" ||
              (unit.condition === "GOOD" ? value !== "GOOD" : value === unit.condition))
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select><FieldError id={field("condition") + "-error"} message={errors[field("condition")]} />
        </div>}
        {kind === "HANDOVER" ? <>
          {input("handedOverTo", "Penerima di Engineering")}
          {input("occurredAt", "Waktu mulai (WIB)", true)}
          <Notes {...view} name="notes" label="Catatan masalah" />
        </> : kind === "COMPLETE" ? <>
          {input("performedBy", "Pelaksana perawatan")}
          {input("workCompletedAt", "Waktu selesai pekerjaan (WIB)", true)}
          <Notes {...view} name="workPerformed" label="Pekerjaan dan hasilnya" />
          <p className="text-xs leading-5">Unit tetap tidak dapat dipinjam. Penerimaan kembali dan verifikasi dicatat dari perawatan ini.</p>
        </> : kind === "RECEIVE" ? <>
          {completedWork ? <div className="space-y-2 rounded-md bg-ws-inset p-3 text-sm">
            <p className="font-medium text-ws-strong">Hasil perawatan tercatat</p>
            <p className="whitespace-pre-wrap break-words">{completedWork.workPerformed}</p>
            <p>Pelaksana: {completedWork.performedBy}</p>
          </div> : null}
          {input("receivedFrom", "Diserahkan oleh")}
          {input("occurredAt", "Waktu penerimaan (WIB)", true)}
          <div><label htmlFor={field("locationId")} className="block text-sm font-medium text-ws-strong">Lokasi penerimaan <span aria-hidden="true">*</span></label>
            <select id={field("locationId")} name="locationId" required defaultValue="" className={workspaceInputClass}
              aria-invalid={Boolean(errors[field("locationId")])} aria-describedby={field("locationId") + "-error"}>
              <option value="">Pilih lokasi Housekeeping</option>
              {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select><FieldError id={field("locationId") + "-error"} message={errors[field("locationId")]} />
          </div>
        </> : null}
        {kind !== "COMPLETE" ? <UnitPhotoField index={0} purpose={purpose} error={errors[purpose + "-unit-photo-0"]} /> : null}
      </>;
    }}
  </WorkspaceOperationDialog>;
}
