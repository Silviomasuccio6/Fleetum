import type { RefreshSession } from "@prisma/client";
import { AppError } from "../../shared/errors/app-error.js";
import {
  challenge,
  consumeCode,
  enough,
  expired,
  invalid,
  notify,
  owner,
  policy,
  strength,
  take,
  unavailable,
  type DB,
  type Owner,
} from "./account-factors.js";
import { commitKey, credentialFingerprint, type KeyUse } from "./account-passkeys.js";

export type Proof =
  | { method: "PASSKEY"; key: KeyUse }
  | { method: "CODE"; ticket: string; code: string }
  | { method: "SOCIAL" | "PASSWORD" };
export class SecondStep extends Error {
  constructor(public readonly ticket: string) {
    super("Completa la verifica");
  }
}
export const roleSelection = { select: { role: { select: { key: true } } } } as const;
export type WithRoles = { roles: { role: { key: string } }[] };
export const keysOf = (user: WithRoles) => user.roles.map((r) => r.role.key);
export async function beginAccess(
  tx: DB,
  u: Owner,
  user: WithRoles & { passwordHash: string },
  proof: Proof,
) {
  const who = owner(u),
    rules = await policy(tx, u.tenantId),
    required = strength(rules, keysOf(user));
  const account = await tx.accountSecurity.findUnique({ where: { userId: u.userId } });
  if (proof.method === "PASSKEY") {
    await commitKey(tx, u, proof.key);
    return { method: "PASSKEY", credentialId: proof.key.id };
  }
  if (proof.method === "CODE") {
    const c = await take(proof.ticket, "second", tx);
    if (
      !account?.encrypted ||
      c.userId !== who.userId ||
      c.tenantId !== who.tenantId ||
      c.payload !== credentialFingerprint(user.passwordHash, account.version)
    )
      throw invalid();
    const method = await consumeCode(tx, account, proof.code);
    if (required === 2) return { method: "ENROLL" };
    return { method };
  }
  if (required === 2 || (required === 1 && !account?.encrypted)) {
    if (rules.allowKeys && (await tx.accountKey.count({ where: who })) > 0)
      throw new AppError("La tua azienda richiede l’accesso tramite Passkey.", 403, "PASSKEY_REQUIRED");
    // A new employee may enroll only. The session guard denies all business routes.
    if (!account?.encrypted) return { method: "ENROLL" };
  }
  if (account?.encrypted) {
    return new SecondStep(
      await challenge("second", credentialFingerprint(user.passwordHash, account.version), who, tx),
    );
  }
  return { method: proof.method };
}

export async function trackAccess(tx: DB, session: RefreshSession) {
  // A fresh login always generates an alert. Refresh rotation never does.
  await notify(tx, session, "Nuovo accesso al gestionale", session.method);
}
export function assertSession(
  session: Pick<RefreshSession, "method" | "authenticatedAt" | "lastSeenAt">,
  rules: Awaited<ReturnType<typeof policy>>,
  roles: string[],
) {
  if (
    (session.method === "ENROLL" && Date.now() - session.authenticatedAt.getTime() > 600000) ||
    expired(rules, session) ||
    (session.method === "PASSKEY" && !rules.allowKeys) ||
    (session.method !== "ENROLL" && !enough(strength(rules, roles), session.method))
  )
    throw new AppError("Sessione terminata. Accedi nuovamente.", 401, "UNAUTHORIZED");
}
