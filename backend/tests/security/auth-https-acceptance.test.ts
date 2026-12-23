import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import https from "node:https";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// Fail before importing application configuration or Prisma. These acceptance
// tests belong only to the existing temporary PostgreSQL verification runner.
assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.RUN_TENANT_ISOLATION_TESTS, "1");
assert.equal(process.env.DOTENV_CONFIG_PATH, "/dev/null");
const database = new URL(process.env.DATABASE_URL ?? "");
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.pathname, "/fleetum_ci");
assert.ok(Number(database.port) > 0);

type Account = { id: string; tenantId: string; email: string; password: string };
let prisma: PrismaClient;
let server: https.Server;
let ca: Buffer;
let baseUrl = "";
let certificateRoot = "";
let admin: Account;
let target: Account;
let other: Account;
let tenantIds: string[] = [];
const runId = randomUUID();
const resetHash = (value: string) => createHash("sha256").update(value).digest("hex");
const newPassword = () => `Synthetic!${randomBytes(16).toString("hex")}9Aa`;

class BrowserSession {
  cookies = new Map<string, string>();
  csrf = "";
  bearer = "";
  clone() {
    const copy = new BrowserSession();
    copy.cookies = new Map(this.cookies);
    copy.csrf = this.csrf;
    copy.bearer = this.bearer;
    return copy;
  }
  async request(route: string, method = "GET", body?: unknown, withCsrf = true, platform = false) {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string | number> = { accept: "application/json", origin: baseUrl,
      "user-agent": "Fleetum synthetic HTTPS acceptance" };
    if (data !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(data);
    }
    if (route === "/public/demo-request") headers["x-idempotency-key"] = randomUUID();
    if (this.bearer) headers.authorization = "Bearer " + this.bearer;
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (withCsrf && this.csrf) headers["x-csrf-token"] = this.csrf;
    const result = await new Promise<{ status: number; body: any; setCookie: string[] }>((resolve, reject) => {
      const req = https.request(`${baseUrl}${platform ? "/platform-api" : "/api"}${route}`, { method, headers, ca, rejectUnauthorized: true }, res => {
        const chunks: Buffer[] = [];
        res.on("data", chunk => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          try {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null,
              setCookie: res.headers["set-cookie"] ?? [] });
          } catch { reject(new Error("HTTPS acceptance response was not JSON")); }
        });
      });
      req.on("error", reject);
      req.setTimeout(10_000, () => req.destroy(new Error("HTTPS acceptance request timed out")));
      req.end(data);
    });
    for (const cookie of result.setCookie) {
      const [entry] = cookie.split(";");
      const separator = entry.indexOf("=");
      const name = entry.slice(0, separator);
      const value = entry.slice(separator + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    if (result.body?.csrfToken) this.csrf = result.body.csrfToken;
    return result;
  }
}

async function login(account: Account, password = account.password) {
  const browser = new BrowserSession();
  const response = await browser.request("/auth/login", "POST", { email: account.email, password });
  assert.equal(response.status, 200, "synthetic login must succeed");
  assert.equal(response.body.user.id, account.id);
  assert.equal(response.body.user.tenantId, account.tenantId);
  assert.ok(browser.csrf, "login issues a CSRF token");
  return { browser, response };
}

async function seedReset(account: Account) {
  const token = randomBytes(32).toString("hex");
  const row = await prisma.passwordResetToken.create({ data: { userId: account.id, tokenHash: resetHash(token),
    expiresAt: new Date(Date.now() + 300_000) } });
  return { token, id: row.id };
}

async function createAccount(tenantId: string, roleId: string, suffix: string): Promise<Account> {
  const password = newPassword();
  const user = await prisma.user.create({ data: { tenantId, email: `${suffix}-${randomUUID()}@example.invalid`,
    firstName: "Synthetic", lastName: "HTTPS acceptance", status: "ACTIVE", isEmailVerified: true,
    passwordHash: await bcrypt.hash(password, 12), roles: { create: { roleId } } } });
  return { id: user.id, tenantId, email: user.email, password };
}

async function cleanupFixtures() {
  if (!prisma || !tenantIds.length) return;
  const users = { tenantId: { in: tenantIds } };
  await prisma.emailQueue.deleteMany({ where: users });
  await prisma.billingEvent.deleteMany({ where: users });
  await prisma.auditLog.deleteMany({ where: users });
  await prisma.privacyAcceptance.deleteMany({ where: users });
  await prisma.passwordResetToken.deleteMany({ where: { user: users } });
  await prisma.invitationToken.deleteMany({ where: { user: users } });
  await prisma.refreshSession.deleteMany({ where: users });
  await prisma.userRole.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  await prisma.tenantSubscription.deleteMany({ where: users });
  await prisma.site.deleteMany({ where: users });
  await prisma.tenantProfile.deleteMany({ where: users });
  await prisma.tenantBranding.deleteMany({ where: users });
  await prisma.tenantLegalSettings.deleteMany({ where: users });
  await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  tenantIds = [];
}

