import { z } from "zod";

import { RoleCode } from "@/generated/prisma/enums";
import { listGuestVisitsInputSchema } from "@/server/list-guest-visits-input";

export const accountIdSchema = z.string().min(1).max(256);

const operationalRoles = z.array(
  z.enum(["HK_STAFF", "HK_SUPERVISOR"]),
).max(2).refine(
  roles => new Set(roles).size === roles.length,
  "Role tidak boleh berulang.",
).transform(roles => [...roles].sort());

const mutationFields = {
  requestId: z.string().uuid(),
  reason: z.string().trim().min(1).max(2000),
};

export const createAccountInputSchema = z.object({
  ...mutationFields,
  name: z.string().trim().min(1).max(100)
    .transform(value => value.replace(/\s+/gu, " ")),
  email: z.string().trim()
    .transform(value => value.toLowerCase())
    .pipe(z.email()),
  password: z.string().min(12).max(128),
  operationalRoles: operationalRoles.default([]),
  managementAccess: z.boolean().optional(),
}).strict();

export const updateAccountAccessInputSchema = z.object({
  ...mutationFields,
  expectedUpdatedAt: z.string().datetime({ offset: true })
    .transform(value => new Date(value).toISOString()),
  isActive: z.boolean().optional(),
  operationalRoles: operationalRoles.optional(),
  managementAccess: z.boolean().optional(),
}).strict().refine(
  input => input.isActive !== undefined ||
    input.operationalRoles !== undefined ||
    input.managementAccess !== undefined,
  "Pilih status aktif atau role yang akan diubah.",
);

export const resetAccountPasswordInputSchema = z.object({
  ...mutationFields,
  expectedUpdatedAt: z.string().datetime({ offset: true })
    .transform(value => new Date(value).toISOString()),
  newPassword: createAccountInputSchema.shape.password,
}).strict();

const pagination = listGuestVisitsInputSchema.pick({ page: true, pageSize: true });

export const listAccountsInputSchema = pagination.extend({
  q: z.string().trim().max(200).default(""),
  status: z.enum(["ALL", "ACTIVE", "INACTIVE"]).default("ALL"),
  role: z.enum(RoleCode).optional(),
}).strict();

export const accountDetailInputSchema = pagination.extend({
  userId: accountIdSchema,
}).strict();
