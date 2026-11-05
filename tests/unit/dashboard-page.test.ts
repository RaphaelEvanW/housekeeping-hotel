import { createElement, isValidElement, Suspense, type ReactElement } from "react";
import { headers } from "next/headers";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import DashboardPage from "../../src/app/(workspace)/dashboard/page";
import DashboardError from "../../src/app/(workspace)/dashboard/error";
import DashboardLayout from "../../src/app/(workspace)/dashboard/layout";
import { getDashboardSummary } from "../../src/server/dashboard-summary";
import { requireActiveUser } from "../../src/server/require-active-user";

vi.mock("../../src/server/dashboard-summary", () => ({
  getDashboardSummary: vi.fn(),
}));
vi.mock("../../src/server/require-active-user", () => ({
  requireActiveUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string): never => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

const mockSummary = vi.mocked(getDashboardSummary);
const mockUser = vi.mocked(requireActiveUser);
const user = { id: "reader", name: "Petugas uji", isActive: true as const };

const summary: Awaited<ReturnType<typeof getDashboardSummary>> = {
  inventory: {
    registeredUnits: 1234,
    readyUnits: 751,
    retiredUnits: 8,
    onHoldUnits: 26,
    pendingInspectionUnits: 4,
    pendingVerificationUnits: 6,
    missingUnits: 5,
    lostUnits: 11,
  },
  borrowings: { outstandingUnits: 23 },
};

function displayedCounts(html: string) {
  return Object.fromEntries(
    Array.from(
      html.matchAll(/<dt[^>]*>([^<]+)<\/dt><dd[^>]*>([^<]+)<\/dd>/gu),
      ([, label, count]) => [label, count],
    ),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
  mockSummary.mockResolvedValue(summary);
});

it("does not read the summary when the session guard redirects", async () => {
  mockUser.mockRejectedValueOnce(new Error("REDIRECT:/login"));

  await expect(DashboardPage()).rejects.toThrow("REDIRECT:/login");
  expect(mockSummary).not.toHaveBeenCalled();
});

it("denies IT-only access before reading the summary", async () => {
  mockUser.mockResolvedValueOnce({ ...user, roles: ["SYSTEM_ADMIN"] });

  await expect(DashboardPage()).rejects.toThrow("REDIRECT:/access-denied");
  expect(mockSummary).not.toHaveBeenCalled();
});

it.each([
  { roles: ["HK_STAFF"] },
  { roles: ["HK_SUPERVISOR"] },
  { roles: ["MANAGEMENT"] },
  { roles: ["SYSTEM_ADMIN", "MANAGEMENT"] },
] as const)("reads the summary for $roles", async ({ roles }) => {
  mockUser.mockResolvedValueOnce({ ...user, roles: [...roles] });

  const html = renderToStaticMarkup(await DashboardPage());

  expect(mockSummary).toHaveBeenCalledTimes(1);
  expect(displayedCounts(html)["Siap dipinjam"]).toBe("751");
});

it("displays the nine service counts without treating them as a breakdown", async () => {
  const html = renderToStaticMarkup(await DashboardPage());

  expect(displayedCounts(html)).toEqual({
    "Siap dipinjam": "751",
    "Unit fisik terdaftar": "1.234",
    "Unit dengan pinjaman terbuka": "23",
    "Belum siap": "26",
    "Perlu pemeriksaan": "4",
    "Menunggu verifikasi": "6",
    "Belum ditemukan": "5",
    "Dikonfirmasi hilang": "11",
    Dipensiunkan: "8",
  });
  expect(html).not.toMatch(/Data demonstrasi|Okupansi hotel|Permintaan baru/iu);
});

it("links to inventory, all guest visits, and loss activity history", async () => {
  const html = renderToStaticMarkup(await DashboardPage());

  expect(html).toContain('href="/inventory"');
  expect(html).toContain('href="/guests?status=ALL"');
  expect(html).toContain('href="/history?activity=LOSS"');
});

it("shows real zero counts when no physical units have been registered", async () => {
  mockSummary.mockResolvedValueOnce({
    inventory: {
      registeredUnits: 0,
      readyUnits: 0,
      retiredUnits: 0,
      onHoldUnits: 0,
      pendingInspectionUnits: 0,
      pendingVerificationUnits: 0,
      missingUnits: 0,
      lostUnits: 0,
    },
    borrowings: { outstandingUnits: 0 },
  });

  const html = renderToStaticMarkup(await DashboardPage());

  expect(html).toContain("Belum ada unit fisik terdaftar.");
  expect(Object.values(displayedCounts(html))).toEqual(Array(9).fill("0"));
});

it("lets unexpected read failures reach the route error boundary", async () => {
  mockSummary.mockRejectedValueOnce(new Error("dashboard unavailable"));

  await expect(DashboardPage()).rejects.toThrow("dashboard unavailable");
});

it("streams accessible loading feedback for document navigation", async () => {
  vi.mocked(headers).mockResolvedValue(new Headers({ "sec-fetch-mode": "navigate" }));
  const children = createElement("p", null, "Dashboard results");
  const layout = await DashboardLayout({ children });
  if (!isValidElement<{ fallback: ReactElement; children: ReactElement }>(layout)) {
    throw new Error("Expected a document Suspense boundary");
  }
  expect(layout.type).toBe(Suspense);
  expect(layout.props.children).toBe(children);
  const html = renderToStaticMarkup(layout.props.fallback);

  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('role="status"');
  expect(html).toContain("Memuat ringkasan operasional…");
});

it("renders the dashboard RSC response without a loading boundary", async () => {
  vi.mocked(headers).mockResolvedValue(new Headers({ "sec-fetch-mode": "cors" }));
  const children = createElement("p", null, "Dashboard results");
  await expect(DashboardLayout({ children })).resolves.toBe(children);
});

it("shows a safe retry state after summary errors", () => {
  const html = renderToStaticMarkup(
    createElement(DashboardError, {
      error: new Error("private database detail"),
      retry: vi.fn(),
    }),
  );

  expect(html).toContain('role="alert"');
  expect(html).toContain("Ringkasan operasional belum dapat dimuat.");
  expect(html).toContain("Coba lagi");
  expect(html).not.toContain("private database detail");
});
