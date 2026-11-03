"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { wibToIso } from "@/lib/loss-workflow";
import { prepareUnitPhotoUpload } from "@/lib/stock-upload";
import { conditionLabels } from "@/lib/unit-state-labels";

const actions = {
  missing: ["Laporkan belum ditemukan", "/api/item-unit-missing-reports", "report"],
  confirm: ["Konfirmasi hilang", "/api/item-unit-loss-confirmations", "confirmation"],
  recoverMissing: ["Terima kembali unit", "/api/item-unit-missing-recoveries", "recovery"],
  recoverLost: ["Terima kembali unit", "/api/item-unit-recoveries", "recovery"],
  retire: ["Pensiunkan unit", "/api/item-unit-retirements", "retirement"],
  reactivateUnit: ["Verifikasi untuk reaktivasi", "/api/item-unit-reactivations", "verification"],
  reactivateItem: ["Aktifkan kembali jenis", "", "reactivation"],
} as const;

type Condition = keyof typeof conditionLabels;
type Location = { id: string; name: string };
type Command = { expectedUpdatedAt: string } & (
  | { kind: "missing" | "retire" | "reactivateUnit"; unitId: string }
  | { kind: "confirm"; missingReportId: string }
  | {
      kind: "recoverMissing";
      missingReportId: string;
      condition: Condition;
      locations: Location[];
    }
  | {
      kind: "recoverLost";
      lossConfirmationId: string;
      condition: Condition;
      locations: Location[];
    }
  | { kind: "reactivateItem"; itemId: string }
);

type Attempt = { body: string | Blob; contentType: string; message: string };
type Phase = "edit" | "sending" | "retry" | "refresh" | "saved";

const fieldClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-ws-control bg-ws-inset px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function prepare(command: Command, data: FormData): Promise<Attempt> {
  const notes = String(data.get("notes") ?? "").trim();
  if (!notes) throw new Error("Isi catatan sebelum menyimpan.");

  const base = {
    requestId: crypto.randomUUID(),
    expectedUpdatedAt: command.expectedUpdatedAt,
  };
  let payload: object;
  let message = "Perubahan tersimpan.";

  switch (command.kind) {
    case "missing":
    case "retire":
      payload = { ...base, unitId: command.unitId, notes };
      break;

    case "confirm":
      payload = { ...base, missingReportId: command.missingReportId, notes };
      break;

    case "recoverMissing":
    case "recoverLost": {
      const locationId = String(data.get("locationId") ?? "");
      if (!command.locations.some(location => location.id === locationId)) {
        throw new Error("Pilih lokasi penerimaan.");
      }

      const date = String(data.get("occurredAt") ?? "");
      if (!date) throw new Error("Isi waktu penerimaan dalam WIB.");

      const source = command.kind === "recoverMissing"
        ? { missingReportId: command.missingReportId }
        : { lossConfirmationId: command.lossConfirmationId };

      payload = {
        ...base,
        ...source,
        locationId,
        occurredAt: wibToIso(date),
        condition: command.condition === "GOOD"
          ? data.get("condition")
          : command.condition,
        notes,
      };
      break;
    }

    case "reactivateItem":
      payload = { ...base, reason: notes };
      break;

    case "reactivateUnit": {
      const result = data.get("result");
      if (result !== "FIT_FOR_USE" && result !== "UNFIT_FOR_USE") {
        throw new Error("Pilih hasil verifikasi.");
      }

      const photos = data.getAll("photos").filter(
        (value): value is File => value instanceof File && value.size > 0,
      );

      const upload = await prepareUnitPhotoUpload({
        requestId: base.requestId,
        units: [{
          unitId: command.unitId,
          expectedUpdatedAt: command.expectedUpdatedAt,
          result,
          notes,
        }],
      }, [photos]);

      message = result === "FIT_FOR_USE"
        ? "Verifikasi tersimpan. Unit aktif kembali."
        : "Verifikasi tersimpan. Unit tetap dipensiunkan.";
      return { ...upload, message };
    }
  }

  return { body: JSON.stringify(payload), contentType: "application/json", message };
}

