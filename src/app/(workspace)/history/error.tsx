"use client";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
export default function HistoryError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
    <WorkspacePageHeading><h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Riwayat</h1></WorkspacePageHeading>
    <p role="alert" className="text-sm leading-6 text-ws-danger">Halaman riwayat belum dapat dimuat. Silakan coba lagi.</p>
    <button type="button" onClick={retry} className="ws-button-secondary">Coba lagi</button>
  </main>;
}