describe("account boundaries through real HTTPS and temporary PostgreSQL", () => {
  before(async () => {
    certificateRoot = await fs.mkdtemp(path.join(os.tmpdir(), "fleetum-auth-https-"));
    await fs.chmod(certificateRoot, 0o700);
    const key = path.join(certificateRoot, "key.pem");
    const cert = path.join(certificateRoot, "cert.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-subj", "/CN=Fleetum synthetic HTTPS", "-addext", "subjectAltName=IP:127.0.0.1",
      "-keyout", key, "-out", cert], { stdio: "ignore" });
    await fs.chmod(key, 0o600);
    ca = await fs.readFile(cert);
    server = https.createServer({ key: await fs.readFile(key), cert: ca });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.APP_URL = baseUrl;
    process.env.BACKEND_PUBLIC_URL = baseUrl;
    process.env.CORS_ORIGIN = baseUrl;
    process.env.PLATFORM_CORS_ORIGIN = baseUrl;
    process.env.PLATFORM_ALLOWED_IPS = "127.0.0.1";
    // The development/test profile permits its synthetic Resend placeholder;
    // disabled is reserved for the strict staging profile. No transport runs.
    process.env.EMAIL_PROVIDER = "resend";
    process.env.DEMO_LEAD_RECIPIENT_EMAIL = "inbox@example.invalid";
    process.env.PRIVACY_RETENTION_CRON_ENABLED = "false";
    process.env.PRIVACY_RETENTION_GLOBAL_ENABLED = "false";
    process.env.BILLING_DUNNING_CRON_ENABLED = "false";
    const localOnly = (input: any) => {
      const host = typeof input === "string" || input instanceof URL ? new URL(input).hostname
        : input?.hostname ?? input?.host ?? "localhost";
      assert.ok(["127.0.0.1", "localhost", "::1", "[::1]"].includes(String(host)), "external provider HTTP is blocked");
    };
    for (const transport of [http, https]) {
      const original = transport.request;
      transport.request = ((...args: any[]) => {
        localOnly(args[0]);
        if (args[1] && typeof args[1] === "object") localOnly(args[1]);
        return Reflect.apply(original, transport, args);
      }) as typeof transport.request;
      // Node's get implementation can call its internal request function
      // directly. Guard both exports rather than assuming it uses the wrapper.
      const originalGet = transport.get;
      transport.get = ((...args: any[]) => {
        localOnly(args[0]);
        if (args[1] && typeof args[1] === "object") localOnly(args[1]);
        return Reflect.apply(originalGet, transport, args);
      }) as typeof transport.get;
    }
    syncBuiltinESMExports();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      localOnly(input instanceof Request ? input.url : input);
      return originalFetch(input, { ...init, redirect: "error" });
    };
    const { emailSender } = await import("../../src/infrastructure/email/email-sender.js");
    emailSender.send = async () => ({ provider: "resend", id: `synthetic-${randomUUID()}` });
    const app = await import("../../src/app.js");
    prisma = (await import("../../src/infrastructure/database/prisma/client.js")).prisma;
    await prisma.$connect();
    const tenantApp = app.createApp();
    const platformApp = app.createPlatformApp();
    server.on("request", (req, res) =>
      (req.url?.startsWith("/platform-api/") ? platformApp : tenantApp)(req, res));
  });

  beforeEach(async () => {
    const role = await prisma.role.upsert({ where: { key: "ADMIN" }, update: {}, create: { key: "ADMIN", name: "ADMIN" } });
    await prisma.role.upsert({ where: { key: "VIEWER" }, update: {}, create: { key: "VIEWER", name: "VIEWER" } });
    const tenants = await Promise.all(["A", "B"].map(label => prisma.tenant.create({ data: { name: `HTTPS ${runId} ${label}` } })));
    tenantIds = tenants.map(t => t.id);
    for (const tenantId of tenantIds) await prisma.tenantSubscription.create({ data: {
      tenantId, provider: "test", plan: "ENTERPRISE", status: "ACTIVE", seats: 10, billingCycle: "monthly" } });
    admin = await createAccount(tenantIds[0], role.id, "owner");
    target = await createAccount(tenantIds[0], role.id, "target");
    other = await createAccount(tenantIds[1], role.id, "other-tenant");
  });

  afterEach(cleanupFixtures);
  after(async () => {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
    await cleanupFixtures();
    if (prisma) await prisma.$disconnect();
    if (certificateRoot) await fs.rm(certificateRoot, { recursive: true, force: true });
  });

  it("counts successful demo submissions without visit, device or contact attributes", async () => {
    const browser = new BrowserSession();
    const before = await prisma.websiteEvent.findMany({
      where: { eventType: "DEMO_FORM_SUBMIT" }, select: { id: true }
    });
    const data = {
      eventType: "DEMO_FORM_SUBMIT", path: "/demo?reference=synthetic",
      visitorId: "test-visitor", sessionId: "test-session", utmCampaign: "test",
      referrer: "https://example.invalid/", metadata: { leadId: "example", fleetSize: "11-30" }
    };
    for (const consent of [{ consentAnalytics: false }, { consentAnalytics: true, consentVersion: "2026-12-14" }]) {
      const result = await browser.request("/public/analytics/event", "POST", { ...data, ...consent });
      assert.equal(result.status, 202);
      assert.equal(result.body.stored, false);
    }
    const result = await browser.request("/public/analytics/event", "POST", {
      ...data, consentAnalytics: true, consentVersion: "2026-12-18"
    });
    assert.equal(result.status, 202);
    assert.equal(result.body.stored, true);
    const events = await prisma.websiteEvent.findMany({
      where: { eventType: "DEMO_FORM_SUBMIT", id: { notIn: before.map(e => e.id) } }
    });
    assert.equal(events.length, 1);
    const [event] = events;
    try {
      assert.equal(event.path, "/demo");
      assert.deepEqual(event.metadata, { consentVersion: "2026-12-18" });
      for (const key of ["visitorId", "sessionId", "referrer", "utmSource", "utmCampaign",
        "utmMedium", "utmContent", "utmTerm", "ipHash", "userAgentHash", "browser", "deviceType"] as const) {
        assert.equal(event[key], null, key);
      }
    } finally {
      await prisma.websiteEvent.delete({ where: { id: event.id } });
    }
  });

  it("denies legacy and current public signup without storing data or issuing a session", async () => {
    const browser = new BrowserSession();
    const email = `registrazione-${randomUUID()}@fleetum-qa.invalid`;
    const payload = {
      tenantName: "Nord Ovest Mobilità", firstName: "Qualità", lastName: "Operativa", email,
      password: newPassword(), company: {
        legalName: "Nord Ovest Mobilità", country: "GB", vatNumber: "GB123456789",
        legalAddress: "10 Fleet Street", city: "London", province: "Greater London",
        postalCode: "SW1A 1AA", email, phone: "+442079460000"
      }
    };
    const before = await Promise.all([prisma.tenant.count(), prisma.privacyAcceptance.count(), prisma.emailQueue.count()]);
    for (const privacyAccepted of [{ acknowledged: true, version: "2026-12-18" }, true, false]) {
      const result = await browser.request("/auth/signup", "POST", { ...payload, privacyAccepted });
      if (result.status === 201) tenantIds.push(result.body.tenantId);
      assert.equal(result.status, 403);
      assert.equal(result.body.error, "INVITATION_REQUIRED");
      assert.deepEqual(result.setCookie, []);
    }
    assert.equal(await prisma.user.count({ where: { email } }), 0);
    assert.deepEqual(await Promise.all([prisma.tenant.count(), prisma.privacyAcceptance.count(), prisma.emailQueue.count()]), before);
  });

  it("keeps historical signup receipts separate from tenant privacy acceptance", async () => {
    const browser = new BrowserSession();
    const email = `registrazione-${randomUUID()}@fleetum-qa.invalid`;
    const payload = {
      tenantName: "Nord Ovest Mobilità", firstName: "Qualità", lastName: "Operativa", email,
      password: newPassword(), company: {
        legalName: "Nord Ovest Mobilità", country: "GB", vatNumber: "GB123456789",
        legalAddress: "10 Fleet Street", city: "London", province: "Greater London",
        postalCode: "SW1A 1AA", email, phone: "+442079460000"
      }
    };
    // Exercise compatibility below HTTP. Public creation is closed, including old browser tabs.
    const { SignupUseCase } = await import("../../src/application/usecases/auth/signup-usecase.js");
    const { PrismaUserRepository } = await import("../../src/infrastructure/repositories/prisma-user-repository.js");
    const { signupSchema } = await import("../../src/interfaces/http/validators/auth-validators.js");
    const legacy = new SignupUseCase(new PrismaUserRepository());
    for (const invalid of [
      { privacyAccepted: { acknowledged: false, version: "2026-12-18" } },
      { privacyAccepted: { acknowledged: true, version: "2099-01-01" } },
      { privacyAccepted: { acknowledged: true, version: "2026-12-13" } },
      { privacyAccepted: { acknowledged: true, version: "2026-12-14" } },
      { privacyAccepted: { acknowledged: true, version: "2026-12-18" }, privacyNoticeVersion: "2026-12-18" },
      { privacyNoticeVersion: "2099-01-01", privacyAccepted: true },
      { privacyNoticeVersion: "2026-12-18", privacyAccepted: false }
    ]) {
      assert.equal(signupSchema.safeParse({ ...payload, ...invalid }).success, false);
      assert.equal(await prisma.user.count({ where: { email } }), 0);
    }
    const created = await legacy.execute({ ...payload, privacyAccepted: true, privacyNoticeVersion: "2026-12-18" });
    tenantIds.push(created.tenantId);
    const where = { tenantId: created.tenantId, userId: created.user.id };
    assert.equal((await browser.request("/auth/login", "POST", { email, password: payload.password })).status, 200);
    const receipts = await prisma.privacyAcceptance.findMany({ where, include: { notice: true } });
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].version, "signup-2026-12-18");
    assert.equal(receipts[0].notice.isActive, false);
    assert.equal(receipts[0].source, "signup");
    assert.equal(receipts[0].ipAddress, null);
    assert.equal(receipts[0].userAgent, null);

    const tenantNotice = await browser.request("/auth/privacy/current");
    assert.equal(tenantNotice.status, 200);
    assert.equal(tenantNotice.body.accepted, false);
    assert.notEqual(tenantNotice.body.notice.version, receipts[0].version);
    const accepted = await browser.request("/auth/privacy/accept", "POST", { source: "banner" });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.version, tenantNotice.body.notice.version);
    assert.equal((await browser.request("/auth/privacy/current")).body.accepted, true);
    assert.equal(await prisma.privacyAcceptance.count({ where }), 2);

    const old = await legacy.execute({ ...payload, email: `legacy-${randomUUID()}@fleetum-qa.invalid`, privacyAccepted: true });
    tenantIds.push(old.tenantId);
    assert.equal(await prisma.privacyAcceptance.count({ where: { userId: old.user.id } }), 0);
    const session = await login({id: old.user.id, tenantId: old.tenantId, email: old.user.email, password: payload.password});
    assert.equal((await session.browser.request("/auth/privacy/current")).body.accepted, false);
  });

  it("issues HttpOnly access/refresh and readable CSRF cookies and denies cookie writes without CSRF", async () => {
    const { browser, response } = await login(target);
    for (const name of ["fermi_access", "fermi_refresh", "fermi_csrf"]) {
      const cookie = response.setCookie.find(value => value.startsWith(`${name}=`));
      assert.ok(Boolean(cookie), `cookie ${name} present`);
      assert.equal(/; HttpOnly(?:;|$)/i.test(cookie!), name !== "fermi_csrf");
      assert.equal(/; SameSite=Lax(?:;|$)/i.test(cookie!), true);
      assert.equal(/; Path=\/(?:;|$)/i.test(cookie!), true);
    }
    // NODE_ENV=test deliberately omits Secure. Production metadata is checked
    // by the critical E2E against the actual production-mode staging image.
    const before = await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { firstName: true } });
    const denied = await browser.request("/auth/profile", "PATCH", { firstName: "Changed", lastName: "Fixture" }, false);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, "CSRF_INVALID");
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).firstName, before.firstName);
    assert.equal((await browser.request("/auth/profile", "PATCH", { firstName: "Changed", lastName: "Fixture" })).status, 200);
  });

  it("accepts existing tenant sessions and rotates them into protected cookies on refresh", async () => {
    const { getCookieValue } = await import("../../src/interfaces/http/utils/auth-cookies.js");
    const current = (await login(target)).browser;
    const legacy = current.clone();
    for (const name of ["fermi_access", "fermi_refresh"]) {
      const value = current.cookies.get(name)!;
      assert.ok(value.startsWith("fc1.") && value.length < 4000);
      const old = getCookieValue({ headers: { cookie: name + "=" + value } } as any, name);
      assert.ok(old && old !== value);
      legacy.cookies.set(name, old);
      const broken = current.clone();
      broken.cookies.set(name, value.slice(0, -5));
      const result = name === "fermi_access" ? await broken.request("/auth/me")
        : await broken.request("/auth/refresh", "POST", {});
      assert.equal(result.status, 401);
    }
    assert.equal((await legacy.request("/auth/me")).status, 200);
    assert.equal((await legacy.request("/auth/refresh", "POST", {})).status, 200);
    for (const name of ["fermi_access", "fermi_refresh"]) {
      assert.ok(legacy.cookies.get(name)?.startsWith("fc1."));
    }
    assert.equal((await legacy.request("/auth/me")).status, 200);
  });

  it("a reset issued before suspension cannot change credentials, consume the token or reactivate the user", async () => {
    const reset = await seedReset(target);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { passwordHash: true } });
    const owner = (await login(admin)).browser;
    assert.equal((await owner.request(`/users/${target.id}`, "PATCH", { status: "SUSPENDED" })).status, 200);
    const denied = await new BrowserSession().request("/auth/reset-password", "POST", { token: reset.token, newPassword: newPassword() });
    assert.ok([400, 403].includes(denied.status));
    const after = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    assert.equal(after.status, "SUSPENDED");
    assert.equal(after.passwordHash === before.passwordHash, true, "password unchanged");
    assert.equal((await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: reset.id } })).usedAt, null);
  });

  it("legitimate reset consumes sibling resets and denies both old access and old refresh on their next requests", async () => {
    const previous = (await login(target)).browser;
    const independent = (await login(other)).browser;
    const reset = await seedReset(target);
    const sibling = await seedReset(target);
    const password = newPassword();
    const result = await new BrowserSession().request("/auth/reset-password", "POST", { token: reset.token, newPassword: password });
    assert.equal(result.status, 200);
    assert.equal((await previous.clone().request("/auth/me")).status, 401);
    assert.equal((await previous.clone().request("/auth/refresh", "POST", {})).status, 401);
    for (const id of [reset.id, sibling.id]) {
      assert.ok(Boolean((await prisma.passwordResetToken.findUniqueOrThrow({ where: { id } })).usedAt));
    }
    assert.equal(await prisma.refreshSession.count({ where: { userId: target.id, revokedAt: null } }), 0);
    assert.equal((await independent.request("/auth/me")).status, 200);
    assert.equal((await login(target, password)).response.status, 200);
    assert.equal((await new BrowserSession().request("/auth/login", "POST", { email: target.email, password: target.password })).status, 401);
  });

  async function platformSession() {
    const { default: jwt } = await import("jsonwebtoken");
    const { env } = await import("../../src/shared/config/env.js");
    const platform = new BrowserSession();
    platform.bearer = jwt.sign({
      userId: "platform-admin", tenantId: "platform", platformAdmin: true, tokenType: "platform", credentialVersion: 0
    }, env.PLATFORM_JWT_SECRET, { expiresIn: "5m" });
    return platform;
  }

  it("reactivation requires fresh login even when a refresh raced deactivation", async () => {
    const platform = await platformSession();
    const status = (isActive: boolean) => platform.request("/tenants/" + target.tenantId + "/status", "PATCH", { isActive }, false, true);
    const first = (await login(target)).browser;
    const second = (await login(admin)).browser;
    const independent = (await login(other)).browser;
    const rotating = first.clone();
    const [refresh, stopped] = await Promise.all([rotating.request("/auth/refresh", "POST", {}), status(false)]);
    assert.equal(stopped.status, 200);
    assert.ok([200, 401, 403].includes(refresh.status));
    assert.equal(await prisma.refreshSession.count({ where: { tenantId: target.tenantId, revokedAt: null } }), 0);
    assert.equal((await new BrowserSession().request("/auth/login", "POST", { email: target.email, password: target.password })).body.error, "TENANT_INACTIVE");
    assert.equal((await status(true)).status, 200);
    for (const previous of [first, second, ...(refresh.status === 200 ? [rotating] : [])]) {
      assert.equal((await previous.clone().request("/auth/me")).status, 401);
      assert.equal((await previous.clone().request("/auth/refresh", "POST", {})).status, 401);
    }
    assert.equal((await independent.request("/auth/me")).status, 200);
    assert.equal((await login(target)).response.status, 200);
  });

  it("deactivating an already inactive tenant revokes legacy sessions without duplicating a status change", async () => {
    const platform = await platformSession();
    const previous = (await login(target)).browser;
    const independent = (await login(other)).browser;
    const tenantId = target.tenantId;
    const status = (isActive: boolean) => platform.request("/tenants/" + tenantId + "/status", "PATCH", { isActive }, false, true);
    // Simulate a company suspended before the session-revocation change.
    await prisma.tenant.update({ where: { id: tenantId }, data: { isActive: false } });
    const open = () => prisma.refreshSession.count({ where: { tenantId, revokedAt: null } });
    assert.equal(await open(), 1);
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await status(false);
      assert.equal(result.status, 200);
      assert.equal(result.body.updated, false);
      assert.equal(await open(), 0);
    }
    assert.equal(await prisma.auditLog.count({ where: { tenantId, action: "PLATFORM_TENANT_STATUS_CHANGED" } }), 0);
    assert.equal((await status(true)).status, 200);
    assert.equal((await previous.request("/auth/refresh", "POST", {})).status, 401);
    const fresh = (await login(target)).browser;
    assert.equal((await status(true)).body.updated, false);
    assert.equal((await fresh.request("/auth/me")).status, 200);
    assert.equal((await independent.request("/auth/me")).status, 200);
  });

  it("serializes manual renewal by company and reference, with a single audit trail", async () => {
    const platform = await platformSession();
    const expiry = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 5, 12));
    const setUp = (tenantId: string, provider: string) => prisma.tenantSubscription.update({
      where: { tenantId }, data: { provider, currentPeriodEnd: expiry }
    });
    const renew = (tenantId: string, renewalReference?: string, action = "RENEW_30_DAYS") =>
      platform.clone().request("/tenants/" + tenantId + "/quick-action", "POST", { action, renewalReference }, false, true);
    const id = admin.tenantId;
    await setUp(id, "local");
    await setUp(other.tenantId, "stripe");
    assert.equal((await renew(id)).status, 422);
    assert.equal((await renew(other.tenantId, "QA-01")).status, 409);
    const both = await Promise.all([renew(id, " QA-01 "), renew(id, "qa-01")]);
    assert.deepEqual(both.map(r => r.status), [200, 200]);
    assert.equal(both.filter(r => r.body.updated).length, 1);
    assert.equal(both.filter(r => r.body.repeated).length, 1);
    assert.equal((await renew(id, "QA-01")).body.repeated, true);
    assert.equal((await renew(id, "QA-01", "RENEW_365_DAYS")).status, 409);
    const end = async (tenantId: string) => (await prisma.tenantSubscription.findUniqueOrThrow({ where: { tenantId } })).currentPeriodEnd?.getTime();
    assert.equal(await end(id), expiry.getTime() + 30 * 86400000);
    assert.equal(await end(other.tenantId), expiry.getTime());
    assert.equal(await prisma.billingEvent.count({ where: { tenantId: id } }), 1);
    assert.equal(await prisma.auditLog.count({ where: { tenantId: id, action: "PLATFORM_LICENSE_QUICK_ACTION" } }), 1);
    assert.equal((await renew(id, "QA-02", "RENEW_365_DAYS")).body.updated, true);
    assert.equal(await end(id), expiry.getTime() + 395 * 86400000);
    await setUp(other.tenantId, "local");
    assert.equal((await renew(other.tenantId, "QA-01")).body.updated, true);
  });

  it("two concurrent refresh requests create one successor and a legitimate retry does not log out the winner", async () => {
    const original = (await login(target)).browser;
    const requests = [original.clone(), original.clone()];
    const responses = await Promise.all(requests.map(browser => browser.request("/auth/refresh", "POST", {})));
    assert.equal(responses.filter(response => response.status === 200).length, 1);
    assert.equal(await prisma.refreshSession.count({ where: { userId: target.id, revokedAt: null, expiresAt: { gt: new Date() } } }), 1);
    const winner = requests[responses.findIndex(response => response.status === 200)];
    assert.equal((await winner.request("/auth/me")).status, 200);
    const retry = await original.clone().request("/auth/refresh", "POST", {});
    assert.notEqual(retry.status, 200);
    assert.equal((await winner.request("/auth/me")).status, 200);
  });

  it("logout denies the captured access and refresh cookies immediately while preserving another tenant", async () => {
    const current = (await login(target)).browser;
    const captured = current.clone();
    const independent = (await login(other)).browser;
    assert.equal((await current.request("/auth/logout", "POST", {})).status, 200);
    assert.equal((await captured.clone().request("/auth/me")).status, 401);
    assert.equal((await captured.clone().request("/auth/refresh", "POST", {})).status, 401);
    assert.equal((await independent.request("/auth/me")).status, 200);
  });

  it("suspension invalidates an already issued access cookie on the next protected request", async () => {
    const current = (await login(target)).browser;
    const owner = (await login(admin)).browser;
    const independent = (await login(other)).browser;
    assert.equal((await owner.request(`/users/${target.id}`, "PATCH", { status: "SUSPENDED" })).status, 200);
    assert.ok([401, 403].includes((await current.request("/auth/me")).status));
    assert.equal((await independent.request("/auth/me")).status, 200);
  });

  it("role changes update authorization on the next request rather than trusting the old access claims", async () => {
    const current = (await login(target)).browser;
    const owner = (await login(admin)).browser;
    assert.equal((await owner.request(`/users/${target.id}/role`, "PATCH", { roleKey: "VIEWER" })).status, 200);
    const profile = await current.request("/auth/me");
    assert.equal(profile.status, 200);
    assert.deepEqual(profile.body.roles, ["VIEWER"]);
    assert.equal((await current.request(`/users/${admin.id}`, "PATCH", { status: "SUSPENDED" })).status, 403);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).status, "ACTIVE");
  });

  it("role updates cannot alter another tenant's grants or session or disclose its account", async () => {
    const owner = (await login(admin)).browser;
    const independent = (await login(other)).browser;
    const before = await prisma.userRole.findMany({ where: { userId: other.id }, orderBy: { id: "asc" } });
    const denied = await owner.request(`/users/${other.id}/role`, "PATCH", { roleKey: "VIEWER" });
    assert.equal(denied.status, 404);
    assert.equal(JSON.stringify(denied.body).includes(other.email), false);
    const after = await prisma.userRole.findMany({ where: { userId: other.id }, orderBy: { id: "asc" } });
    assert.deepEqual(after, before);
    const profile = await independent.request("/auth/me");
    assert.equal(profile.status, 200);
    assert.deepEqual(profile.body.roles, ["ADMIN"]);
  });

  it("concurrent role changes leave exactly one role and cannot retain mixed administrator/viewer grants", async () => {
    const owner = (await login(admin)).browser;
    let release: () => void = () => {};
    let ready: () => void = () => {};
    const acquired = new Promise<void>(resolve => { ready = resolve; });
    const released = new Promise<void>(resolve => { release = resolve; });
    const blocker = prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${target.id} FOR UPDATE`;
      ready();
      await released;
    }, { timeout: 20_000 });
    await acquired;
    const pending = Promise.all(["ADMIN", "VIEWER"].map(roleKey =>
      owner.clone().request(`/users/${target.id}/role`, "PATCH", { roleKey })));
    try {
      let waiting = 0;
      for (let attempt = 0; attempt < 100 && waiting < 2; attempt++) {
        const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
            AND wait_event_type = 'Lock'
            AND (query LIKE '%UserRole%' OR query LIKE '%pg_advisory_xact_lock%' OR query LIKE '%FOR UPDATE%')
        `;
        waiting = Number(rows[0].count);
        if (waiting < 2) await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal(waiting >= 2, true, "both role updates reached the deterministic PostgreSQL barrier");
    } finally { release(); }
    await blocker;
    const results = await pending;
    assert.equal(results.every(result => result.status === 200), true);
    const assigned = await prisma.userRole.findMany({ where: { userId: target.id }, include: { role: true } });
    assert.equal(assigned.length, 1, "one role per completed role-change command");
    assert.ok(["ADMIN", "VIEWER"].includes(assigned[0].role.key));
  });

  it("a failed role insertion preserves the previous grant and its existing session", async () => {
    const owner = (await login(admin)).browser;
    const current = (await login(target)).browser;
    const viewer = await prisma.role.findUniqueOrThrow({ where: { key: "VIEWER" } });
    const trigger = `auth_role_fail_${runId.replaceAll("-", "")}`;
    assert.ok(/^[a-zA-Z0-9_-]+$/.test(target.id) && /^[a-zA-Z0-9_-]+$/.test(viewer.id));
    await prisma.$executeRawUnsafe(`CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic role insertion fault' USING ERRCODE = '40001'; END; $$`);
    try {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "UserRole"
        FOR EACH ROW WHEN (NEW."userId" = '${target.id}' AND NEW."roleId" = '${viewer.id}')
        EXECUTE FUNCTION "${trigger}"()`);
      const failed = await owner.request(`/users/${target.id}/role`, "PATCH", { roleKey: "VIEWER" });
      assert.equal(failed.status >= 400, true, "the injected database fault must not report success");
      const assigned = await prisma.userRole.findMany({ where: { userId: target.id }, include: { role: true } });
      assert.deepEqual(assigned.map(entry => entry.role.key), ["ADMIN"]);
      const profile = await current.request("/auth/me");
      assert.equal(profile.status, 200);
      assert.deepEqual(profile.body.roles, ["ADMIN"]);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "UserRole"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION "${trigger}"()`);
    }
  });

  it("only Platform can invite a qualified company's first admin, without activating billing", async () => {
    const { default: jwt } = await import("jsonwebtoken");
    const { env } = await import("../../src/shared/config/env.js");
    const consoleSession = new BrowserSession();
    consoleSession.bearer = jwt.sign({
      userId: "platform-admin", tenantId: "platform", platformAdmin: true, tokenType: "platform", credentialVersion: 0
    }, env.PLATFORM_JWT_SECRET, { expiresIn: "5m" });
    const email = `invito-${randomUUID()}@example.invalid`;
    const visitor = new BrowserSession();
    const demo = await visitor.request("/public/demo-request", "POST", {
      email, fullName: "Ada Prova", companyName: "Auto Sintetiche", websiteUrl: "",
      message: "Piano di interesse: Starter.", consentAnalytics: false
    });
    assert.equal(demo.status, 202);
    const lead = await prisma.demoLead.findFirstOrThrow({ where: { email } });
    assert.equal(lead.emailDeliveryStatus, "SENT");
    assert.equal(await prisma.user.count({ where: { email } }), 0);
    const route = "/demo-leads/" + lead.id + "/invite";
    const body = { confirmEmail: email };
    const invite = (session: BrowserSession, input: unknown = body) => session.request(route, "POST", input, false, true);
    try {
      assert.equal((await invite(new BrowserSession())).status, 401);
      assert.equal((await invite((await login(admin)).browser)).status, 401);
      assert.equal((await invite(consoleSession)).status, 409);
      const qualify = await consoleSession.request("/demo-leads/" + lead.id, "PATCH", { status: "QUALIFIED" }, false, true);
      assert.equal(qualify.status, 200);
      assert.equal((await invite(consoleSession, { confirmEmail: "other@example.invalid" })).status, 409);
      assert.equal((await invite(consoleSession, { ...body, role: "ADMIN" })).status, 422);
      assert.equal(await prisma.user.count({ where: { email } }), 0);
      const { EmailQueueService } = await import("../../src/infrastructure/email/email-queue-service.js");
      const enqueue = EmailQueueService.prototype.enqueue;
      const companies = await prisma.tenant.count({ where: { name: lead.companyName } });
      try {
        EmailQueueService.prototype.enqueue = async () => { throw new Error("Synthetic queue fault"); };
        assert.equal((await invite(consoleSession)).status, 500);
      } finally {
        EmailQueueService.prototype.enqueue = enqueue;
      }
      assert.equal(await prisma.tenant.count({ where: { name: lead.companyName } }), companies);
      assert.equal(await prisma.user.count({ where: { email } }), 0);
      assert.equal(await prisma.emailQueue.count({ where: { recipient: email } }), 0);
      assert.equal(await prisma.auditLog.count({ where: { action: "PLATFORM_OWNER_INVITED", resourceId: lead.id } }), 0);
      const results = await Promise.all([invite(consoleSession), invite(consoleSession)]);
      assert.deepEqual(results.map(r => r.status).sort(), [202, 409]);
      const accepted = results.find(r => r.status === 202)!;
      assert.deepEqual(accepted.body, { queued: true });
      const users = await prisma.user.findMany({ where: { email }, include: { roles: { include: { role: true } } } });
      assert.equal(users.length, 1);
      const account = users[0];
      tenantIds.push(account.tenantId);
      assert.equal(account.status, "INVITED");
      assert.deepEqual(account.roles.map(r => r.role.key), ["ADMIN"]);
      const where = { tenantId: account.tenantId };
      const license = await prisma.tenantSubscription.findUniqueOrThrow({ where });
      assert.equal(license.status, "SUSPENDED");
      assert.equal(license.provider, "local");
      assert.equal(license.stripeSubscriptionId, null);
      assert.equal(license.trialEndsAt, null);
      assert.equal(await prisma.refreshSession.count({ where }), 0);
      assert.equal(await prisma.privacyAcceptance.count({ where }), 0);
      assert.equal(await prisma.auditLog.count({ where: { ...where, action: "PLATFORM_OWNER_INVITED" } }), 1);
      const mail = await prisma.emailQueue.findMany({ where: { ...where, type: "USER_INVITATION", recipient: email } });
      assert.equal(mail.length, 1);
      const { emailSender } = await import("../../src/infrastructure/email/email-sender.js");
      const send = emailSender.send;
      let delivered = 0;
      try {
        emailSender.send = async input => {
          assert.equal(input.to, email);
          assert.ok(input.text === mail[0].body);
          delivered++;
          return { provider: "resend", id: "synthetic-" + randomUUID() };
        };
        const queue = new EmailQueueService();
        for (let i = 0; i < 2; i++) await queue.processPending(new Date(), { ids: [mail[0].id] });
      } finally {
        emailSender.send = send;
      }
      assert.equal(delivered, 1);
      assert.equal((await prisma.emailQueue.findUniqueOrThrow({ where: { id: mail[0].id } })).status, "SENT");
      const link = new URL(mail[0].body.split("\n").find(line => line.includes("/accept-invite?"))!);
      assert.equal(link.origin, new URL(env.APP_URL).origin);
      const password = newPassword();
      const input = { token: link.searchParams.get("token"), password, firstName: "Ada", lastName: "Prova" };
      const invited = new BrowserSession();
      assert.equal((await invited.request("/auth/accept-invite", "POST", input)).status, 200);
      const done = await consoleSession.request(route, "GET", undefined, false, true);
      assert.equal(done.status, 200);
      assert.equal(done.body.state, "ACCEPTED");
      assert.equal(done.body.canRevoke, false);
      assert.equal(done.body.canReissue, false);
      assert.equal((await invite(consoleSession, { ...body, operation: "REVOKE", revision: done.body.revision })).status, 409);
      assert.equal((await invited.request("/auth/accept-invite", "POST", input)).status, 400);
      assert.equal((await invited.request("/auth/login", "POST", { email, password })).body.error, "TENANT_INACTIVE");
      assert.equal(await prisma.refreshSession.count({ where }), 0);
      // Independent, explicit Platform actions on the synthetic company.
      const tenantRoute = "/tenants/" + account.tenantId;
      const edit = await consoleSession.request(tenantRoute + "/license", "PATCH", {
        plan: "STARTER", seats: 3, status: "ACTIVE"
      }, false, true);
      assert.equal(edit.status, 200);
      assert.equal((await invited.request("/auth/login", "POST", { email, password })).body.error, "TENANT_INACTIVE");
      const enable = await consoleSession.request(tenantRoute + "/quick-action", "POST", {
        action: "REACTIVATE_TENANT"
      }, false, true);
      assert.equal(enable.status, 200);
      const activated = await prisma.tenantSubscription.findUniqueOrThrow({ where });
      assert.equal(activated.status, "ACTIVE");
      assert.equal(activated.provider, "local");
      assert.equal(activated.stripeSubscriptionId, null);
      const active = await login({ ...account, password });
      assert.equal((await active.browser.request("/auth/me")).status, 200);
      assert.equal((await active.browser.request("/auth/privacy/current")).body.accepted, false);
      assert.equal((await active.browser.request("/auth/privacy/accept", "POST", { source: "banner" })).status, 200);
      assert.equal((await active.browser.request("/auth/privacy/current")).body.accepted, true);
      const checkout = await active.browser.request("/billing/checkout-session", "POST", { plan: "PRO", billingCycle: "monthly" });
      assert.equal(checkout.status, 409);
      assert.equal(checkout.body.error, "BILLING_MANAGED_BY_PLATFORM");
      assert.equal(await prisma.auditLog.count({ where: { ...where, action: { startsWith: "BILLING_CHECKOUT" } } }), 0);
      for (const city of ["Roma", "Milano"]) {
        const site = await active.browser.request("/master-data/sites", "POST", {
          name: "Filiale " + city, city, address: "Via di Prova"
        });
        assert.equal(site.status, 201);
      }
      const sites = await active.browser.request("/master-data/sites");
      assert.equal(sites.status, 200);
      assert.equal(sites.body.total, 2);
      assert.deepEqual(sites.body.data.map((s: { city: string }) => s.city).sort(), ["Milano", "Roma"]);
      assert.equal((await invite(consoleSession)).status, 409);
      assert.equal((await prisma.demoLead.findUniqueOrThrow({ where: { id: lead.id } })).status, "QUALIFIED");
    } finally {
      await prisma.demoLead.delete({ where: { id: lead.id } });
      if (lead.emailQueueId) await prisma.emailQueue.deleteMany({ where: { id: lead.emailQueueId } });
    }
  });

  it("recovers only the original pending owner and never duplicates or revives an invitation", async () => {
    const { default: jwt } = await import("jsonwebtoken");
    const { env } = await import("../../src/shared/config/env.js");
    const platform = new BrowserSession();
    platform.bearer = jwt.sign({
      userId: "platform-admin", tenantId: "platform", platformAdmin: true, tokenType: "platform", credentialVersion: 0
    }, env.PLATFORM_JWT_SECRET, { expiresIn: "5m" });
    const email = "owner-recovery-" + randomUUID() + "@example.invalid";
    const lead = await prisma.demoLead.create({ data: {
      fullName: "Ada Prova", companyName: "Filiale sintetica", status: "QUALIFIED", email
    } });
    const route = "/demo-leads/" + lead.id + "/invite";
    const read = (client = platform) => client.request(route, "GET", undefined, false, true);
    const change = (operation: "REISSUE" | "REVOKE", revision: string, confirmEmail = email, client = platform) =>
      client.request(route, "POST", { confirmEmail, operation, revision }, false, true);
    try {
      assert.equal((await platform.request(route, "POST", { confirmEmail: email }, false, true)).status, 202);
      const user = await prisma.user.findFirstOrThrow({ where: { email } });
      tenantIds.push(user.tenantId);
      const where = { tenantId: user.tenantId };
      const tokenWhere = { userId: user.id, usedAt: null };
      const firstMail = await prisma.emailQueue.findFirstOrThrow({ where });
      const first = await read();
      assert.equal(first.status, 200);
      assert.equal(first.body.state, "PENDING");
      assert.deepEqual(Object.keys(first.body).sort(), ["canReissue", "canRevoke", "expiresAt", "revision", "state"]);
      const v1 = first.body.revision;
      const ordinary = (await login(admin)).browser;
      assert.equal((await read(ordinary)).status, 401);
      assert.equal((await change("REVOKE", v1, email, ordinary)).status, 401);
      assert.equal((await change("REISSUE", v1)).status, 409);
      await prisma.emailQueue.update({ where: { id: firstMail.id }, data: { status: "FAILED" } });
      assert.equal((await read()).body.state, "FAILED");
      assert.equal((await change("REISSUE", v1, "other@example.invalid")).status, 409);
      await prisma.demoLead.update({ where: { id: lead.id }, data: { archivedAt: new Date() } });
      assert.equal((await change("REISSUE", v1)).status, 409);
      await prisma.demoLead.update({ where: { id: lead.id }, data: { archivedAt: null } });
      const { EmailQueueService } = await import("../../src/infrastructure/email/email-queue-service.js");
      const enqueue = EmailQueueService.prototype.enqueue;
      try {
        EmailQueueService.prototype.enqueue = async () => { throw new Error("Synthetic queue fault"); };
        assert.equal((await change("REISSUE", v1)).status, 500);
      } finally {
        EmailQueueService.prototype.enqueue = enqueue;
      }
      assert.equal((await read()).body.revision, v1);
      assert.equal(await prisma.invitationToken.count({ where: tokenWhere }), 1);
      const attempts = await Promise.all([change("REISSUE", v1), change("REISSUE", v1)]);
      assert.deepEqual(attempts.map(r => r.status).sort(), [202, 409]);
      assert.equal(await prisma.user.count({ where: { email } }), 1);
      assert.equal(await prisma.emailQueue.count({ where }), 2);
      assert.equal(await prisma.invitationToken.count({ where: tokenWhere }), 1);
      const checkOld = async (body: string) => {
        const token = new URL(body.split("\n").find(line => line.includes("/accept-invite?"))!).searchParams.get("token");
        assert.ok(token);
        assert.equal((await new BrowserSession().request("/auth/accept-invite", "POST", { token, password: newPassword() })).status, 400);
      };
      await checkOld(firstMail.body);
      const v2 = (await read()).body.revision;
      assert.notEqual(v2, v1);
      assert.equal((await change("REVOKE", v1)).status, 409);
      const second = await prisma.emailQueue.findFirstOrThrow({ where: { ...where, status: "PENDING" } });
      await prisma.emailQueue.update({ where: { id: second.id }, data: { status: "SENT" } });
      assert.equal((await read()).body.state, "SENT");
      assert.equal((await change("REISSUE", v2)).status, 409);
      await prisma.invitationToken.updateMany({ where: tokenWhere, data: { expiresAt: new Date(Date.now() - 60000) } });
      assert.equal((await read()).body.state, "EXPIRED");
      await prisma.tenant.update({ where: { id: user.tenantId }, data: { isActive: true } });
      assert.equal((await change("REISSUE", v2)).status, 409);
      await prisma.tenant.update({ where: { id: user.tenantId }, data: { isActive: false } });
      assert.equal((await change("REISSUE", v2)).status, 202);
      const third = await prisma.emailQueue.findFirstOrThrow({ where: { ...where, status: "PENDING" } });
      const v3 = (await read()).body.revision;
      assert.equal((await change("REVOKE", v3)).status, 200);
      assert.equal((await read()).body.state, "REVOKED");
      await checkOld(third.body);
      assert.equal((await change("REISSUE", v3)).status, 409);
      assert.equal((await change("REVOKE", v3)).status, 409);
      assert.equal(await prisma.invitationToken.count({ where: tokenWhere }), 0);
      assert.equal(await prisma.emailQueue.count({ where: { ...where, status: "PENDING" } }), 0);
      assert.equal(await prisma.emailQueue.count({ where }), 3);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status, "INVITED");
      assert.equal((await prisma.tenantSubscription.findUniqueOrThrow({ where })).status, "SUSPENDED");
      assert.equal(await prisma.refreshSession.count({ where }), 0);
    } finally {
      await prisma.demoLead.delete({ where: { id: lead.id } });
    }
  });

  it("a legitimate invitation activates only once and never affects another tenant session", async () => {
    await prisma.user.update({ where: { id: target.id }, data: { status: "INVITED" } });
    const token = randomBytes(32).toString("hex");
    const invitation = await prisma.invitationToken.create({ data: { userId: target.id, tokenHash: resetHash(token), expiresAt: new Date(Date.now() + 300_000) } });
    const reset = await seedReset(target);
    const independent = (await login(other)).browser;
    const password = newPassword();
    const result = await new BrowserSession().request("/auth/accept-invite", "POST", { token, password });
    assert.equal(result.status, 200);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).status, "ACTIVE");
    assert.ok(Boolean((await prisma.invitationToken.findUniqueOrThrow({ where: { id: invitation.id } })).usedAt));
    assert.ok(Boolean((await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: reset.id } })).usedAt));
    assert.notEqual((await new BrowserSession().request("/auth/accept-invite", "POST", { token, password: newPassword() })).status, 200);
    assert.equal((await login(target, password)).response.status, 200);
    assert.equal((await independent.request("/auth/me")).status, 200);
  });
});
