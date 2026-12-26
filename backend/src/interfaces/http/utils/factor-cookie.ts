import type { Request, Response } from "express";
import { env } from "../../../shared/config/env.js";
import { getCookieValue } from "./auth-cookies.js";
import { invalid } from "../../../application/services/account-factors.js";
const cookie = (mode: string) => (env.NODE_ENV === "production" ? "__Host-" : "") + "fleetum_" + mode;
const options = {
  path: "/",
  sameSite: "lax" as const,
  secure: env.NODE_ENV === "production",
  httpOnly: true,
};
export function setTicket(res: Response, mode: string, value: string) {
  res.cookie(cookie(mode), value, { ...options, maxAge: 300000 });
}
export const saveSecond = (res: Response, ticket: string) => setTicket(res, "second", ticket);
export function readTicket(req: Request, mode: string) {
  const value = getCookieValue(req, cookie(mode));
  if (!value || !/^[a-zA-Z0-9_-]{43}$/.test(value)) throw invalid();
  return value;
}
export function clearTicket(res: Response, mode: string) {
  res.clearCookie(cookie(mode), options);
}
