import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { prisma } from "../../../infrastructure/database/prisma/client.js";
import { env } from "../../../shared/config/env.js";
import type { LoginUseCase } from "../../../application/usecases/auth/login-usecase.js";
import type { LicensePolicyService } from "../../../application/services/license-policy-service.js";
import {
  summary,
  permissionForEnrollment,
  updateSecurity,
  verifyOwner,
  type Actor,
} from "../../../application/services/account-center.js";
import {
  assertionOptions,
  registerOptions,
  verifyKey,
} from "../../../application/services/account-passkeys.js";
import { hash, invalid, protect, unavailable } from "../../../application/services/account-factors.js";
import { clearTicket, readTicket, setTicket } from "../utils/factor-cookie.js";
import {
  issueCsrfToken,
  setAccessCookie,
  setRefreshCookie,
  setCsrfCookie,
  clearAuthCookies,
} from "../utils/auth-cookies.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireJsonBody } from "../middlewares/require-json-body.js";
import { requireCsrfProtection } from "../middlewares/csrf-protection.js";
import { authRateLimit } from "../middlewares/auth-rate-limit.js";
import { asyncHandler } from "./async-handler.js";

function actor(req: Request): Actor {
  const a = req.auth;
  if (!a?.sessionId) throw invalid();
  return { userId: a.userId, tenantId: a.tenantId, sessionId: a.sessionId };
}
const context = (req: Request) => ({ ipAddress: req.ip, userAgent: req.headers["user-agent"] });
const sendSession = (res: Response, session: Awaited<ReturnType<LoginUseCase["completeFactor"]>>) => {
  const csrfToken = issueCsrfToken();
  setAccessCookie(res, session.token);
  setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
  setCsrfCookie(res, csrfToken);
  clearTicket(res, "second");
  res.json({
    user: session.user,
    csrfToken,
    refreshExpiresAt: session.refreshExpiresAt,
    mustEnroll: session.mustEnroll,
  });
};
const assertion = z.object({
  id: z.string().min(1).max(1500),
  rawId: z.string().max(1500),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().max(8192),
    authenticatorData: z.string().max(8192),
    signature: z.string().max(2048),
    userHandle: z.string().max(128),
  }),
  clientExtensionResults: z.object({}).passthrough(),
});
const code = z.string().trim().min(6).max(64);
export const accountRoutes = (login: LoginUseCase, license: LicensePolicyService) => {
  const router = Router();
  router.use(rateLimit({ windowMs: 60000, limit: 90, standardHeaders: true, legacyHeaders: false }));
  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "GET") return next();
    if (req.method !== "POST" || req.headers.origin !== new URL(env.APP_URL).origin)
      return next(unavailable());
    requireJsonBody(req, res, next);
  });
  router.post(
    "/factor",
    authRateLimit,
    asyncHandler(async (req, res) => {
      const ticket = readTicket(req, "second");
      const c = await prisma.accountChallenge.findFirst({
        where: { digest: hash(ticket), purpose: "second", expiresAt: { gt: new Date() } },
      });
      if (!c?.userId || !c.tenantId) throw invalid();
      const u = { userId: c.userId, tenantId: c.tenantId };
      const token = code.parse(req.body?.code);
      const session = await protect(u, () =>
        login.completeFactor(u.userId, { method: "CODE", ticket, code: token }, context(req)),
      );
      sendSession(res, session);
    }),
  );
  router.post(
    "/options",
    asyncHandler(async (req, res) => {
      const mode = z.enum(["login", "conditional"]).parse(req.body?.mode);
      const { options, ticket } = await assertionOptions(mode);
      setTicket(res, mode, ticket);
      res.json(options);
    }),
  );
  router.post(
    "/login",
    authRateLimit,
    asyncHandler(async (req, res) => {
      const mode = z.enum(["login", "conditional"]).parse(req.body?.mode);
      const key = await verifyKey(
        readTicket(req, mode),
        mode,
        assertion.parse(req.body?.response) as AuthenticationResponseJSON,
      );
      clearTicket(res, mode);
      sendSession(res, await login.completeFactor(key.userId, { method: "PASSKEY", key }, context(req)));
    }),
  );
  router.use(requireAuth, requireCsrfProtection);
  router.get(
    "/",
    asyncHandler(async (req, res) => res.json(await summary(actor(req)))),
  );
  router.post(
    "/verify/options",
    asyncHandler(async (req, res) => {
      const { options, ticket } = await assertionOptions("verify", actor(req));
      setTicket(res, "verify", ticket);
      res.json(options);
    }),
  );
  router.post(
    "/verify",
    authRateLimit,
    asyncHandler(async (req, res) => {
      const u = actor(req);
      if (req.body?.response) {
        const key = await verifyKey(
          readTicket(req, "verify"),
          "verify",
          assertion.parse(req.body.response) as AuthenticationResponseJSON,
          u,
        );
        clearTicket(res, "verify");
        await verifyOwner(u, { key });
      } else {
        await verifyOwner(
          u,
          z
            .object({ password: z.string().min(1).max(256), code: code.optional() })
            .strict()
            .parse(req.body),
        );
      }
      res.json({ verified: true });
    }),
  );
  router.post(
    "/passkey/options",
    authRateLimit,
    asyncHandler(async (req, res) => {
      const u = actor(req);
      const { options, ticket } = await registerOptions(u, await permissionForEnrollment(u));
      setTicket(res, "register", ticket);
      res.json(options);
    }),
  );
  for (const op of [
    "passkey/register",
    "passkey/remove",
    "totp/start",
    "totp/finish",
    "totp/renew",
    "totp/disable",
    "sessions/others",
    "sessions/report",
    "sessions/revoke",
    "events/read",
    "alerts",
    "policy",
    "revoke-company",
  ]) {
    router.post(
      "/" + op,
      authRateLimit,
      asyncHandler(async (req, res) => {
        const u = actor(req);
        if (["policy", "revoke-company"].includes(op) && (await license.evaluateAccess(u.tenantId)).blocked)
          throw unavailable();
        const scope = op === "passkey/register" ? "register" : op === "totp/finish" ? "setup" : null;
        const result = await updateSecurity(u, op, req.body, scope ? readTicket(req, scope) : undefined);
        if (scope) clearTicket(res, scope);
        if ("token" in result && result.token) {
          setTicket(res, "setup", result.token);
          return res.json({ secret: result.secret, uri: result.uri });
        }
        if ("logout" in result && result.logout) clearAuthCookies(res);
        res.json(result);
      }),
    );
  }
  return router;
};
