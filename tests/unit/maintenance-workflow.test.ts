import { expect, it } from "vitest";
import { maintenanceStatus, confirmedMaintenanceCompletion, prepareMaintenanceAttempt } from "../../src/lib/maintenance-workflow";
const handoverId = "72b0b79e-7a83-4f7e-a5c7-47b6adf6f0c1";
const unitId = "72b0b79e-7a83-4f7e-a5c7-47b6adf6f0c2";
const payload = {
  requestId: "72b0b79e-7a83-4f7e-a5c7-47b6adf6f0c3", handoverId,
  expectedUpdatedAt: "2026-10-29T01:00:00.000Z", condition: "GOOD" as const,
  performedBy: "Teknisi", workPerformed: "Mengganti kabel.", workCompletedAt: "2026-10-29T02:00:00.000Z",
};
it("keeps the four statuses separate and requires receipt before closing the cycle", () => {
  expect(maintenanceStatus(false, false, null)).toBe("MAINTENANCE");
  expect(maintenanceStatus(true, false, null)).toBe("WORK_COMPLETED");
  expect(maintenanceStatus(true, false, "FIT_FOR_USE")).toBe("WORK_COMPLETED");
  expect(maintenanceStatus(true, true, null)).toBe("WAITING_VERIFICATION");
  expect(maintenanceStatus(true, true, "UNFIT_FOR_USE")).toBe("WAITING_VERIFICATION");
  expect(maintenanceStatus(true, true, "FIT_FOR_USE")).toBe("DONE");
  expect(maintenanceStatus(false, true, "FIT_FOR_USE")).toBe("DONE");
});
it("confirms only the expected immutable work-completion receipt", () => {
  const body = { replayed: false, handoverId, event: {
    id: payload.requestId, unitId, action: "ITEM_UNIT_MAINTENANCE_COMPLETED", notes: payload.workPerformed,
    after: { handoverId, condition: payload.condition, performedBy: payload.performedBy,
      workPerformed: payload.workPerformed, workCompletedAt: payload.workCompletedAt },
  } };
  expect(confirmedMaintenanceCompletion(body, payload, unitId)).toBe(true);
  expect(confirmedMaintenanceCompletion({ ...body, replayed: true }, payload, unitId)).toBe(true);
  expect(confirmedMaintenanceCompletion({ ...body, event: { ...body.event, unitId: handoverId } }, payload, unitId)).toBe(false);
  expect(confirmedMaintenanceCompletion({ ...body, event: { ...body.event,
    after: { ...body.event.after, condition: "DAMAGED" } } }, payload, unitId)).toBe(false);
  expect(confirmedMaintenanceCompletion(null, payload, unitId)).toBe(false);
});
it("prepares completion as multipart without requiring another photo", async () => {
  const attempt = await prepareMaintenanceAttempt({ kind: "COMPLETE", unitId, payload }, []);
  expect(attempt.url).toBe("/api/unit-maintenance/complete");
  const form = await new Response(attempt.upload.body, { headers: { "Content-Type": attempt.upload.contentType } }).formData();
  expect(JSON.parse(String(form.get("data")))).toEqual(payload);
  expect(form.getAll("photo-0")).toEqual([]);
});
