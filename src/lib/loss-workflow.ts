import { z } from "zod";
import { prepareUnitPhotoUpload } from "@/lib/stock-upload";

export const methodLabels = {
  COMPENSATION: "Kompensasi", REPLACEMENT: "Barang pengganti", WRITE_OFF: "Penghapusan kewajiban",
} as const;
export const lossStatusLabels = {
  PENDING: "Menunggu keputusan", APPROVED: "Disetujui", REJECTED: "Ditolak", CANCELLED: "Dibatalkan",
} as const;
export const resolutionLabels = {
  PHYSICAL_RECOVERY: "Barang ditemukan dan diterima",
  ...methodLabels,
} as const;
export type Method = keyof typeof methodLabels;
export type Condition = "GOOD" | "MINOR_DAMAGE" | "DAMAGED" | "MISSING_PART";
type Decision = { requestId: string; decision: "APPROVE" | "REJECT"; notes: string };
type Recovery = { requestId: string; expectedUpdatedAt: string; occurredAt: string;
  locationId: string; condition: Condition; notes: string };
type Replacement = { requestId: string; replacementItemId: string; name: string | null;
  serialNumber: string | null; condition: Condition; receivedAt: string;
  receiptConfirmed: true; notes: string };
export type LossCommand =
  | { kind: "proposal"; method: "COMPENSATION"; reportId: string;
      payload: { requestId: string; amount: string; currencyCode: string; notes: string } }
  | { kind: "proposal"; method: "REPLACEMENT"; reportId: string; payload: Replacement }
  | { kind: "proposal"; method: "WRITE_OFF"; reportId: string; payload: { requestId: string; notes: string } }
  | { kind: "decision"; method: Method; reportId: string; settlementId: string; payload: Decision }
  | { kind: "recovery"; reportId: string; unitId: string; lineId: string;
      resolutionMethod: keyof typeof resolutionLabels; payload: Recovery };
