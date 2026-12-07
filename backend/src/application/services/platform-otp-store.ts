import { timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../infrastructure/database/prisma/client.js";

type Challenge = { key: string; codeHash: string; expiresAt: Date };
export type OtpResult = "accepted" | "expired" | "locked" | "invalid";
const MAX_ATTEMPTS = 5;

function otpOperations(tx: Prisma.TransactionClient) {
  return {
    credential: (email: string) => tx.platformAdminCredential.findUnique({
      where: { email }, select: { passwordHash: true, passwordChangedAt: true }
    }),

    async putChallenge(challenge: Challenge) {
      await tx.platformOtpChallenge.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      await tx.platformOtpChallenge.upsert({
        where: { key: challenge.key }, create: challenge,
        update: { codeHash: challenge.codeHash, expiresAt: challenge.expiresAt, attempts: 0 }
      });
    },

    async consume(key: string, hash: string): Promise<OtpResult> {
      const row = await tx.platformOtpChallenge.findUnique({ where: { key } });
      if (!row || row.expiresAt <= new Date()) return "expired";
      if (row.attempts >= MAX_ATTEMPTS) {
        await tx.platformOtpChallenge.delete({ where: { id: row.id } });
        return "locked";
      }
      const actual = Buffer.from(hash);
      const expected = Buffer.from(row.codeHash);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        await tx.platformOtpChallenge.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
        return "invalid";
      }
      const result = await tx.platformOtpChallenge.deleteMany({ where: {
        id: row.id, codeHash: hash, attempts: { lt: MAX_ATTEMPTS }, expiresAt: { gt: new Date() }
      } });
      return result.count === 1 ? "accepted" : "expired";
    },

    async replaceCredential(email: string, passwordHash: string, ipHash: string | null) {
      const previous = await tx.platformAdminCredential.findUnique({ where: { email }, select: { passwordChangedAt: true } });
      const now = new Date(Math.max(Date.now(), (previous?.passwordChangedAt.getTime() ?? 0) + 1));
      const data = { passwordHash, lastResetAt: now, passwordChangedAt: now };
      await tx.platformAdminCredential.upsert({ where: { email }, create: { email, ...data }, update: data });
      // Reset-token keys predate account-scoped identifiers. They belong to the single Platform administrator.
      await tx.platformOtpChallenge.deleteMany({ where: { OR: [
        { key: { in: [`login:${email}`, `password-reset:${email}`] } },
        { key: { startsWith: "password-reset-token:" } }
      ] } });
      await tx.platformTrustedDevice.updateMany({ where: { revokedAt: null }, data: { revokedAt: now } });
      await tx.platformSecurityEvent.create({ data: {
        action: "PLATFORM_TRUSTED_DEVICES_REVOKED_AFTER_PASSWORD_RESET", actor: email, ipHash,
        details: { reason: "password-reset" }
      } });
    },

    async trustDevice(device: { deviceId: string; tokenHash: string; label: string; userAgentHash: string; lastIpHash: string; expiresAt: Date }, email: string) {
      await tx.platformTrustedDevice.create({ data: device });
      await tx.platformSecurityEvent.create({ data: {
        action: "PLATFORM_TRUSTED_DEVICE_CREATED", actor: email, ipHash: device.lastIpHash,
        userAgentHash: device.userAgentHash, details: { label: device.label, expiresAt: device.expiresAt.toISOString() }
      } });
    }
  };
}

export async function withPlatformOtpTransaction<T>(work: (ops: ReturnType<typeof otpOperations>) => Promise<T>): Promise<T> {
  return prisma.$transaction(async tx => {
    // All credential and challenge writers for the single Platform identity share this lock,
    // including the initial bootstrap when there is no credential row to lock yet.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('fleetum:platform:credential-and-otp', 0))::text AS lock`;
    return work(otpOperations(tx));
  }, { isolationLevel: "ReadCommitted" });
}
