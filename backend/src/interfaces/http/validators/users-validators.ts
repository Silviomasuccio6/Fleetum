import { z } from "zod";
import { newTenantPasswordSchema } from "./new-password-schema.js";

export const createUserSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  password: newTenantPasswordSchema,
  roleKey: z.enum(["ADMIN", "MANAGER", "OPERATOR", "VIEWER"]).default("OPERATOR")
});

export const inviteUserSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  roleKey: z.enum(["ADMIN", "MANAGER", "OPERATOR", "VIEWER"]).default("OPERATOR")
});

export const updateUserSchema = z.object({
  firstName: z.string().min(2).optional(),
  lastName: z.string().min(2).optional(),
  status: z.enum(["ACTIVE", "INVITED", "SUSPENDED"]).optional()
});

export const updateUserRoleSchema = z.object({
  roleKey: z.enum(["ADMIN", "MANAGER", "OPERATOR", "VIEWER"])
});
