const pages = [
  { href: "/dashboard", label: "Dashboard Operasional" },
  { href: "/inventory", label: "Inventaris" },
  { href: "/inventory/deactivation-requests", label: "Pengajuan penonaktifan" },
  { href: "/guests", label: "Tamu" },
  { href: "/loss", label: "Kehilangan" },
  { href: "/maintenance", label: "Inspeksi & Perawatan" },
  { href: "/history", label: "Riwayat" },
  { href: "/administration", label: "Administrasi" },
] as const;

export function workspaceBreadcrumbs(pathname: string) {
  const trail: { href: string; label: string }[] = pages.filter(page => pathname === page.href || pathname.startsWith(`${page.href}/`));
  if (pathname === "/inventory/stock-loss") {
    trail.push({ href: pathname, label: "Laporan stok hilang" });
  }
  if (/^\/inventory\/[^/]+\/reactivations\/?$/.test(pathname)) {
    trail.push({ href: pathname, label: "Aktivasi kembali jenis barang" });
  }
  if (/^\/guests\/[^/]+\/?$/.test(pathname)) trail.push({ href: pathname, label: "Detail tamu" });
  const borrowingDetail = /^\/guests\/([^/]+)\/borrowings\/[^/]+\/?$/.exec(pathname);
  if (borrowingDetail) {
    trail.push(
      { href: `/guests/${borrowingDetail[1]}`, label: "Detail tamu" },
      { href: pathname, label: "Detail pinjaman" },
    );
  }
  if (/^\/loss\/[^/]+\/?$/.test(pathname)) trail.push({ href: pathname, label: "Detail kehilangan" });
  if (pathname === "/maintenance/new") trail.push({ href: pathname, label: "Mulai perawatan unit" });
  else if (/^\/maintenance\/[^/]+\/?$/.test(pathname)) trail.push({ href: pathname, label: "Detail perawatan" });
  return trail;
}
