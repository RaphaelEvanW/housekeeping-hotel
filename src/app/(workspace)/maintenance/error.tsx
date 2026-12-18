"use client";
export default function MaintenanceError({ retry }: { error: unknown; retry: () => void }) {
  return <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
    <h1 className="text-2xl font-semibold text-ws-strong">Maintenance belum dapat dimuat</h1>
    <p role="alert" className="text-sm text-ws-danger">Catatan atau riwayat maintenance belum berhasil diambil.</p>
    <button type="button" className="ws-button-secondary" onClick={retry}>Coba lagi</button>
  </main>;
}
