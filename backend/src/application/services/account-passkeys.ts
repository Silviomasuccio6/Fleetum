import { mayEnrollPasskey } from "./account-rollout.js";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { prisma } from "../../infrastructure/database/prisma/client.js";
import { env } from "../../shared/config/env.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  challenge,
  hash,
  invalid,
  take,
  owner,
  stamp,
  policy,
  unavailable,
  changed,
  type Owner,
  type DB,
} from "./account-factors.js";

const rp = () => {
  const url = new URL(env.APP_URL);
  const local = url.hostname === "localhost";
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (!local && url.protocol !== "https:") ||
    (env.NODE_ENV === "production" && (local || url.protocol !== "https:"))
  )
    throw unavailable();
  return { rpID: url.hostname, origin: url.origin };
};
const handle = (u: Owner) => hash(JSON.stringify(["Fleetum", u.tenantId, u.userId]));
type Actor = Owner & { sessionId: string };
export type KeyUse = Owner & { id: string; counter: bigint; next: bigint; publicKey: Uint8Array };
export async function registerOptions(actor: Actor, email: string) {
  const { rpID } = rp();
  const keys = await prisma.accountKey.findMany({ where: owner(actor), select: { id: true } });
  if (!mayEnrollPasskey(actor) || keys.length >= 12 || !(await policy(prisma, actor.tenantId)).allowKeys)
    throw unavailable();
  const options = await generateRegistrationOptions({
    rpID,
    rpName: "Fleetum",
    userID: new Uint8Array(Buffer.from(handle(actor), "base64url")),
    userName: email,
    userDisplayName: email,
    attestationType: "none",
    timeout: 120000,
    excludeCredentials: keys,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  return { options, ticket: await challenge("register", options.challenge, actor) };
}
export async function registerKey(
  tx: DB,
  actor: Actor,
  ticket: string,
  name: string,
  response: RegistrationResponseJSON,
) {
  const c = await take(ticket, "register", tx);
  if (c.sessionId !== actor.sessionId || c.userId !== actor.userId || c.tenantId !== actor.tenantId)
    throw invalid();
  const { rpID, origin } = rp();
  if (
    !mayEnrollPasskey(actor) ||
    !(await policy(tx, actor.tenantId)).allowKeys ||
    (await tx.accountKey.count({ where: owner(actor) })) >= 12
  )
    throw unavailable();
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: c.payload,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    requireUserPresence: true,
  }).catch(() => {
    throw invalid();
  });
  if (!result.verified || !result.registrationInfo.userVerified) throw invalid();
  const k = result.registrationInfo.credential;
  if (response.id !== k.id || response.rawId !== k.id) throw invalid();
  await tx.accountKey.create({
    data: {
      ...owner(actor),
      id: k.id,
      name,
      publicKey: Buffer.from(k.publicKey),
      counter: BigInt(k.counter),
      transports: (k.transports ?? [])
        .filter((v) => ["usb", "nfc", "ble", "internal", "hybrid", "smart-card"].includes(v))
        .slice(0, 8),
    },
  });
  await changed(tx, actor, "Passkey registrata");
}
export async function assertionOptions(mode: "login" | "conditional" | "verify", actor?: Actor) {
  const { rpID } = rp();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    timeout: 120000,
  });
  return { options, ticket: await challenge(mode, options.challenge, actor) };
}
export async function verifyKey(
  ticket: string,
  mode: "login" | "conditional" | "verify",
  response: AuthenticationResponseJSON,
  actor?: Actor,
): Promise<KeyUse> {
  const c = await take(ticket, mode);
  if (
    mode === "verify" &&
    (!actor || actor.sessionId !== c.sessionId || actor.userId !== c.userId || actor.tenantId !== c.tenantId)
  )
    throw invalid();
  const { rpID, origin } = rp();
  if (
    !response?.id ||
    typeof response.id !== "string" ||
    response.id.length > 1500 ||
    response.id !== response.rawId
  )
    throw invalid();
  const k = await prisma.accountKey.findUnique({ where: { id: response.id } });
  if (
    !k ||
    (actor && (k.userId !== actor.userId || k.tenantId !== actor.tenantId)) ||
    response.response?.userHandle !== handle(k)
  )
    throw invalid();
  const v = await verifyAuthenticationResponse({
    response,
    expectedOrigin: origin,
    expectedRPID: rpID,
    expectedChallenge: c.payload,
    requireUserVerification: true,
    credential: { id: k.id, publicKey: new Uint8Array(k.publicKey), counter: Number(k.counter) },
  }).catch(() => {
    throw invalid();
  });
  if (!v.verified || !v.authenticationInfo.userVerified || v.authenticationInfo.credentialID !== k.id)
    throw invalid();
  return {
    ...owner(k),
    id: k.id,
    counter: k.counter,
    next: BigInt(v.authenticationInfo.newCounter),
    publicKey: k.publicKey,
  };
}
export async function commitKey(tx: DB, u: Owner, k: KeyUse) {
  if (k.userId !== u.userId || k.tenantId !== u.tenantId || !(await policy(tx, u.tenantId)).allowKeys)
    throw invalid();
  const result = await tx.accountKey.updateMany({
    where: { ...owner(u), id: k.id, counter: k.counter, publicKey: Buffer.from(k.publicKey) },
    data: { lastUsedAt: new Date(), counter: k.next },
  });
  if (result.count !== 1) throw invalid();
}
export async function removeKey(tx: DB, u: Owner, id: string, required: number) {
  const selector = owner(u);
  const key = await tx.accountKey.findFirst({ where: { ...selector, id } });
  if (!key) throw invalid();
  const remaining = await tx.accountKey.count({ where: selector });
  const account = await tx.accountSecurity.findUnique({ where: { userId: u.userId } });
  if ((required === 2 && remaining <= 2) || (remaining === 1 && !account?.encrypted))
    throw new AppError(
      "Prima aggiungi un’altra Passkey o configura un metodo alternativo consentito.",
      409,
      "LAST_FACTOR",
    );
  await tx.accountKey.delete({ where: { id } });
  await tx.refreshSession.updateMany({
    where: { ...selector, credentialId: id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await changed(tx, u, "Passkey rimossa");
}
export const credentialFingerprint = (passwordHash: string, v: number) =>
  stamp(JSON.stringify([passwordHash, v]));