export function InventoryAction({ command }: { command: Command }) {
  const router = useRouter();
  const attempt = useRef<Attempt | null>(null);
  const sending = useRef(false);
  const [phase, setPhase] = useState<Phase>("edit");
  const [message, setMessage] = useState("");
  const [title, endpoint, responseKey] = actions[command.kind];
  const url = command.kind === "reactivateItem"
    ? `/api/items/${encodeURIComponent(command.itemId)}/reactivations`
    : endpoint;

  const recovery = command.kind === "recoverMissing" || command.kind === "recoverLost"
    ? command
    : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || (phase !== "edit" && phase !== "retry")) return;

    const data = new FormData(event.currentTarget);
    sending.current = true;
    setPhase("sending");
    setMessage("");

    try {
      try {
        attempt.current ??= await prepare(command, data);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Periksa isian form.");
        setPhase("edit");
        return;
      }

      const current = attempt.current;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": current.contentType },
        body: current.body,
      });
      const body: unknown = await response.json().catch(() => null);

      if (
        (response.status === 200 || response.status === 201) &&
        isRecord(body) &&
        typeof body.replayed === "boolean" &&
        isRecord(body[responseKey])
      ) {
        setPhase("saved");
        setMessage(current.message);
        router.refresh();
        return;
      }

      if ([400, 401, 403, 404, 409, 413, 415, 422].includes(response.status) &&
          isRecord(body) && typeof body.message === "string") {
        setMessage(body.message);
        if ([401, 403, 404, 409].includes(response.status)) {
          setPhase("refresh");
        } else {
          attempt.current = null;
          setPhase("edit");
        }
        return;
      }

      setMessage("Hasil belum dapat dipastikan. Kirim ulang permintaan yang sama.");
      setPhase("retry");
    } catch {
      setMessage("Koneksi terputus. Kirim ulang permintaan yang sama.");
      setPhase("retry");
    } finally {
      sending.current = false;
    }
  }

  return (
    <details className="min-w-0 rounded-md border border-ws-divider bg-ws-surface">
      <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary">
        {title}
      </summary>
      <form method="post" onSubmit={submit} className="space-y-3 border-t border-ws-divider p-3">
        <fieldset disabled={phase !== "edit"} className="min-w-0 space-y-3">
          {recovery ? (
            <>
              <label className="block text-xs">
                Lokasi penerimaan
                <select name="locationId" defaultValue="" required className={fieldClass}>
                  <option value="" disabled>Pilih lokasi</option>
                  {recovery.locations.map(location => (
                    <option key={location.id} value={location.id}>{location.name}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                Waktu penerimaan (WIB)
                <input name="occurredAt" type="datetime-local" required className={fieldClass} />
              </label>
              {recovery.condition === "GOOD" ? (
                <label className="block text-xs">
                  Kondisi saat diterima
                  <select name="condition" className={fieldClass}>
                    {Object.entries(conditionLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="text-sm">Kondisi tercatat: {conditionLabels[recovery.condition]}</p>
              )}
            </>
          ) : null}

          {command.kind === "reactivateUnit" ? (
            <>
              <label className="block text-xs">
                Hasil verifikasi
                <select name="result" defaultValue="" required className={fieldClass}>
                  <option value="" disabled>Pilih hasil</option>
                  <option value="FIT_FOR_USE">Layak digunakan</option>
                  <option value="UNFIT_FOR_USE">Belum layak digunakan</option>
                </select>
              </label>
              <label className="block text-xs">
                Foto verifikasi baru
                <input name="photos" type="file" accept="image/jpeg,image/png,image/webp"
                  multiple required className={fieldClass} />
              </label>
            </>
          ) : null}

          <label className="block text-xs">
            {command.kind === "reactivateItem" ? "Alasan reaktivasi" : "Catatan"}
            <textarea name="notes" rows={3} required
              maxLength={command.kind === "reactivateItem" ? 1000 : 2000}
              className={fieldClass} />
          </label>
        </fieldset>

        {message ? (
          <p role={phase === "saved" ? "status" : "alert"}
            className={`break-words text-sm ${phase === "saved" ? "" : "text-ws-danger"}`}>
            {message}
          </p>
        ) : null}

        {phase === "refresh" ? (
          <button type="button" onClick={() => window.location.reload()} className="ws-button-secondary">
            Muat ulang halaman
          </button>
        ) : phase !== "saved" ? (
          <button type="submit" disabled={phase === "sending"} className="ws-button-secondary">
            {phase === "sending" ? "Menyimpan…" : phase === "retry" ? "Kirim ulang" : "Simpan"}
          </button>
        ) : null}
      </form>
    </details>
  );
}
