import Link from "next/link";
export default function LossNotFound() {
  return (
    <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
      <h1 className="font-heading text-2xl font-semibold text-ws-strong">
        Laporan tidak ditemukan
      </h1>
      <p className="text-sm">Laporan kehilangan yang diminta tidak tersedia.</p>
      <Link href="/loss" className="ws-button-secondary">
        Kembali ke daftar kehilangan
      </Link>
    </main>
  );
}
