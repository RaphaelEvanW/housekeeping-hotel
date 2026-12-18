"use client";

import { useRef } from "react";
import { z } from "zod";
import { FieldError } from "@/components/field-error";
import {
  WorkspaceFieldIssue,
  WorkspaceInput,
  WorkspaceNotes,
  WorkspaceOperationDialog,
  workspaceInputClass,
  type WorkspaceFailure,
} from "@/components/workspace-operation-dialog";
import { ItemFilter } from "../inventory/deactivation-requests/item-filter";

type Location = { id: string; name: string };

const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
function parseFailure(body: unknown): WorkspaceFailure | null {
  const parsed = failureSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

function quantityOf(data: FormData, field: string, max?: number) {
  const value = Number(String(data.get("quantity") ?? "").trim());
  if (!Number.isInteger(value) || value < 1) {
    throw new WorkspaceFieldIssue(field, "Isi jumlah berupa bilangan bulat minimal 1.");
  }
  if (max !== undefined && value > max) {
    throw new WorkspaceFieldIssue(field, `Jumlah maksimal ${max}.`);
  }
  return value;
}

function LocationSelect({ id, locations, errors, label, optional }: {
  id: string; locations: Location[]; errors: Record<string, string>; label: string; optional?: boolean;
}) {
  return <div>
    <label htmlFor={id} className="block text-sm font-medium text-ws-strong">{label}{optional ? "" : <span aria-hidden="true"> *</span>}</label>
    <select id={id} name="locationId" required={!optional} defaultValue="" className={workspaceInputClass}
      aria-invalid={Boolean(errors[id])} aria-describedby={id + "-error"}>
      <option value="">{optional ? "Sama dengan lokasi awal" : "Pilih lokasi"}</option>
      {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
    </select>
    <FieldError id={id + "-error"} message={errors[id]} />
  </div>;
}

/** Move READY stock into care (sourceType AVAILABLE). */
export function StartStockMaintenanceDialog({ locations }: { locations: Location[] }) {
  const requestId = useRef("");
  const item = useRef<{ id: string; name: string } | null>(null);
  return <WorkspaceOperationDialog
    trigger="Mulai maintenance stok" triggerClassName="ws-button-gold" title="Mulai maintenance stok"
    description="Pindahkan barang siap dipinjam ke Dalam maintenance, misalnya untuk dicuci atau diperbaiki."
    parseFailure={parseFailure}
    build={async (data, id) => {
      if (!item.current) throw new WorkspaceFieldIssue(id + "-item", "Pilih jenis barang.");
      const locationId = String(data.get("locationId") ?? "");
      if (!locationId) throw new WorkspaceFieldIssue(id + "-locationId", "Pilih lokasi barang saat ini.");
      const quantity = quantityOf(data, id + "-quantity");
      requestId.current = crypto.randomUUID();
      const sent = requestId.current;
      return {
        url: "/api/stock-maintenance", contentType: "application/json", acceptCreated: true,
        body: JSON.stringify({ requestId: sent, itemId: item.current.id, locationId, quantity, notes: String(data.get("notes") ?? "").trim() }),
        confirm: body => z.object({ entry: z.object({ id: z.literal(sent) }) }).safeParse(body).success,
      };
    }}>
    {({ id, errors }) => <>
      <div>
        <p className="block text-sm font-medium text-ws-strong">Jenis barang <span aria-hidden="true">*</span></p>
        <div className="mt-2"><ItemFilter initialItem={null} activeOnly onSelect={picked => { item.current = picked; }} /></div>
        <FieldError id={id + "-item-error"} message={errors[id + "-item"]} />
      </div>
      <LocationSelect id={id + "-locationId"} locations={locations} errors={errors} label="Lokasi barang saat ini" />
      <WorkspaceInput id={id + "-quantity"} name="quantity" label="Jumlah" required type="number" inputMode="numeric"
        min={1} step={1} defaultValue="1" error={errors[id + "-quantity"]} />
      <WorkspaceNotes id={id + "-notes"} label="Alasan maintenance" error={errors[id + "-notes"]} />
    </>}
  </WorkspaceOperationDialog>;
}

type EntryAction = {
  entryId: string; itemName: string; remaining: number;
};

/** Handling finished: IN_CARE -> Pending verifikasi. */
export function CompleteStockMaintenanceDialog({ entryId, itemName, remaining }: EntryAction) {
  return <WorkspaceOperationDialog
    trigger="Selesai maintenance" title="Selesai maintenance"
    description={`${itemName} · ${remaining} masih dalam maintenance. Barang yang selesai ditangani pending verifikasi Supervisor.`}
    parseFailure={parseFailure}
    build={async (data, id) => {
      const quantity = quantityOf(data, id + "-quantity", remaining);
      const requestId = crypto.randomUUID();
      return {
        url: `/api/stock-maintenance/${entryId}/complete`, contentType: "application/json", acceptCreated: true,
        body: JSON.stringify({ requestId, quantity, notes: String(data.get("notes") ?? "").trim() }),
        confirm: body => z.object({ entryId: z.literal(entryId) }).safeParse(body).success,
      };
    }}>
    {({ id, errors }) => <>
      <WorkspaceInput id={id + "-quantity"} name="quantity" label="Jumlah selesai ditangani" required type="number"
        inputMode="numeric" min={1} max={remaining} step={1} defaultValue={String(remaining)} error={errors[id + "-quantity"]} />
      <WorkspaceNotes id={id + "-notes"} label="Pekerjaan dan hasilnya" error={errors[id + "-notes"]} />
    </>}
  </WorkspaceOperationDialog>;
}

/** Supervisor verification: layak -> Siap dipinjam, belum layak -> Dalam maintenance. */
export function VerifyStockMaintenanceDialog({ entryId, itemName, remaining, locations }: EntryAction & { locations: Location[] }) {
  return <WorkspaceOperationDialog
    trigger="Verifikasi" title="Verifikasi hasil maintenance"
    description={`${itemName} · ${remaining} pending verifikasi. Hasil layak mengembalikan jumlah ke Siap dipinjam.`}
    parseFailure={parseFailure}
    build={async (data, id) => {
      const quantity = quantityOf(data, id + "-quantity", remaining);
      const result = String(data.get("result") ?? "");
      if (result !== "FIT_FOR_USE" && result !== "UNFIT_FOR_USE") {
        throw new WorkspaceFieldIssue(id + "-result", "Pilih hasil verifikasi.");
      }
      const locationId = String(data.get("locationId") ?? "");
      const requestId = crypto.randomUUID();
      return {
        url: `/api/stock-maintenance/${entryId}/verify`, contentType: "application/json", acceptCreated: true,
        body: JSON.stringify({ requestId, quantity, result, notes: String(data.get("notes") ?? "").trim(), ...(locationId ? { locationId } : {}) }),
        confirm: body => z.object({ entryId: z.literal(entryId) }).safeParse(body).success,
      };
    }}>
    {({ id, errors }) => <>
      <div>
        <label htmlFor={id + "-result"} className="block text-sm font-medium text-ws-strong">Hasil verifikasi <span aria-hidden="true">*</span></label>
        <select id={id + "-result"} name="result" required defaultValue="" className={workspaceInputClass}
          aria-invalid={Boolean(errors[id + "-result"])} aria-describedby={id + "-result-error"}>
          <option value="">Pilih hasil</option>
          <option value="FIT_FOR_USE">Layak digunakan</option>
          <option value="UNFIT_FOR_USE">Belum layak pakai</option>
        </select>
        <FieldError id={id + "-result-error"} message={errors[id + "-result"]} />
      </div>
      <WorkspaceInput id={id + "-quantity"} name="quantity" label="Jumlah diverifikasi" required type="number"
        inputMode="numeric" min={1} max={remaining} step={1} defaultValue={String(remaining)} error={errors[id + "-quantity"]} />
      <LocationSelect id={id + "-locationId"} locations={locations} errors={errors} label="Lokasi simpan jika layak" optional />
      <WorkspaceNotes id={id + "-notes"} label="Catatan pemeriksaan" error={errors[id + "-notes"]} />
    </>}
  </WorkspaceOperationDialog>;
}
