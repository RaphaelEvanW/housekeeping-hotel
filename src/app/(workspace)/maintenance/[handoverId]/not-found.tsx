import Link from "next/link";
export default function MaintenanceNotFound() {
  return <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
    <h1 className="text-2xl font-semibold text-ws-strong">Catatan maintenance tidak ditemukan</h1>
    <Link href="/maintenance" className="ws-button-secondary">Kembali ke maintenance</Link>
  </main>;
}
