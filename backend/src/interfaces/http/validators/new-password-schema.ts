import { z } from "zod";
import { fitsBcrypt, bcryptLengthMessage } from "../../../shared/security/new-password.js";

export const newTenantPasswordSchema = z
  .string()
  .min(8)
  .regex(/[A-Z]/, "La password deve contenere almeno una maiuscola")
  .regex(/[0-9]/, "La password deve contenere almeno un numero")
  .regex(/[^A-Za-z0-9]/, "La password deve contenere almeno un carattere speciale")
  .refine(fitsBcrypt, bcryptLengthMessage);

export const newPlatformPasswordSchema = z.string().min(16).refine(fitsBcrypt, bcryptLengthMessage);