export type LossAttempt = {
  command: LossCommand; url: string; body: string | Blob; contentType: string;
};
const segments: Record<Method, string> = {
  COMPENSATION: "compensations", REPLACEMENT: "replacements", WRITE_OFF: "write-offs",
};
export function normalizeMoney(value: string) {
  if (!/^(?=.*[1-9])(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/u.test(value)) return null;
  return value.includes(".") ? value.replace(/0+$/u, "").replace(/\.$/u, "") : value;
}
export function wibInput(value: Date) {
  return new Date(value.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19);
}
export function wibToIso(value: string) {
  return new Date(value + (value.length === 16 ? ":00" : "") + "+07:00").toISOString();
}
export async function prepareLossAttempt(command: LossCommand, photos: File[] = []): Promise<LossAttempt> {
  const root = "/api/borrowing-loss-reports/" + encodeURIComponent(command.reportId);
  const segment = command.kind === "recovery" ? "/recovery"
    : "/" + segments[command.method] + (command.kind === "decision"
      ? "/" + encodeURIComponent(command.settlementId) + "/decision" : "");
  const upload = command.kind === "recovery" ||
    (command.kind === "proposal" && command.method === "REPLACEMENT");
  if (upload) {
    const prepared = await prepareUnitPhotoUpload(command.payload, [photos]);
    return { command, url: root + segment, ...prepared };
  }
  return { command, url: root + segment, body: JSON.stringify(command.payload), contentType: "application/json" };
}
const status = z.enum(["PENDING", "APPROVED", "REJECTED"]);
const settlementSchema = z.object({
  id: z.uuid(), lossReportId: z.uuid(), method: z.enum(["COMPENSATION", "REPLACEMENT", "WRITE_OFF"]),
  status, notes: z.string(), amount: z.string().nullable().optional(),
  currencyCode: z.string().nullable().optional(), replacementItemId: z.uuid().nullable().optional(),
  replacementName: z.string().nullable().optional(), replacementSerialNumber: z.string().nullable().optional(),
  replacementUnitId: z.uuid().nullable().optional(), replacementUnit: z.object({ id: z.uuid() }).nullable().optional(),
  replacementCondition: z.string().nullable().optional(), receivedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  photos: z.array(z.object({ id: z.uuid() })).optional(),
  decidedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  decidedBy: z.object({ id: z.string().min(1) }).nullable().optional(),
  decisionNotes: z.string().nullable().optional(),
});
const settlementReceipt = z.object({ replayed: z.boolean(), settlement: settlementSchema });
const recoveryReceipt = z.object({ replayed: z.boolean(), recovery: z.object({
  id: z.uuid(), unitId: z.uuid(), notes: z.string(),
  photos: z.array(z.object({ id: z.uuid() })).min(1),
  after: z.object({
    lossReportId: z.uuid(), borrowingLineId: z.uuid(), custody: z.literal("HOUSEKEEPING"),
    lossState: z.literal("NONE"), borrowingStatus: z.literal("SETTLED"),
    resolutionMethod: z.string(), locationId: z.uuid(), condition: z.string(),
    occurredAt: z.iso.datetime({ offset: true }),
  }),
}) });
export function confirmedLossSave(body: unknown, command: LossCommand) {
  const payload = command.payload;
  if (command.kind === "recovery") {
    const parsed = recoveryReceipt.safeParse(body);
    if (!parsed.success) return false;
    const r = parsed.data.recovery, after = r.after;
    return r.id === payload.requestId && r.unitId === command.unitId &&
      r.notes === payload.notes && after.lossReportId === command.reportId &&
      after.borrowingLineId === command.lineId && after.resolutionMethod === command.resolutionMethod &&
      after.locationId === command.payload.locationId && after.condition === command.payload.condition &&
      new Date(after.occurredAt).toISOString() === command.payload.occurredAt;
  }
  const parsed = settlementReceipt.safeParse(body);
  if (!parsed.success) return false;
  const s = parsed.data.settlement;
  if (s.lossReportId !== command.reportId || s.method !== command.method) return false;
  if (command.kind === "decision") {
    return s.id === command.settlementId &&
      s.status === (command.payload.decision === "APPROVE" ? "APPROVED" : "REJECTED") &&
      Boolean(s.decidedAt && s.decidedBy) &&
      (command.method !== "REPLACEMENT" || command.payload.decision !== "APPROVE" ||
        Boolean(s.replacementUnitId && s.replacementUnit?.id === s.replacementUnitId)) &&
      s.decisionNotes === (command.payload.notes.trim() || null);
  }
  if (s.id !== payload.requestId || s.notes !== payload.notes) return false;
  if (command.method === "COMPENSATION") {
    return s.amount !== undefined && s.amount !== null &&
      normalizeMoney(command.payload.amount) !== null &&
      normalizeMoney(s.amount) === normalizeMoney(command.payload.amount) &&
      s.currencyCode === command.payload.currencyCode;
  }
  if (command.method === "REPLACEMENT") {
    const p = command.payload;
    return s.replacementItemId === p.replacementItemId && s.replacementName === p.name &&
      s.replacementSerialNumber === p.serialNumber && s.replacementCondition === p.condition &&
      Boolean(s.receivedAt) && new Date(s.receivedAt!).toISOString() === p.receivedAt &&
      Boolean(s.photos?.length);
  }
  return true;
}
const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
const failures: Record<string, number> = {
  INVALID_INPUT: 400, PAYLOAD_TOO_LARGE: 413, INVALID_PHOTO: 400, PHOTOS_REQUIRED: 400,
  INVALID_TIME: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, FORBIDDEN_ORIGIN: 403,
  UNSUPPORTED_MEDIA_TYPE: 415, LINE_NOT_FOUND: 404, REPORT_NOT_FOUND: 404,
  SETTLEMENT_NOT_FOUND: 404, LINE_NOT_OUTSTANDING: 409, UNIT_STATE_CONFLICT: 409,
  REPORT_NOT_APPROVED: 409, SETTLEMENT_NOT_PENDING: 409, PENDING_SETTLEMENT_EXISTS: 409,
  ITEM_UNAVAILABLE: 409, REQUEST_CONFLICT: 409, RETRY_REQUIRED: 409,
  STALE_UNIT: 409, LOCATION_UNAVAILABLE: 409, CONDITION_CONFLICT: 409,
};
export function lossFailure(body: unknown, httpStatus: number) {
  const parsed = failureSchema.safeParse(body);
  return parsed.success && failures[parsed.data.error] === httpStatus ? parsed.data : null;
}
