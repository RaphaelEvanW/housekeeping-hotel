"use client";
import type { ReactNode } from "react";
import { WorkspaceOperationDialog, type FormView } from "@/components/workspace-operation-dialog";
import { confirmedLossSave, lossFailure, type LossAttempt } from "@/lib/loss-workflow";
export {
  WorkspaceFieldIssue as LossFieldIssue, WorkspaceInput as LossInput,
  WorkspaceNotes as LossNotes, workspaceInputClass as lossInputClass,
} from "@/components/workspace-operation-dialog";
export type { FormView } from "@/components/workspace-operation-dialog";
export function LossOperationDialog({ build, ...props }: {
  title: string; trigger: string; description: string;
  build: (data: FormData, id: string) => Promise<LossAttempt>;
  children: (view: FormView) => ReactNode;
}) {
  return <WorkspaceOperationDialog {...props} parseFailure={lossFailure} build={async (data, id) => {
    const request = await build(data, id);
    return { url: request.url, body: request.body, contentType: request.contentType,
      acceptCreated: request.command.kind !== "decision",
      confirm: body => confirmedLossSave(body, request.command) };
  }} />;
}
