"use client";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";

export default function DashboardError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading>
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">
          Dashboard
        </h1>
      </WorkspacePageHeading>

      <section className="space-y-3 rounded-lg border border-ws-divider bg-ws-surface p-4 sm:p-5">
        <p role="alert" className="text-sm leading-6 text-ws-danger">
          Ringkasan operasional belum dapat dimuat.
        </p>
        <button type="button" onClick={retry} className="ws-button-secondary">
          Coba lagi
        </button>
      </section>
    </main>
  );
}
