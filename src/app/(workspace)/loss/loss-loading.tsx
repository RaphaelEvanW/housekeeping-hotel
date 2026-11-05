export default function LossLoading() {
  return (
    <main
      className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8"
      aria-busy="true"
    >
      <h1 className="font-heading text-2xl font-semibold text-ws-strong">
        Kehilangan
      </h1>
      <p role="status" className="text-sm">
        Memuat laporan dan riwayat kehilangan…
      </p>
    </main>
  );
}
