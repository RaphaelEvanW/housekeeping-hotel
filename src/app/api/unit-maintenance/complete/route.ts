import { createUnitConditionPost } from "@/server/unit-condition-post";
import { completeMaintenanceInputSchema } from "@/server/unit-maintenance-input";
import { completeMaintenance } from "@/server/complete-maintenance";
import { UnitMaintenanceError } from "@/server/unit-maintenance";
export const POST = createUnitConditionPost({
  permission: "maintenance:receive",
  parseInput: raw => completeMaintenanceInputSchema.parse(raw),
  save: (input, actorId, photos) => {
    if (photos.length) throw new UnitMaintenanceError("INVALID_WORK_RESULT", "Foto unit dicatat pada penerimaan kembali.");
    return completeMaintenance(input, actorId);
  },
  invalidInputMessage: "Periksa hasil pekerjaan, pelaksana, kondisi, dan waktu selesai.",
  mapError: error => error instanceof UnitMaintenanceError ? {
    error: error.code, message: error.message,
    status: error.code === "INVALID_TIME" || error.code === "INVALID_WORK_RESULT" ? 400 :
      error.code === "UNIT_NOT_FOUND" || error.code === "HANDOVER_NOT_FOUND" ? 404 : 409,
  } : null,
});
