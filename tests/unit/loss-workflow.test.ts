import { describe, expect, it } from "vitest";
import { confirmedLossSave, normalizeMoney, prepareLossAttempt, type LossCommand } from "../../src/lib/loss-workflow";

const reportId = "c3fa25c7-6411-401c-8369-8a2c1c0d2741";
const requestId = "17344ce7-042f-4417-8027-2a881b03b477";
const unitId = "751459ca-fd43-439b-bb5d-2977b9fb4811";
const lineId = "751459ca-fd43-439b-bb5d-2977b9fb4812";
const compensation: LossCommand = {
  kind: "proposal", method: "COMPENSATION", reportId,
  payload: { requestId, amount: "150000.0000", currencyCode: "IDR", notes: "Diterima." },
};
const receipt = {
  replayed: false,
  settlement: {
    id: requestId, lossReportId: reportId, method: "COMPENSATION", status: "PENDING",
    notes: "Diterima.", amount: "150000", currencyCode: "IDR",
  },
};
describe("loss workflow receipts", () => {
  it("normalizes decimal strings without floating point or accepting invalid amounts", () => {
    expect(normalizeMoney("999999999999999.9999")).toBe("999999999999999.9999");
    expect(normalizeMoney("1.2300")).toBe("1.23");
    for (const input of ["0", "-1", "01", "1e3", "1,000", "1.00001"]) {
      expect(normalizeMoney(input)).toBeNull();
    }
  });
  it("confirms matching compensation and replay after the proposal has been decided", () => {
    expect(confirmedLossSave(receipt, compensation)).toBe(true);
    expect(confirmedLossSave({ ...receipt, replayed: true,
      settlement: { ...receipt.settlement, status: "APPROVED" } }, compensation)).toBe(true);
  });
  it("rejects unrelated or changed compensation receipts", () => {
    for (const patch of [
      { id: reportId }, { lossReportId: requestId }, { amount: "150001" },
      { currencyCode: "USD" }, { method: "WRITE_OFF" }, { notes: "Berbeda" },
    ]) {
      expect(confirmedLossSave({ ...receipt, settlement: { ...receipt.settlement, ...patch } }, compensation)).toBe(false);
    }
    expect(confirmedLossSave(null, compensation)).toBe(false);
  });
  it("requires the requested decision and decision note", () => {
    const command: LossCommand = {
      kind: "decision", method: "WRITE_OFF", reportId, settlementId: requestId,
      payload: { requestId: unitId, decision: "REJECT", notes: "Dasar belum cukup." },
    };
    const body = { replayed: true, settlement: {
      id: requestId, lossReportId: reportId, method: "WRITE_OFF",
      status: "REJECTED", notes: "Pengajuan.", decidedAt: "2026-10-29T03:00:00.000Z",
      decidedBy: { id: unitId }, decisionNotes: "Dasar belum cukup.",
    } };
    expect(confirmedLossSave(body, command)).toBe(true);
    expect(confirmedLossSave({ ...body, settlement: { ...body.settlement, status: "APPROVED" } }, command)).toBe(false);
  });
  it("checks replacement identity, receipt time, condition and photos", () => {
    const command: LossCommand = { kind: "proposal", method: "REPLACEMENT", reportId,
      payload: { requestId, replacementItemId: unitId, name: "Kipas", serialNumber: null,
        condition: "GOOD", receivedAt: "2026-10-29T03:00:00.000Z",
        receiptConfirmed: true, notes: "Diterima." } };
    const settlement = { id: requestId, lossReportId: reportId, method: "REPLACEMENT",
      status: "PENDING", notes: "Diterima.", replacementItemId: unitId,
      replacementName: "Kipas", replacementSerialNumber: null, replacementCondition: "GOOD",
      receivedAt: "2026-10-29T03:00:00.000Z", photos: [{ id: lineId }] };
    expect(confirmedLossSave({ replayed: false, settlement }, command)).toBe(true);
    expect(confirmedLossSave({ replayed: false, settlement: { ...settlement, photos: [] } }, command)).toBe(false);
  });
  it("confirms physical recovery and preserves a previous settlement method", () => {
    const command: LossCommand = { kind: "recovery", reportId, unitId, lineId,
      resolutionMethod: "COMPENSATION", payload: {
        requestId, expectedUpdatedAt: "2026-10-29T02:00:00.000Z",
        occurredAt: "2026-10-29T03:00:00.000Z", locationId: lineId,
        condition: "GOOD", notes: "Ditemukan." } };
    const recovery = { id: requestId, unitId, notes: "Ditemukan.",
      photos: [{ id: unitId }], after: {
        lossReportId: reportId, borrowingLineId: lineId, custody: "HOUSEKEEPING",
        lossState: "NONE", borrowingStatus: "SETTLED", resolutionMethod: "COMPENSATION",
        locationId: lineId, condition: "GOOD", occurredAt: "2026-10-29T03:00:00.000Z",
      } };
    expect(confirmedLossSave({ replayed: true, recovery }, command)).toBe(true);
    expect(confirmedLossSave({ replayed: true,
      recovery: { ...recovery, after: { ...recovery.after, resolutionMethod: "PHYSICAL_RECOVERY" } } }, command)).toBe(false);
  });
});

it("prepares replacement multipart with original request metadata and photos", async () => {
  const payload = { requestId, replacementItemId: unitId, name: null, serialNumber: null,
    condition: "GOOD" as const, receivedAt: "2026-10-29T03:00:00.000Z",
    receiptConfirmed: true as const, notes: "Diterima." };
  const file = new File(["test bytes"], "proof.webp", { type: "image/webp" });
  const attempt = await prepareLossAttempt({ kind: "proposal", method: "REPLACEMENT", reportId, payload }, [file]);
  expect(attempt.url).toBe("/api/borrowing-loss-reports/" + reportId + "/replacements");
  const form = await new Response(attempt.body, { headers: { "Content-Type": attempt.contentType } }).formData();
  expect(JSON.parse(String(form.get("data")))).toEqual(payload);
  expect(form.getAll("photo-0")).toHaveLength(1);
  expect(await (form.get("photo-0") as File).text()).toBe("test bytes");
});
