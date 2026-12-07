import { AppError } from "../errors/app-error.js";

export const bcryptLengthMessage = "La nuova password può occupare al massimo 72 byte UTF-8.";

export const fitsBcrypt = (password: string) => Buffer.byteLength(password, "utf8") <= 72;

export function assertNewPasswordLength(password: string) {
  if (!fitsBcrypt(password)) throw new AppError(bcryptLengthMessage, 400, "VALIDATION_ERROR");
}
