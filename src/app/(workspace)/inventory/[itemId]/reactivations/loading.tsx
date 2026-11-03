import { WorkspacePageHeading } from "@/components/workspace-page-heading";

export default function Loading() {
  return (
    <main className="space-y-4 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading fallbackHref="/inventory">
        <h1 className="text-2xl font-semibold text-ws-strong">
          Aktivasi kembali jenis barang
        </h1>
      </WorkspacePageHeading>
      <p role="status" className="text-sm">
        Memuat data…
      </p>
    </main>
  );
}
