import { mayEnroll, mayEnrollPasskey, localTrial } from "./account-rollout.js";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../../infrastructure/database/prisma/client.js";
import { lockUserForAuthMutation } from "../../infrastructure/database/prisma/auth-user-lock.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  acceptedStep,
  canAttempt,
  changed,
  challenge,
  consumeCode,
  encrypt,
  expired,
  generator,
  invalid,
  notify,
  owner,
  policy,
  protect,
  recentError,
  recoverySet,
  strength,
  take,
  unavailable,
  type DB,
  type Owner,
} from "./account-factors.js";
import { commitKey, registerKey, removeKey, type KeyUse } from "./account-passkeys.js";
import { keysOf, roleSelection } from "./account-access.js";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";

export type Actor = Owner & { sessionId: string };
const ruleData = z
  .object({
    revision: z.number().int().nonnegative(),
    requiredRoles: z.array(z.enum(["ADMIN", "MANAGER", "OPERATOR", "VIEWER"])).max(4),
    strongAdmin: z.boolean(),
    allowKeys: z.boolean(),
    maxMinutes: z.number().int().min(15).max(43200).or(z.literal(0)),
    idleMinutes: z.number().int().min(5).max(1440).or(z.literal(0)),
  })
  .strict();
const guarded = async (tx: DB, u: Actor, mutation = false) => {
  if (!(await lockUserForAuthMutation(tx, u.userId))) throw invalid();
  // Same lock order as session issuance. Serialize changes in company requirements
  // with factor changes, concurrent logins and revocation of the entire company.
  if (mutation) {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM "Tenant" WHERE id = ${u.tenantId} AND "isActive" AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
    if (rows.length !== 1) throw invalid();
  }
  const who = owner(u);
  const session = await tx.refreshSession.findFirst({
    where: {
      ...who,
      id: u.sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: {
        is: { deletedAt: null, status: "ACTIVE", tenant: { is: { isActive: true, deletedAt: null } } },
      },
    },
    include: {
      user: { select: { email: true, passwordHash: true, roles: roleSelection, protection: true } },
    },
  });
  const rules = await policy(tx, u.tenantId);
  if (!session || expired(rules, session)) throw invalid();
  const roles = keysOf(session.user);
  const state = session.user.protection;
  return { session, rules, roles, state, who, required: strength(rules, roles) };
};
const recent = (dt: Date | null) => Boolean(dt && Date.now() - dt.getTime() < 300000);
function describe(raw: string | null) {
  const ua = (raw ?? "").toLowerCase();
  const os = /android/.test(ua)
    ? "Android"
    : /iphone|ipad/.test(ua)
      ? "iOS"
      : /windows/.test(ua)
        ? "Windows"
        : /mac os/.test(ua)
          ? "macOS"
          : /linux/.test(ua)
            ? "Linux"
            : "Sistema sconosciuto";
  const browser = /edg[eai]*\//.test(ua)
    ? "Edge"
    : /firefox|fxios/.test(ua)
      ? "Firefox"
      : /chrome|crios/.test(ua)
        ? "Chrome"
        : /safari/.test(ua)
          ? "Safari"
          : "Browser sconosciuto";
  const type = /ipad|tablet/.test(ua) ? "Tablet" : /mobile|iphone/.test(ua) ? "Telefono" : "Computer";
  return { type, os, browser };
}
export async function summary(u: Actor) {
  return prisma.$transaction(async (tx) => {
    const { who, session, rules, state, roles, required } = await guarded(tx, u);
    const keys = await tx.accountKey.findMany({
      where: who,
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: "desc" },
    });
    const enrollment = session.method === "ENROLL";
    const sessions = enrollment
      ? []
      : await tx.refreshSession.findMany({
          where: { ...who, revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, method: true, authenticatedAt: true, lastSeenAt: true, userAgent: true },
          orderBy: { lastSeenAt: "desc" },
        });
    const events = enrollment
      ? []
      : await tx.accountEvent.findMany({
          where: who,
          select: { id: true, createdAt: true, method: true, kind: true, readAt: true },
          orderBy: { createdAt: "desc" },
          take: 60,
        });
    return {
      totp: Boolean(state?.encrypted),
      remaining: state?.recovery.length ?? 0,
      credentialsAt: state?.credentialsAt ?? null,
      emailAlerts: state?.emailAlerts ?? true,
      keys,
      events,
      enrollment,
      required,
      method: session.method,
      sessions: sessions
        .filter((s) => !expired(rules, s))
        .map(({ userAgent, ...s }) => ({ ...s, ...describe(userAgent), current: s.id === u.sessionId })),
      canEnroll: mayEnroll(u),
      canEnrollPasskey: mayEnrollPasskey(u) && rules.allowKeys,
      admin: localTrial() && roles.includes("ADMIN"),
      rules: {
        revision: rules.revision,
        allowKeys: rules.allowKeys,
        requiredRoles: rules.requiredRoles,
        strongAdmin: rules.strongAdmin,
        idleMinutes: rules.idleMinutes,
        maxMinutes: rules.maxMinutes,
      },
      verified: recent(session.verifiedAt),
    };
  });
}
export async function verifyOwner(u: Actor, input: { key: KeyUse } | { password: string; code?: string }) {
  await protect(u, async () => {
    // Costly bcrypt verification runs outside the transaction. Check the same
    // password hash again under the account lock before accepting the proof.
    let checkedHash: string | undefined;
    if ("password" in input) {
      const current = await prisma.user.findFirst({
        where: { id: u.userId, tenantId: u.tenantId, status: "ACTIVE", deletedAt: null },
        select: { passwordHash: true, protection: true },
      });
      if (!current) throw invalid();
      canAttempt(current.protection);
      if (!(await bcrypt.compare(input.password, current.passwordHash))) throw invalid();
      checkedHash = current.passwordHash;
    }
    await prisma.$transaction(async (tx) => {
      const { state, session, required } = await guarded(tx, u);
      if ("key" in input) {
        await commitKey(tx, u, input.key);
      } else {
        canAttempt(state);
        if (checkedHash !== session.user.passwordHash) throw invalid();
        if (required === 2 && session.method !== "ENROLL") throw unavailable();
        if (state?.encrypted) await consumeCode(tx, state, input.code ?? "");
        else if (required && session.method !== "ENROLL") throw unavailable();
      }
      await tx.accountSecurity.updateMany({ where: owner(u), data: { failures: 0, blockedUntil: null } });
      await tx.refreshSession.update({ where: { id: session.id }, data: { verifiedAt: new Date() } });
    });
  });
}
export async function permissionForEnrollment(u: Actor) {
  if (!mayEnrollPasskey(u)) throw unavailable();
  return prisma.$transaction(async (tx) => {
    const { session, rules } = await guarded(tx, u);
    if (!rules.allowKeys) throw unavailable();
    if (!recent(session.verifiedAt)) throw recentError();
    return session.user.email;
  });
}
export async function updateSecurity(u: Actor, op: string, body: unknown, ticket?: string) {
  // A rollout must never let a single administrator force a tenant-wide policy.
  if (!localTrial() && (op === "policy" || op === "revoke-company")) throw unavailable();
  if (op === "passkey/register" && !mayEnrollPasskey(u)) throw unavailable();
  if (!mayEnroll(u) && ["totp/start", "totp/finish", "alerts"].includes(op))
    throw unavailable();
  return protect(u, () =>
    prisma.$transaction(async (tx) => {
      const { who, state, session, rules, roles, required } = await guarded(tx, u, true);
      const others = { ...who, revokedAt: null, id: { not: session.id } };
      const revoke = async () =>
        tx.refreshSession.updateMany({ where: others, data: { revokedAt: new Date() } });
      if (op === "events/read") {
        await tx.accountEvent.updateMany({ where: { ...who, readAt: null }, data: { readAt: new Date() } });
        return {};
      }
      if (op === "sessions/others" || op === "sessions/revoke" || op === "sessions/report") {
        if (op === "sessions/others") await revoke();
        else {
          const { id } = z.object({ id: z.string().min(1).max(160) }).parse(body);
          const row = await tx.refreshSession.findFirst({ where: { ...who, id } });
          if (!row || row.id === session.id || (row.family && row.family === session.family)) throw invalid();
          const target = row.family ? { family: row.family } : { OR: [{ id }, { family: id }] };
          await tx.refreshSession.updateMany({
            where: { ...who, ...target, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await notify(
          tx,
          u,
          op === "sessions/report"
            ? "Accesso non riconosciuto segnalato"
            : "Disconnessione di altri dispositivi",
          undefined,
          op === "sessions/report",
        );
        return {};
      }
      if (!recent(session.verifiedAt)) throw recentError();
      const invalidateVerification = () =>
        tx.refreshSession.update({ where: { id: session.id }, data: { verifiedAt: null } });
      if (op === "alerts") {
        const { emailAlerts } = z.object({ emailAlerts: z.boolean() }).parse(body);
        await tx.accountSecurity.upsert({
          where: { userId: u.userId },
          create: { ...who, emailAlerts },
          update: { emailAlerts },
        });
        await invalidateVerification();
        await notify(tx, u, "Preferenze di sicurezza aggiornate", undefined, false);
        return {};
      }
      if (op === "passkey/register") {
        const { name, response } = z
          .object({ name: z.string().trim().min(1).max(60), response: z.unknown() })
          .parse(body);
        await registerKey(tx, u, ticket ?? "", name, response as RegistrationResponseJSON);
        await invalidateVerification();
      } else if (op === "passkey/remove") {
        const { id } = z.object({ id: z.string().min(1).max(1500) }).parse(body);
        await removeKey(tx, u, id, required);
        await invalidateVerification();
        return { logout: session.credentialId === id };
      } else if (op === "totp/start") {
        if (state?.encrypted || (required === 2 && session.method === "ENROLL")) throw unavailable();
        const totp = generator(session.user.email);
        const secret = totp.secret.base32;
        await tx.accountChallenge.deleteMany({ where: { ...who, purpose: "setup" } });
        const token = await challenge("setup", encrypt(u, secret), u, tx);
        return { token, secret, uri: totp.toString() };
      } else if (op === "totp/finish" || op === "totp/renew") {
        canAttempt(state);
        const { codes, hashes } = recoverySet();
        if (op === "totp/finish") {
          const c = await take(ticket ?? "", "setup", tx);
          if (
            c.userId !== u.userId ||
            c.tenantId !== u.tenantId ||
            c.sessionId !== u.sessionId ||
            state?.encrypted
          )
            throw invalid();
          const code = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(body).code;
          const data = {
            encrypted: c.payload,
            lastStep: acceptedStep(u, c.payload, code, null),
            recovery: hashes,
            failures: 0,
            blockedUntil: null,
          };
          await tx.accountSecurity.upsert({
            where: { userId: u.userId },
            create: { ...who, ...data },
            update: data,
          });
          await revoke();
          await changed(tx, u, "Autenticazione a due fattori attivata");
          await tx.refreshSession.update({
            where: { id: session.id },
            data: { verifiedAt: null, method: session.method === "PASSKEY" ? "PASSKEY" : "TOTP" },
          });
        } else {
          if (!state?.encrypted) throw invalid();
          await tx.accountSecurity.update({ where: { userId: u.userId }, data: { recovery: hashes } });
          await changed(tx, u, "Nuovi codici di recupero generati");
          await invalidateVerification();
        }
        return { codes, logout: session.method === "ENROLL" };
      } else if (op === "totp/disable") {
        if (
          !state?.encrypted ||
          (required && (!rules.allowKeys || !(await tx.accountKey.count({ where: who }))))
        )
          throw unavailable();
        await tx.accountSecurity.update({
          where: { userId: u.userId },
          data: { lastStep: null, encrypted: null, recovery: [] },
        });
        await changed(tx, u, "Autenticazione tramite app disattivata");
        await revoke();
        await invalidateVerification();
        if (required && session.method !== "PASSKEY") {
          await tx.refreshSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
          return { logout: true };
        }
      } else if (op === "policy" || op === "revoke-company") {
        if (!roles.includes("ADMIN")) throw unavailable();
        if (op === "policy") {
          const { revision, ...data } = ruleData.parse(body);
          if (
            rules.revision !== revision ||
            (data.strongAdmin && !data.allowKeys) ||
            (data.maxMinutes && data.idleMinutes > data.maxMinutes)
          )
            throw invalid();
          const users = await tx.user.findMany({
            where: { tenantId: u.tenantId, deletedAt: null, status: "ACTIVE" },
            select: {
              roles: roleSelection,
              protection: { select: { encrypted: true } },
              _count: { select: { passkeys: true } },
            },
          });
          const missing = users.filter((a) => {
            const grade = strength({ ...rules, ...data }, keysOf(a));
            return grade === 2
              ? a._count.passkeys < 2
              : grade === 1 && !a.protection?.encrypted && (!data.allowKeys || !a._count.passkeys);
          }).length;
          if (missing)
            throw new AppError(
              "Prima completa i metodi richiesti per " +
                missing +
                " utenti attivi. Per gli amministratori protetti servono due Passkey.",
              409,
              "POLICY_NOT_READY",
            );
          if (data.strongAdmin && session.method !== "PASSKEY")
            throw new AppError("Prima accedi tramite Passkey.", 409, "PASSKEY_REQUIRED");
          if (revision === 0) await tx.accountPolicy.create({ data: { ...data, tenantId: u.tenantId } });
          else if (
            (
              await tx.accountPolicy.updateMany({
                where: { tenantId: u.tenantId, revision },
                data: { ...data, revision: { increment: 1 } },
              })
            ).count !== 1
          )
            throw invalid();
        }
        await tx.refreshSession.updateMany({
          where: { tenantId: u.tenantId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.accountChallenge.deleteMany({ where: { tenantId: u.tenantId } });
        await notify(tx, u, op === "policy" ? "Regole aziendali aggiornate" : "Sessioni aziendali revocate");
        return { logout: true };
      } else throw unavailable();
      if (session.method === "ENROLL") {
        await tx.refreshSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
        return { logout: true };
      }
      return {};
    }),
  );
}
