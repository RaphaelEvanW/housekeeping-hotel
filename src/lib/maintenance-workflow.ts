import { z } from "zod";
import type { CompleteMaintenanceInput, HandoverUnitInput, ReceiveMaintainedUnitInput } from "@/server/unit-maintenance-input";
import { confirmedUnitVerification, type VerificationPayload } from "@/lib/unit-verification";
import { confirmedUnitHandover } from "@/lib/unit-handover";
import { confirmedUnitReceipt } from "@/lib/unit-maintenance-view";
import { prepareUnitPhotoUpload } from "@/lib/stock-upload";
export const maintenanceLabels = {
  MAINTENANCE: "Maintenance", WORK_COMPLETED: "Selesai maintenance",
  WAITING_VERIFICATION: "Menunggu verifikasi", DONE: "Selesai",
} as const;
export type MaintenanceStatus = keyof typeof maintenanceLabels;
export type MaintenanceCondition = "GOOD" | "MINOR_DAMAGE" | "DAMAGED" | "MISSING_PART";
export function maintenanceStatus(completed: boolean, received: boolean, result: string | null): MaintenanceStatus {
  if (received) return result === "FIT_FOR_USE" ? "DONE" : "WAITING_VERIFICATION";
  return completed ? "WORK_COMPLETED" : "MAINTENANCE";
}
const completionReceipt = z.object({
  replayed: z.boolean(), handoverId: z.uuid(),
  event: z.object({
    id: z.uuid(), unitId: z.uuid(), action: z.literal("ITEM_UNIT_MAINTENANCE_COMPLETED"),
    notes: z.string(), after: z.object({
      handoverId: z.uuid(), condition: z.enum(["GOOD", "MINOR_DAMAGE", "DAMAGED", "MISSING_PART"]),
      performedBy: z.string(), workPerformed: z.string(), workCompletedAt: z.iso.datetime({ offset: true }),
    }),
  }),
});
export function confirmedMaintenanceCompletion(body: unknown, payload: CompleteMaintenanceInput, unitId: string) {
  const parsed = completionReceipt.safeParse(body);
  if (!parsed.success) return false;
  const { event } = parsed.data, values = event.after;
  return parsed.data.handoverId === payload.handoverId && event.id === payload.requestId &&
    event.unitId === unitId && event.notes === payload.workPerformed &&
    values.handoverId === payload.handoverId && values.condition === payload.condition &&
    values.performedBy === payload.performedBy && values.workPerformed === payload.workPerformed &&
    new Date(values.workCompletedAt).toISOString() === payload.workCompletedAt;
}
export type MaintenanceCommand =
  | { kind: "HANDOVER"; payload: HandoverUnitInput }
  | { kind: "COMPLETE"; payload: CompleteMaintenanceInput; unitId: string }
  | { kind: "RECEIVE"; payload: ReceiveMaintainedUnitInput; unitId: string }
  | { kind: "VERIFY"; payload: VerificationPayload; unitId: string; condition: MaintenanceCondition };
export type MaintenanceAttempt = {
  url: string; upload: Awaited<ReturnType<typeof prepareUnitPhotoUpload>>; confirm: (body: unknown) => boolean;
};
export async function prepareMaintenanceAttempt(command: MaintenanceCommand, photos: File[]): Promise<MaintenanceAttempt> {
  const upload = await prepareUnitPhotoUpload(command.payload, [photos], { allowEmptyPhotos: command.kind === "COMPLETE" });
  if (command.kind === "HANDOVER") return { url: "/api/unit-maintenance/handover", upload,
    confirm: body => confirmedUnitHandover(body, command.payload, photos.length) };
  if (command.kind === "COMPLETE") return { url: "/api/unit-maintenance/complete", upload,
    confirm: body => confirmedMaintenanceCompletion(body, command.payload, command.unitId) };
  if (command.kind === "RECEIVE") return { url: "/api/unit-maintenance/receive", upload,
    confirm: body => confirmedUnitReceipt(body, command.payload, command.unitId, photos.length) };
  return { url: "/api/unit-verifications", upload,
    confirm: body => Boolean(confirmedUnitVerification(body, command.payload, [photos], new Map([[command.unitId, command.condition]]))) };
}
const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
const statuses: Record<string, number> = {
  INVALID_INPUT: 400, INVALID_PHOTO: 400, PHOTOS_REQUIRED: 400, INVALID_TIME: 400,
  INVALID_WORK_RESULT: 400, PAYLOAD_TOO_LARGE: 413, UNAUTHORIZED: 401, FORBIDDEN: 403,
  FORBIDDEN_ORIGIN: 403, UNSUPPORTED_MEDIA_TYPE: 415, UNIT_NOT_FOUND: 404,
  UNITS_NOT_FOUND: 404, HANDOVER_NOT_FOUND: 404, UNIT_STATE_CONFLICT: 409, STALE_UNIT: 409,
  OUTSTANDING_BORROWING: 409, MAINTENANCE_OPEN: 409, ALREADY_RECEIVED: 409,
  LOCATION_UNAVAILABLE: 409, REQUEST_CONFLICT: 409, RETRY_REQUIRED: 409,
};
export function maintenanceFailure(body: unknown, status: number) {
  const parsed = failureSchema.safeParse(body);
  return parsed.success && statuses[parsed.data.error] === status ? parsed.data : null;
}

export function maintenanceLocalInput(date = new Date()) {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19);
}
export function maintenanceIsoTime(value: string) {
  return new Date(value + (value.length === 16 ? ":00" : "") + "+07:00").toISOString();
}
