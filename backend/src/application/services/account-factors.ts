import { mayEnroll } from "./account-rollout.js";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { TOTP, Secret } from "otpauth";
import { type AccountSecurity, type Prisma, type RoleKey } from "@prisma/client";
import { prisma } from "../../infrastructure/database/prisma/client.js";
import { AppError } from "../../shared/errors/app-error.js";
import { env } from "../../shared/config/env.js";

export type DB = Prisma.TransactionClient;
export type Owner = { userId: string; tenantId: string };
export const owner = (a: Owner): Owner => ({ userId: a.userId, tenantId: a.tenantId });
export const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
export const random = () => randomBytes(32).toString("base64url");
export const stamp = (value: string) =>
  createHmac("sha256", env.JWT_SECRET)
    .update("account-security-v1:" + value)
    .digest("base64url");
export const invalid = () => new AppError("Verifica non riuscita o scaduta. Riprova.", 400, "FACTOR_INVALID");
export const recentError = () =>
  new AppError("Conferma la tua identità in Sicurezza.", 403, "RECENT_REQUIRED");
export const unavailable = () =>
  new AppError("Metodo non disponibile. Contatta l’amministratore.", 403, "FACTOR_UNAVAILABLE");
export const cfg = {
  requiredRoles: [] as RoleKey[],
  strongAdmin: false,
  allowKeys: true,
  maxMinutes: 0,
  idleMinutes: 0,
  revision: 0,
};
export const policy = async (tx: DB, tenantId: string) =>
  (await tx.accountPolicy.findUnique({ where: { tenantId } })) ?? cfg;
export type Rules = Awaited<ReturnType<typeof policy>>;
export const strength = (p: Rules, roles: string[]) =>
  p.strongAdmin && roles.includes("ADMIN") ? 2 : p.requiredRoles.some((role) => roles.includes(role)) ? 1 : 0;
export const enough = (grade: number, method: string) =>
  grade === 0 || method === "PASSKEY" || (grade === 1 && ["TOTP", "RECOVERY"].includes(method));
export const expired = (p: Rules, session: { authenticatedAt: Date; lastSeenAt: Date }) =>
  (p.maxMinutes > 0 && Date.now() - session.authenticatedAt.getTime() >= p.maxMinutes * 60000) ||
  (p.idleMinutes > 0 && Date.now() - session.lastSeenAt.getTime() >= p.idleMinutes * 60000);

