"use client";

import { z } from "zod";

import {
  WorkspaceFieldIssue,
  WorkspaceNotes,
  WorkspaceOperationDialog,
} from "@/components/workspace-operation-dialog";

const receipt = z.object({
  report: z.object({ id: z.string(), unitId: z.string() }),
  replayed: z.boolean(),
});
const failure = z.object({ error: z.string(), message: z.string().optional() });

export function ReportMissingDialog({ unitId, unitCode, updatedAt }: {
  unitId: string;
  unitCode: string;
  updatedAt: string;
}) {
  return (
    <WorkspaceOperationDialog
      title="Laporkan unit belum ditemukan"
      trigger="Laporkan belum ditemukan"
      triggerClassName="inline-flex min-h-11 items-center text-left text-xs font-medium text-ws-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ws-primary"
      description={`Konfirmasi laporan untuk ${unitCode}. Unit akan ditahan sampai statusnya ditindaklanjuti.`}
      build={async (data, id) => {
        const notes = String(data.get("notes") ?? "").trim();
        if (!notes) throw new WorkspaceFieldIssue(`${id}-notes`, "Isi catatan laporan.");
        const requestId = crypto.randomUUID();

        return {
          url: "/api/item-unit-missing-reports",
          body: JSON.stringify({ requestId, unitId, expectedUpdatedAt: updatedAt, notes }),
          contentType: "application/json",
          acceptCreated: true,
          confirm: body => {
            const parsed = receipt.safeParse(body);
            return parsed.success && parsed.data.report.id === requestId &&
              parsed.data.report.unitId === unitId;
          },
        };
      }}
      parseFailure={(body, status) => {
        if (![400, 401, 403, 404, 409, 413, 415].includes(status)) return null;
        const parsed = failure.safeParse(body);
        return parsed.success ? parsed.data : null;
      }}
    >
      {({ id, errors }) => <WorkspaceNotes id={`${id}-notes`} error={errors[`${id}-notes`]} />}
    </WorkspaceOperationDialog>
  );
}
