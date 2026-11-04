import { createElement, isValidElement, Suspense, type ReactElement } from "react";
import { headers } from "next/headers";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import HistoryPage from "../../src/app/(workspace)/history/page";
import HistoryLayout from "../../src/app/(workspace)/history/layout";
import HistoryError from "../../src/app/(workspace)/history/error";
import {
  globalHistoryTitle,
  historyDetailLink,
  historyPageHref,
  type HistoryFilters,
  type HistoryRow,
} from "../../src/lib/global-history-view";
import { listGlobalHistory } from "../../src/server/global-history";
import { requireActiveUser } from "../../src/server/require-active-user";

vi.mock("../../src/server/global-history", () => ({
  listGlobalHistory: vi.fn(),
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

type Query = Record<string, string | string[] | undefined>;
type Result = Awaited<ReturnType<typeof listGlobalHistory>>;

const mockHistory = vi.mocked(listGlobalHistory);
const mockUser = vi.mocked(requireActiveUser);
const recordId = "69c4960b-a275-4c67-a384-57331403c677";
const itemId = "1c884ffe-af17-42fc-8547-bebfbc6cfba0";

function historyResult(page = 1, total = 1): Result {
  const count = Math.max(0, Math.min(10, total - (page - 1) * 10));

  return {
    filters: { q: "", activity: "ALL", from: "", to: "" },
    rows: Array.from({ length: count }, (_, index) => ({
      id: `event-${page}-${index}`,
      action: "BORROWING_ISSUED",
      createdAt: "2026-11-02T17:05:00.000Z",
      actorName: "Petugas <HK>",
      unit: {
        id: recordId,
        itemId,
        itemName: "Setrika",
        name: "Unit <kamar>",
        serialNumber: "SN-01",
        unitCode: "HK-000125",
      },
      detail: { type: "guest", id: recordId },
    })),
    pagination: {
      page,
      pageSize: 10,
      total,
      totalPages: Math.ceil(total / 10),
      hasNextPage: page * 10 < total,
    },
  };
}

async function renderPage(query: Query = {}) {
  return renderToStaticMarkup(
    await HistoryPage({ searchParams: Promise.resolve(query) }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mockUser.mockResolvedValue({
    id: "actor",
    name: "Operator",
    isActive: true,
    roles: ["HK_STAFF"],
  });
  mockHistory.mockResolvedValue(historyResult());
});

it("does not read history when the active-user guard redirects", async () => {
  mockUser.mockRejectedValueOnce(new Error("REDIRECT:/login"));

  await expect(renderPage()).rejects.toThrow("REDIRECT:/login");
  expect(mockHistory).not.toHaveBeenCalled();
});

it("rejects IT-only access before reading history", async () => {
  mockUser.mockResolvedValueOnce({
    id: "it",
    name: "IT",
    isActive: true,
    roles: ["SYSTEM_ADMIN"],
  });

  await expect(renderPage()).rejects.toThrow("REDIRECT:/access-denied");
  expect(mockHistory).not.toHaveBeenCalled();
});

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "renders operational history for %s",
  async (role) => {
    mockUser.mockResolvedValueOnce({
      id: "reader",
      name: "Reader",
      isActive: true,
      roles: [role],
    });

    const html = await renderPage();

    expect(mockHistory).toHaveBeenCalledWith({
      q: "",
      activity: "ALL",
      from: "",
      to: "",
      page: "1",
      pageSize: "10",
    });
    expect(html).toContain("Unit dipinjamkan");
    expect(html).toContain("Menampilkan 1–1 dari 1 aktivitas");
  },
);

it("combines operational and IT permissions", async () => {
  mockUser.mockResolvedValueOnce({
    id: "combined",
    name: "Combined",
    isActive: true,
    roles: ["SYSTEM_ADMIN", "MANAGEMENT"],
  });

  expect(await renderPage()).toContain("Unit dipinjamkan");
});

it("normalizes filters and preserves the service input format", async () => {
  const response = historyResult(2, 11);
  response.filters = {
    q: "setrika seri",
    activity: "RETURN",
    from: "2026-11-01",
    to: "2026-11-03",
  };
  response.rows[0].action = "BORROWING_RETURNED";
  mockHistory.mockResolvedValueOnce(response);

  const html = await renderPage({
    q: "  SETRIKA   Seri  ",
    activity: "RETURN",
    from: "2026-11-01",
    to: "2026-11-03",
    page: "2",
    pageSize: "10",
  });

  expect(mockHistory).toHaveBeenCalledWith({
    q: "setrika seri",
    activity: "RETURN",
    from: "2026-11-01",
    to: "2026-11-03",
    page: "2",
    pageSize: "10",
  });
  expect(html).toContain('value="setrika seri"');
  expect(html).toContain('value="2026-11-01"');
  expect(html).toContain('value="2026-11-03"');
  expect(html).toContain(
    'href="/history?q=setrika+seri&amp;activity=RETURN&amp;from=2026-11-01&amp;to=2026-11-03"',
  );
  expect(html).toContain("Menampilkan 11–11 dari 11 aktivitas");
  expect(html).toContain('action="/history"');
  expect(html).toContain('method="get"');
  expect(html).not.toContain('name="page"');
});

const invalidQueries: Query[] = [
  { page: "0" },
  { page: "1001" },
  { page: "1.5" },
  { page: ["1", "2"] },
  { pageSize: "20" },
  { pageSize: ["10", "10"] },
  { q: "x".repeat(101) },
  { q: ["a", "b"] },
  { activity: "UNKNOWN" },
  { activity: ["ALL", "RETURN"] },
  { from: "2026-02-30" },
  { from: ["2026-11-01", "2026-11-02"] },
  { to: ["2026-11-02", "2026-11-03"] },
  { from: "2026-11-03", to: "2026-11-01" },
  { unexpected: "value" },
];

it.each(invalidQueries)(
  "rejects invalid query %# without reading history",
  async (query) => {
    const html = await renderPage(query);

    expect(mockHistory).not.toHaveBeenCalled();
    expect(html).toContain('role="alert"');
    expect(html).toContain("Filter riwayat tidak valid.");
    expect(html).toContain('href="/history"');
    expect(html).toContain("Hapus filter");
  },
);

it("renders stored values safely and uses Jakarta time", async () => {
  const html = await renderPage();

  expect(html).toContain("Unit &lt;kamar&gt;");
  expect(html).toContain("Petugas &lt;HK&gt;");
  expect(html).not.toContain("<kamar>");
  expect(html).toContain('dateTime="2026-11-02T17:05:00.000Z"');
  expect(html).toContain("3 Nov 2026");
  expect(html).toContain("00.05 WIB");
  expect(html).toContain(`href="/inventory?item=${itemId}"`);
});

it.each([
  { type: "guest" as const, prefix: "/guests/" },
  { type: "loss" as const, prefix: "/loss/" },
  { type: "maintenance" as const, prefix: "/maintenance/" },
])(
  "renders the existing $type detail destination",
  async ({ type, prefix }) => {
    const response = historyResult();
    response.rows[0].detail = { type, id: recordId };
    mockHistory.mockResolvedValueOnce(response);

    expect(await renderPage()).toContain(`href="${prefix}${recordId}"`);
  },
);

it("does not invent a detail destination for an unlinked event", async () => {
  const response = historyResult();
  response.rows[0].action = "STOCK_UNIT_CREATED";
  response.rows[0].detail = null;
  mockHistory.mockResolvedValueOnce(response);

  const html = await renderPage();

  expect(html).toContain("Unit ditambahkan");
  expect(html).not.toContain(`href="/guests/${recordId}"`);
  expect(html).not.toContain(`href="/loss/${recordId}"`);
  expect(html).not.toContain(`href="/maintenance/${recordId}"`);
});

it("distinguishes an empty history from an empty filtered result", async () => {
  mockHistory.mockResolvedValueOnce(historyResult(1, 0));
  expect(await renderPage()).toContain("Belum ada aktivitas barang tercatat.");

  const response = historyResult(1, 0);
  response.filters.q = "tidak ditemukan";
  mockHistory.mockResolvedValueOnce(response);

  expect(await renderPage({ q: "tidak ditemukan" })).toContain(
    "Tidak ada aktivitas yang sesuai dengan filter.",
  );
});

it("keeps filters in the next-page link", async () => {
  const response = historyResult(1, 11);
  response.filters = {
    q: "setrika & seri",
    activity: "RETURN",
    from: "2026-11-01",
    to: "2026-11-03",
  };
  mockHistory.mockResolvedValueOnce(response);

  const html = await renderPage({
    q: "setrika & seri",
    activity: "RETURN",
    from: "2026-11-01",
    to: "2026-11-03",
  });

  expect(html).toContain(
    'href="/history?q=setrika+%26+seri&amp;activity=RETURN&amp;from=2026-11-01&amp;to=2026-11-03&amp;page=2"',
  );
  expect(html).toContain("Menampilkan 1–10 dari 11 aktivitas");
  expect(html).toMatch(
    /<button[^>]*disabled=""[^>]*aria-label="Halaman riwayat sebelumnya"/u,
  );
});

it("offers the first page when the requested page is empty", async () => {
  const response = historyResult(3, 11);
  response.filters.q = "setrika";
  mockHistory.mockResolvedValueOnce(response);

  const html = await renderPage({ q: "setrika", page: "3" });

  expect(html).toContain("Halaman ini sudah tidak memiliki aktivitas.");
  expect(html).toContain('href="/history?q=setrika"');
  expect(html).toContain("Ke halaman pertama");
});

it("stops pagination at page 1000 and asks for narrower filters", async () => {
  mockHistory.mockResolvedValueOnce(historyResult(1000, 10001));

  const html = await renderPage({ page: "1000" });

  expect(html).toContain("Persempit filter untuk melihat aktivitas lainnya.");
  expect(html).not.toContain("page=1001");
  expect(html).toMatch(
    /<button[^>]*disabled=""[^>]*aria-label="Halaman riwayat berikutnya"/u,
  );
});

it("propagates unexpected service errors to the route error boundary", async () => {
  mockHistory.mockRejectedValueOnce(new Error("database unavailable"));

  await expect(renderPage()).rejects.toThrow("database unavailable");
});

it("streams loading feedback for document navigation", async () => {
  vi.mocked(headers).mockResolvedValue(new Headers({ "sec-fetch-mode": "navigate" }));
  const children = createElement("p", null, "History results");
  const layout = await HistoryLayout({ children });
  if (!isValidElement<{ fallback: ReactElement; children: ReactElement }>(layout)) {
    throw new Error("Expected a document Suspense boundary");
  }
  expect(layout.type).toBe(Suspense);
  expect(layout.props.children).toBe(children);
  const loading = renderToStaticMarkup(layout.props.fallback);
  expect(loading).toContain('aria-busy="true"');
  expect(loading).toContain('role="status"');
});

it("keeps the current page visible until the history RSC response is ready", async () => {
  vi.mocked(headers).mockResolvedValue(new Headers({ "sec-fetch-mode": "cors" }));
  const children = createElement("p", null, "History results");
  await expect(HistoryLayout({ children })).resolves.toBe(children);
});

it("renders a safe error boundary", () => {
  const error = renderToStaticMarkup(
    createElement(HistoryError, {
      error: new Error("private database detail"),
      retry: vi.fn(),
    }),
  );

  expect(error).toContain('role="alert"');
  expect(error).toContain("Coba lagi");
  expect(error).not.toContain("private database detail");
});

it("omits default query values and resets pagination to the first page", () => {
  const filters: HistoryFilters = {
    q: "",
    activity: "ALL",
    from: "",
    to: "",
  };

  expect(historyPageHref(filters, 1)).toBe("/history");
  expect(historyPageHref(filters, 2)).toBe("/history?page=2");
});

it("encodes detail identifiers and accepts an absent detail", () => {
  const detail: HistoryRow["detail"] = { type: "guest", id: "a/b?c" };

  expect(historyDetailLink(detail)).toEqual({
    href: "/guests/a%2Fb%3Fc",
    label: "Detail tamu",
  });
  expect(historyDetailLink(null)).toBeNull();
});

it.each([
  ["ITEM_UNIT_MISSING_REPORTED", "Stok dilaporkan tidak ditemukan"],
  ["ITEM_UNIT_LOST_CONFIRMED", "Stok dikonfirmasi hilang"],
  ["ITEM_UNIT_PHYSICALLY_RECOVERED", "Stok diterima kembali"],
  ["ITEM_UNIT_RETIRED", "Unit dipensiunkan"],
  ["BORROWING_RETURNED", "Unit dikembalikan"],
  ["UNKNOWN_EVENT", "Aktivitas unit"],
])("uses a staff-facing title for %s", (action, title) => {
  expect(globalHistoryTitle(action)).toBe(title);
});
