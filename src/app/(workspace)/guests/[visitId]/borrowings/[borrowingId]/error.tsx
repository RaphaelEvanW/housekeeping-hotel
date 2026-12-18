"use client";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";

export default function BorrowingDetailError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main className="space-y-4 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading fallbackHref="/guests">
        <h1 className="text-2xl font-semibold text-ws-strong">
          Detail pinjaman
        </h1>
      </WorkspacePageHeading>
      <p role="alert" className="text-sm text-ws-danger">
        Detail pinjaman belum berhasil dimuat.
      </p>
      <button type="button" onClick={retry} className="ws-button-secondary">
        Coba lagi
      </button>
    </main>
  );
}
