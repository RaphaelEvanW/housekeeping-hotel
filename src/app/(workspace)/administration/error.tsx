"use client";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";

export default function AdministrationError({ retry }: { retry: () => void }) {
  return (
    <main className="space-y-4 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading>
        <h1 className="text-2xl font-semibold text-ws-strong">Administrasi</h1>
      </WorkspacePageHeading>
      <p role="alert" className="text-sm text-ws-danger">Data akun belum berhasil dimuat.</p>
      <button type="button" className="ws-button-secondary" onClick={retry}>
        Coba lagi
      </button>
    </main>
  );
}