const key = () => {
  const b = Buffer.from(process.env.ACCOUNT_TOTP_KEY ?? "", "base64");
  if (
    b.length !== 32 ||
    b.toString("base64") !== process.env.ACCOUNT_TOTP_KEY ||
    process.env.ACCOUNT_TOTP_KEY === env.JWT_SECRET
  )
    throw new AppError("Configurazione TOTP incompleta", 503, "TOTP_CONFIG");
  return b;
};
const aad = (u: Owner) => Buffer.from(JSON.stringify(["Fleetum", "TOTP", 1, u.tenantId, u.userId]));
export function encrypt(u: Owner, secret: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv, { authTagLength: 16 });
  cipher.setAAD(aad(u));
  return Buffer.concat([iv, cipher.update(secret, "utf8"), cipher.final(), cipher.getAuthTag()]).toString(
    "base64",
  );
}
export function decrypt(u: Owner, encrypted: string) {
  const bytes = Buffer.from(encrypted, "base64"),
    decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(aad(u));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8");
}
export function generator(label: string, secret = new Secret({ size: 20 }).base32) {
  return new TOTP({
    issuer: "Fleetum",
    label,
    secret: Secret.fromBase32(secret),
    algorithm: "SHA1",
    digits: 6,
    period: 30,
  });
}
export function acceptedStep(
  u: Owner,
  encrypted: string,
  code: string,
  last: bigint | null,
  now = Date.now(),
) {
  if (!/^\d{6}$/.test(code)) throw invalid();
  const delta = generator("Fleetum", decrypt(u, encrypted)).validate({
    token: code,
    window: 1,
    timestamp: now,
  });
  if (delta === null) throw invalid();
  const step = BigInt(Math.floor(now / 30000) + delta);
  if (last !== null && step <= last) throw invalid();
  return step;
}
export function recoverySet() {
  const codes = Array.from({ length: 8 }, () => randomBytes(16).toString("hex").match(/.{4}/g)!.join("-"));
  return { codes, hashes: codes.map((c) => hash(c.replaceAll("-", ""))) };
}
export function canAttempt(row: AccountSecurity | null) {
  if (row?.blockedUntil && row.blockedUntil.getTime() > Date.now())
    throw new AppError("Troppi tentativi. Attendi prima di riprovare.", 429, "FACTOR_COOLDOWN");
}
export async function consumeCode(tx: DB, row: AccountSecurity, code: string) {
  canAttempt(row);
  if (!row.encrypted) throw invalid();
  const where = { ...owner(row), version: row.version };
  const reset = { failures: 0, blockedUntil: null };
  if (/^\d{6}$/.test(code)) {
    const lastStep = acceptedStep(row, row.encrypted, code, row.lastStep);
    if (
      (
        await tx.accountSecurity.updateMany({
          where: { ...where, lastStep: row.lastStep },
          data: { lastStep, ...reset },
        })
      ).count !== 1
    )
      throw invalid();
    return "TOTP" as const;
  }
  const normalized = code.replace(/[\s-]/g, "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(normalized)) throw invalid();
  const digest = hash(normalized);
  const remaining = row.recovery.filter((v) => !timingSafeEqual(Buffer.from(v), Buffer.from(digest)));
  if (remaining.length !== row.recovery.length - 1) throw invalid();
  if (
    (
      await tx.accountSecurity.updateMany({
        where: { ...where, recovery: { has: digest } },
        data: { recovery: remaining, ...reset },
      })
    ).count !== 1
  )
    throw invalid();
  await notify(tx, row, "Codice di recupero utilizzato");
  return "RECOVERY" as const;
}
export async function notify(tx: DB, u: Owner, kind: string, method?: string, send = true) {
  const event = await tx.accountEvent.create({ data: { ...owner(u), kind, method } });
  if (!send || !mayEnroll(u) || env.EMAIL_PROVIDER === "disabled") return;
  const target = await tx.user.findFirst({
    where: { id: u.userId, tenantId: u.tenantId, deletedAt: null },
    select: { email: true, protection: { select: { emailAlerts: true } } },
  });
  if (!target || target.protection?.emailAlerts === false) return;
  await tx.emailQueue.create({
    data: {
      type: "ACCOUNT_SECURITY",
      tenantId: u.tenantId,
      recipient: target.email,
      deduplicationKey: "security:" + event.id,
      subject: "Fleetum · " + kind,
      body:
        kind +
        ". Se non riconosci questa attività, apri Fleetum e verifica Profilo → Sicurezza. Non condividere codici o password.",
    },
  });
}
export async function failure(u: Owner) {
  await prisma.$transaction(async (tx) => {
    const row = await tx.accountSecurity.upsert({
      where: { userId: u.userId },
      create: { ...owner(u), failures: 1 },
      update: { failures: { increment: 1 } },
    });
    if (row.failures >= 3) {
      await tx.accountSecurity.update({
        where: { userId: u.userId },
        data: {
          blockedUntil: new Date(Date.now() + Math.min(900000, 2000 * 2 ** Math.min(9, row.failures - 3))),
        },
      });
      if (row.failures === 3 || row.failures === 10)
        await notify(tx, u, "Tentativi di verifica non riusciti");
    }
  });
}
export async function protect<T>(u: Owner, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError && e.code === "FACTOR_INVALID") await failure(u);
    throw e;
  }
}

export async function challenge(
  purpose: string,
  payload: string,
  scope?: Owner & { sessionId?: string },
  db: DB = prisma,
) {
  const id = random();
  await db.accountChallenge.create({
    data: {
      purpose,
      digest: hash(id),
      payload,
      ...(scope ? { ...owner(scope), sessionId: scope.sessionId } : {}),
      expiresAt: new Date(Date.now() + 300000),
    },
  });
  return id;
}
export async function take(id: string, purpose: string, db: DB = prisma) {
  const digest = hash(id);
  const record = await db.accountChallenge.findFirst({
    where: { digest, purpose, expiresAt: { gt: new Date() } },
  });
  if (
    !record ||
    (await db.accountChallenge.deleteMany({ where: { digest, purpose, expiresAt: { gt: new Date() } } }))
      .count !== 1
  )
    throw invalid();
  return record;
}
export async function changed(tx: DB, u: Owner, kind: string) {
  await tx.accountSecurity.upsert({
    where: { userId: u.userId },
    create: { ...owner(u), credentialsAt: new Date(), version: 1 },
    update: { credentialsAt: new Date(), version: { increment: 1 } },
  });
  await tx.accountChallenge.deleteMany({ where: owner(u) });
  await notify(tx, u, kind);
}
export async function pruneAccountEvents() {
  await prisma.accountChallenge.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  await prisma.accountEvent.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 90 * 86400000) } },
  });
}
