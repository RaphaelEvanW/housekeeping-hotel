import type {
  StockBalanceStatus,
  UnitCondition,
  UnitCustody,
  UnitLifecycle,
  UnitLossState,
  UnitReadiness,
} from "../src/generated/prisma/enums";

/**
 * Pure planning for the one-off copy of local legacy unit data
 * (`item_unit`, `borrowing_line`) into the quantity stock model
 * (`stock_balance`, `stock_borrowing_line`). No I/O here so it can be tested.
 */

export type LegacyUnit = {
  id: string;
  itemId: string;
  department: "HK" | "FB";
  locationId: string | null;
  locationCode: string | null;
  lifecycle: UnitLifecycle;
  custody: UnitCustody;
  condition: UnitCondition;
  readiness: UnitReadiness;
  lossState: UnitLossState;
  createdById: string;
  /** The unit has a borrowing_line with status OUTSTANDING. */
  outstanding: boolean;
};

export type LegacyOutstandingLine = {
  borrowingId: string;
  itemId: string;
  quantity: number;
};

export type MainLocations = { HK: string; FB: string };

export type Classification =
  | { kind: "BORROWED" }
  | { kind: "BALANCE"; status: StockBalanceStatus }
  | { kind: "ANOMALY"; reason: string };

/** First matching rule wins, in the order agreed for the backfill. */
export function classifyUnit(unit: LegacyUnit): Classification {
  if (unit.outstanding) return { kind: "BORROWED" };
  if (unit.lifecycle === "RETIRED") return { kind: "BALANCE", status: "RETIRED" };
  if (unit.lossState === "LOST") return { kind: "BALANCE", status: "LOST" };
  if (unit.lossState === "MISSING") return { kind: "BALANCE", status: "MISSING" };
  if (unit.readiness === "PENDING_VERIFICATION") {
    return { kind: "BALANCE", status: "PENDING_VERIFICATION" };
  }
  if (
    unit.readiness === "ON_HOLD" ||
    unit.readiness === "PENDING_INSPECTION" ||
    unit.custody === "ENGINEERING" ||
    unit.custody === "EXTERNAL_VENDOR" ||
    unit.condition !== "GOOD"
  ) {
    return { kind: "BALANCE", status: "IN_CARE" };
  }
  if (
    unit.lifecycle === "ACTIVE" &&
    unit.custody === "HOUSEKEEPING" &&
    unit.readiness === "CLEAR" &&
    unit.condition === "GOOD" &&
    unit.lossState === "NONE"
  ) {
    return { kind: "BALANCE", status: "READY" };
  }
  // e.g. custody GUEST without an open borrowing line: needs a human decision.
  return {
    kind: "ANOMALY",
    reason: `lifecycle=${unit.lifecycle} custody=${unit.custody} condition=${unit.condition} readiness=${unit.readiness} lossState=${unit.lossState}`,
  };
}

export type PlannedBalance = {
  itemId: string;
  locationId: string;
  status: StockBalanceStatus;
  quantity: number;
  /** Creator of the first unit in the group; used for ledger/maintenance rows. */
  createdById: string;
};

export type LegacyStockPlan = {
  unitCount: number;
  balances: PlannedBalance[];
  borrowingLines: LegacyOutstandingLine[];
  borrowedQuantity: number;
  /** One maintenance entry per (item, location) of IN_CARE balances. */
  careEntries: PlannedBalance[];
  anomalies: { unitId: string; reason: string }[];
  /** Units whose recorded location was missing or WITH_GUEST and fell back to main storage. */
  locationFallbacks: number;
};

export function buildLegacyStockPlan(
  units: readonly LegacyUnit[],
  outstandingLines: readonly LegacyOutstandingLine[],
  main: MainLocations,
): LegacyStockPlan {
  const balances = new Map<string, PlannedBalance>();
  const anomalies: LegacyStockPlan["anomalies"] = [];
  let locationFallbacks = 0;

  for (const unit of [...units].sort((a, b) => a.id.localeCompare(b.id))) {
    const result = classifyUnit(unit);
    if (result.kind === "BORROWED") continue;
    if (result.kind === "ANOMALY") {
      anomalies.push({ unitId: unit.id, reason: result.reason });
      continue;
    }

    const usable = unit.locationId && unit.locationCode !== "WITH_GUEST";
    if (!usable) locationFallbacks += 1;
    const locationId = usable ? unit.locationId! : main[unit.department];
    const key = `${unit.itemId}|${locationId}|${result.status}`;
    const existing = balances.get(key);
    if (existing) existing.quantity += 1;
    else {
      balances.set(key, {
        itemId: unit.itemId,
        locationId,
        status: result.status,
        quantity: 1,
        createdById: unit.createdById,
      });
    }
  }

  const list = [...balances.values()];
  return {
    unitCount: units.length,
    balances: list,
    borrowingLines: [...outstandingLines],
    borrowedQuantity: outstandingLines.reduce((sum, line) => sum + line.quantity, 0),
    careEntries: list.filter((balance) => balance.status === "IN_CARE"),
    anomalies,
    locationFallbacks,
  };
}

export type ConsistencyReport = {
  ok: boolean;
  messages: string[];
};

/** Totals that must hold before anything is written (and again after). */
export function checkPlanConsistency(
  plan: LegacyStockPlan,
  expected: { unitCount: number; outstandingLines: number },
): ConsistencyReport {
  const messages: string[] = [];
  const balanceTotal = plan.balances.reduce((sum, balance) => sum + balance.quantity, 0);

  if (plan.anomalies.length > 0) {
    messages.push(`${plan.anomalies.length} unit tidak bisa diklasifikasikan.`);
  }
  if (plan.unitCount !== expected.unitCount) {
    messages.push(`Jumlah unit rencana ${plan.unitCount} ≠ item_unit ${expected.unitCount}.`);
  }
  if (plan.borrowedQuantity !== expected.outstandingLines) {
    messages.push(
      `Total pinjaman rencana ${plan.borrowedQuantity} ≠ borrowing_line OUTSTANDING ${expected.outstandingLines}.`,
    );
  }
  if (balanceTotal + plan.borrowedQuantity !== expected.unitCount) {
    messages.push(
      `stock_balance ${balanceTotal} + pinjaman ${plan.borrowedQuantity} ≠ total unit ${expected.unitCount}.`,
    );
  }
  return { ok: messages.length === 0, messages };
}
