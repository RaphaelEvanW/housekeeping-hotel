export default function AuditLoading() {
  return (
    <main className="mx-auto flex max-w-[1440px] flex-col gap-6 p-4 md:p-6 lg:p-8" aria-busy="true">
      <div className="space-y-2">
        <div className="h-3 w-36 animate-pulse rounded bg-ws-inset" />
        <div className="h-8 w-56 animate-pulse rounded bg-ws-inset" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-ws-inset" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-48 animate-pulse rounded-lg border border-ws-divider bg-ws-surface p-4"
          />
        ))}
      </div>
    </main>
  );
}
