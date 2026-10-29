import { expect, it } from "vitest";
import {
  confirmedLossDecision,
  confirmedLossReport,
  type LossDecisionPayload,
  type LossReportPayload,
} from "../../src/lib/borrowing-loss-report";

const payload: LossReportPayload = {
  requestId: "11111111-1111-4111-8111-111111111111",
  guestVisitId: "22222222-2222-4222-8222-222222222222",
  borrowingLineId: "33333333-3333-4333-8333-333333333333",
  notes: "Unit belum ditemukan setelah pemeriksaan kamar.",
};

const saved = {
  replayed: false,
  report: {
    id: payload.requestId,
    borrowingLineId: payload.borrowingLineId,
    notes: payload.notes,
    status: "PENDING",
    reportedAt: "2026-10-29T02:00:00.000Z",
    borrowingLine: {
      id: payload.borrowingLineId,
      borrowing: { guestVisitId: payload.guestVisitId },
    },
  },
};

it("confirms a matching saved report and replay after a decision", () => {
  expect(confirmedLossReport(saved, payload)?.replayed).toBe(false);
  expect(confirmedLossReport({
    ...saved,
    replayed: true,
    report: { ...saved.report, status: "APPROVED" },
  }, payload)?.replayed).toBe(true);
});

it("rejects receipts for another request, visit, line or payload", () => {
  const otherId = "44444444-4444-4444-8444-444444444444";
  for (const patch of [
    { requestId: otherId },
    { guestVisitId: otherId },
    { borrowingLineId: otherId },
    { notes: "Catatan berbeda." },
  ]) {
    expect(confirmedLossReport(saved, { ...payload, ...patch })).toBeNull();
  }
});

it("rejects malformed success responses", () => {
  expect(confirmedLossReport(null, payload)).toBeNull();
  expect(confirmedLossReport({ report: saved.report }, payload)).toBeNull();
  expect(confirmedLossReport({
    ...saved,
    report: { ...saved.report, reportedAt: null },
  }, payload)).toBeNull();
  expect(confirmedLossReport({
    ...saved,
    report: { ...saved.report, status: "UNKNOWN" },
  }, payload)).toBeNull();
});

const decisionPayload: LossDecisionPayload = {
  requestId: "55555555-5555-4555-8555-555555555555",
  decision: "APPROVE",
  notes: "",
};
const expectedDecision = {
  reportId: payload.requestId,
  borrowingLineId: payload.borrowingLineId,
  guestVisitId: payload.guestVisitId,
  payload: decisionPayload,
};
const decided = {
  ...saved,
  report: {
    ...saved.report,
    status: "APPROVED",
    closedAt: "2026-10-29T03:00:00.000Z",
    closedBy: { id: "66666666-6666-4666-8666-666666666666" },
    closureNotes: null,
  },
};

it("confirms approval and replay with optional decision notes", () => {
  expect(confirmedLossDecision(decided, expectedDecision)).not.toBeNull();
  expect(confirmedLossDecision({ ...decided, replayed: true }, expectedDecision)?.replayed).toBe(true);
});

it("accepts opaque authentication actor IDs while rejecting an empty actor ID", () => {
  expect(confirmedLossDecision({
    ...decided, report: { ...decided.report, closedBy: { id: "auth-supervisor-opaque-id" } },
  }, expectedDecision)).not.toBeNull();
  expect(confirmedLossDecision({
    ...decided, report: { ...decided.report, closedBy: { id: "" } },
  }, expectedDecision)).toBeNull();
});

it("confirms rejection with matching decision notes", () => {
  expect(confirmedLossDecision({
    ...decided,
    report: { ...decided.report, status: "REJECTED", closureNotes: "Periksa kembali catatan kejadian." },
  }, {
    ...expectedDecision,
    payload: { ...decisionPayload, decision: "REJECT", notes: " Periksa kembali catatan kejadian. " },
  })).not.toBeNull();
});

it("rejects unrelated, opposite or incomplete decision receipts", () => {
  expect(confirmedLossDecision(decided, { ...expectedDecision, reportId: decisionPayload.requestId })).toBeNull();
  expect(confirmedLossDecision(decided, { ...expectedDecision, guestVisitId: decisionPayload.requestId })).toBeNull();
  expect(confirmedLossDecision(decided, { ...expectedDecision, borrowingLineId: decisionPayload.requestId })).toBeNull();
  expect(confirmedLossDecision(decided, { ...expectedDecision, payload: { ...decisionPayload, decision: "REJECT" } })).toBeNull();
  expect(confirmedLossDecision(decided, { ...expectedDecision, payload: { ...decisionPayload, notes: "Catatan berbeda." } })).toBeNull();
  expect(confirmedLossDecision(saved, expectedDecision)).toBeNull();
  expect(confirmedLossDecision({ ...decided, report: { ...decided.report, closedAt: null } }, expectedDecision)).toBeNull();
});
