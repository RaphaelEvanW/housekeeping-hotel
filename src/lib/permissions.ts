import type { Department, RoleCode } from "@/generated/prisma/enums";

const operationalRoles = [
  "HK_STAFF",
  "HK_SUPERVISOR",
  "FB_STAFF",
  "FB_SUPERVISOR",
] as const satisfies readonly RoleCode[];

const supervisorRoles = [
  "HK_SUPERVISOR",
  "FB_SUPERVISOR",
] as const satisfies readonly RoleCode[];

const operationalViewerRoles = [
  "HK_STAFF",
  "HK_SUPERVISOR",
  "FB_STAFF",
  "FB_SUPERVISOR",
  "AUDIT",
  "FRONT_OFFICE",
  "DUTY_MANAGER",
  "MANAGEMENT",
] as const satisfies readonly RoleCode[];

export const permissionRoles = {
  // View only
  "dashboard:view": operationalViewerRoles,
  "inventory:view": operationalViewerRoles,
  "guests:view": operationalViewerRoles,
  "borrowing:view": operationalViewerRoles,
  "returns:view": operationalViewerRoles,
  "maintenance:view": operationalViewerRoles,
  "loss:view": operationalViewerRoles,
  "history:view": operationalViewerRoles,

  // Stock Audit (aligned with AppSheet v1.000228)
  "audit:view": ["AUDIT", "MANAGEMENT"],
  "audit:manage": ["AUDIT"],

  // Account and access administration
  "administration:view": ["SYSTEM_ADMIN"],
  "administration:users:create": ["SYSTEM_ADMIN"],
  "administration:users:update": ["SYSTEM_ADMIN"],

  // Business actions
  "guests:create": operationalRoles,
  "guests:update": operationalRoles,
  "guests:checkout": operationalRoles,
  "borrowing:create": operationalRoles,
  "loss:report": operationalRoles,
  "loss:decide": supervisorRoles,
  "loss:recover": operationalRoles,
  "loss:settle:propose": operationalRoles,
  "loss:settle:decide": supervisorRoles,
  "returns:create": operationalRoles,
  "inventory:item:create": operationalRoles,
  "inventory:item:update": operationalRoles,
  "inventory:item:reactivate": supervisorRoles,
  "inventory:item:deactivation:request": operationalRoles,
  "inventory:item:deactivation:decide": supervisorRoles,
  "inventory:item:deactivation:cancel": operationalRoles,
  "inventory:unit:update": operationalRoles,
  "inventory:unit:missing:report": operationalRoles,
  "inventory:unit:missing:confirm-loss": supervisorRoles,
  "inventory:unit:missing:recover": operationalRoles,
  "inventory:unit:lost:recover": operationalRoles,
  "inventory:unit:retire": supervisorRoles,
  "inventory:unit:reactivate": supervisorRoles,
  "inventory:unit:damage:report": operationalRoles,
  "inventory:unit:condition:update": operationalRoles,
  "maintenance:handover": operationalRoles,
  "maintenance:receive": operationalRoles,
  "inventory:stock:add": operationalRoles,
  "inspection:verify": supervisorRoles,
  "write-off:propose": supervisorRoles,
  "write-off:approve": ["MANAGEMENT"],
} as const satisfies Record<string, readonly RoleCode[]>;

export type Permission = keyof typeof permissionRoles;

export function hasPermission(
  roles: readonly RoleCode[],
  permission: Permission,
): boolean {
  const allowedRoles: readonly RoleCode[] = permissionRoles[permission];

  return roles.some((role) => allowedRoles.includes(role));
}

/** Departments whose stock the actor may MUTATE: only operational roles count (HK_* -> HK, FB_* -> FB). */
export function getOperableDepartments(roles: readonly RoleCode[]): Department[] {
  const depts = new Set<Department>();
  if (roles.some((r) => r === "HK_STAFF" || r === "HK_SUPERVISOR")) depts.add("HK");
  if (roles.some((r) => r === "FB_STAFF" || r === "FB_SUPERVISOR")) depts.add("FB");
  return [...depts];
}

/** Department a newly created item belongs to for this actor (first operable department). */
export function getDefaultDepartment(roles: readonly RoleCode[]): Department {
  const operable = getOperableDepartments(roles);
  return operable.includes("FB") && !operable.includes("HK") ? "FB" : "HK";
}

/**
 * Departments the actor may VIEW (read-only). Audit, management, IT, front office and duty manager
 * see both; everyone else sees what they operate. Never use this for a mutation guard.
 */
export function getViewableDepartments(roles: readonly RoleCode[]): Department[] {
  const canSeeAll = roles.some(
    (r) =>
      r === "AUDIT" ||
      r === "MANAGEMENT" ||
      r === "SYSTEM_ADMIN" ||
      r === "FRONT_OFFICE" ||
      r === "DUTY_MANAGER",
  );
  return canSeeAll ? ["HK", "FB"] : getOperableDepartments(roles);
}

/** Read-only alias kept for existing readers; same as getViewableDepartments. */
export const getAccessibleDepartments = getViewableDepartments;

/** Page-header label for the departments a user sees: one division, or all of them. */
export function departmentLabel(departments: readonly Department[]) {
  if (departments.length === 1) return departments[0] === "FB" ? "Divisi Food & Beverage" : "Divisi Housekeeping";
  return "Semua divisi";
}
