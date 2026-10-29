import { z } from "zod";

export type LossReportPayload = {
  requestId: string;
  guestVisitId: string;
  borrowingLineId: string;
  notes: string;
};

const savedReportSchema = z.object({
  replayed: z.boolean(),
  report: z.object({
    id: z.uuid(),
    borrowingLineId: z.uuid(),
    notes: z.string(),
    status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]),
    reportedAt: z.iso.datetime({ offset: true }),
    borrowingLine: z.object({
      id: z.uuid(),
      borrowing: z.object({ guestVisitId: z.uuid() }),
    }),
  }),
});

export function confirmedLossReport(body: unknown, payload: LossReportPayload) {
  const parsed = savedReportSchema.safeParse(body);
  if (!parsed.success) return null;

  const { report } = parsed.data;
  if (
    report.id !== payload.requestId ||
    report.borrowingLineId !== payload.borrowingLineId ||
    report.borrowingLine.id !== payload.borrowingLineId ||
    report.borrowingLine.borrowing.guestVisitId !== payload.guestVisitId ||
    report.notes !== payload.notes
  ) return null;

  return parsed.data;
}

export type LossDecisionPayload = {
  requestId: string;
  decision: "APPROVE" | "REJECT";
  notes: string;
};

const decidedReportSchema = savedReportSchema.extend({
  report: savedReportSchema.shape.report.extend({
    closedAt: z.iso.datetime({ offset: true }),
    closedBy: z.object({ id: z.string().min(1) }),
    closureNotes: z.string().nullable(),
  }),
});

export function confirmedLossDecision(
  body: unknown,
  expected: {
    reportId: string;
    borrowingLineId: string;
    guestVisitId: string;
    payload: LossDecisionPayload;
  },
) {
  const parsed = decidedReportSchema.safeParse(body);
  if (!parsed.success) return null;

  const { report } = parsed.data;
  const status = expected.payload.decision === "APPROVE" ? "APPROVED" : "REJECTED";
  if (
    report.id !== expected.reportId ||
    report.borrowingLineId !== expected.borrowingLineId ||
    report.borrowingLine.id !== expected.borrowingLineId ||
    report.borrowingLine.borrowing.guestVisitId !== expected.guestVisitId ||
    report.status !== status ||
    report.closureNotes !== (expected.payload.notes.trim() || null)
  ) return null;

  return parsed.data;
}
