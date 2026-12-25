import { after, afterEach, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { TenantProfileService } from "../../src/application/services/tenant-profile-service.js";
import { prisma } from "../../src/infrastructure/database/prisma/client.js";
import { retireUnreferencedLogo } from "../../src/infrastructure/storage/upload-persistence.js";
import { uploadStagingRootForTests } from "../../src/infrastructure/storage/upload-lifecycle.js";
import { storageProvider } from "../../src/infrastructure/storage/storage-provider.js";
import { env } from "../../src/shared/config/env.js";
import { signTenantAccessToken } from "../helpers/http-auth.js";

type TenantFixture = {
  tenantId: string;
  userId: string;
  token: string;
  siteId: string;
  vehicleId: string;
  customerId: string;
  bookingId: string;
  contractId: string;
  vehiclePhotoId: string;
  marker: string;
};

const runId = `mti-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const uploadRoot = path.resolve(process.cwd(), env.UPLOAD_DIR);
let server: http.Server;
let baseUrl = "";
let tenantA: TenantFixture;
let tenantB: TenantFixture;

const jsonRequest = async (
  pathName: string,
  token: string,
  options: RequestInit = {}
) => {
  const response = await fetch(`${baseUrl}${pathName}`, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(options.headers ?? {})
    }
  });
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  return { response, body };
};

const multipartRequest = async (pathName: string, token: string, body: FormData) => {
  const response = await fetch(`${baseUrl}${pathName}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body
  });
  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.text();
  return { response, body: payload };
};

const listFiles = async (root: string): Promise<string[]> => {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const nested = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) return listFiles(fullPath);
    return [path.relative(root, fullPath)];
  }));
  return nested.flat().sort();
};

const assertForbiddenOrNotFound = (status: number) => {
  assert.ok(status === 403 || status === 404, `Expected 403/404 for cross-tenant access, got ${status}`);
};

const assertPayloadDoesNotContain = (payload: unknown, forbidden: string) => {
  assert.equal(JSON.stringify(payload).includes(forbidden), false, `Response leaked cross-tenant marker: ${forbidden}`);
};

const cleanupTenant = async (tenantId: string) => {
  const storedFiles = await prisma.storedFileObject.findMany({
    where: { tenantId, provider: "local" },
    select: { storageKey: true }
  });
  await Promise.all(storedFiles.map((file) => storageProvider.delete(file.storageKey)));
  await prisma.bookingContractDelivery.deleteMany({ where: { tenantId } });
  await prisma.bookingContractEvent.deleteMany({ where: { tenantId } });
  await prisma.bookingContract.deleteMany({ where: { tenantId } });
  await prisma.contractTemplate.deleteMany({ where: { tenantId } });
  await prisma.rentalBookingNote.deleteMany({ where: { tenantId } });
  await prisma.rentalCustomerAttachment.deleteMany({ where: { tenantId } });
  await prisma.rentalBookingPricingSnapshot.deleteMany({ where: { tenantId } });
  await prisma.rentalBooking.deleteMany({ where: { tenantId } });
  await prisma.rentalCustomer.deleteMany({ where: { tenantId } });
  await prisma.storedFileObject.deleteMany({ where: { tenantId } });
  await prisma.vehiclePhoto.deleteMany({ where: { vehicle: { tenantId } } });
  await prisma.vehicleCost.deleteMany({ where: { tenantId } });
  await prisma.vehicleMaintenanceAttachment.deleteMany({ where: { tenantId } });
  await prisma.vehicleMaintenance.deleteMany({ where: { tenantId } });
  await prisma.vehicleBooklet.deleteMany({ where: { tenantId } });
  await prisma.vehicle.deleteMany({ where: { tenantId } });
  await prisma.auditLog.deleteMany({ where: { tenantId } });
  await prisma.tenantSubscription.deleteMany({ where: { tenantId } });
  await prisma.userRole.deleteMany({ where: { user: { tenantId } } });
  await prisma.refreshSession.deleteMany({ where: { tenantId } });
  await prisma.privacyAcceptance.deleteMany({ where: { tenantId } });
  await prisma.user.deleteMany({ where: { tenantId } });
  await prisma.site.deleteMany({ where: { tenantId } });
  await prisma.workshop.deleteMany({ where: { tenantId } });
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
};

const cleanupRun = async () => {
  const tenants = await prisma.tenant.findMany({
    where: { name: { startsWith: `MTI ${runId}` } },
    select: { id: true }
  });
  for (const tenant of tenants) {
    await cleanupTenant(tenant.id);
  }
  await fs.rm(path.join(uploadRoot, "tenant-isolation"), { recursive: true, force: true });
};

const assertDatabaseMigrated = async () => {
  const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('Tenant', 'User', 'Vehicle', 'RentalBooking', 'RentalCustomer', 'BookingContract', 'StoredFileObject', 'AuditLog')
  `;
  const existing = new Set(rows.map((row) => row.table_name));
  const missing = ["Tenant", "User", "Vehicle", "RentalBooking", "RentalCustomer", "BookingContract", "StoredFileObject", "AuditLog"]
    .filter((tableName) => !existing.has(tableName));
  assert.equal(
    missing.length,
    0,
    `Tenant isolation HTTP tests require a migrated test DB. Missing tables: ${missing.join(", ")}`
  );
};

const createTenantFixture = async (label: "A" | "B"): Promise<TenantFixture> => {
  const marker = `TENANT_${label}_${runId}`;
  const tenant = await prisma.tenant.create({
    data: {
      name: `MTI ${runId} Tenant ${label}`,
      vatNumber: `IT${label}${Date.now().toString().slice(-9)}`
    }
  });

  const user = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `mti-${runId}-${label.toLowerCase()}@example.test`,
      passwordHash: "not-used-in-black-box-token-test",
      firstName: `User ${label}`,
      lastName: marker,
      isEmailVerified: true
    }
  });

  // Access tokens carry only identity. requireAuth reloads the live role from
  // PostgreSQL so a role change takes effect on the very next request.
  const adminRole = await prisma.role.upsert({
    where: { key: "ADMIN" },
    update: { name: "ADMIN" },
    create: { key: "ADMIN", name: "ADMIN" }
  });
  await prisma.userRole.create({
    data: { userId: user.id, roleId: adminRole.id }
  });

  await prisma.tenantSubscription.create({
    data: {
      tenantId: tenant.id,
      provider: "test",
      plan: "ENTERPRISE",
      billingCycle: "monthly",
      status: "ACTIVE",
      seats: 10,
      priceMonthly: 0
    }
  });

  const site = await prisma.site.create({
    data: {
      tenantId: tenant.id,
      name: `Sede ${marker}`,
      address: `Via Test ${label}`,
      city: "Roma",
      email: `site-${label.toLowerCase()}@example.test`
    }
  });

  const vehicle = await prisma.vehicle.create({
    data: {
      tenantId: tenant.id,
      siteId: site.id,
      plate: `MT${label}${runId.slice(-4).toUpperCase()}`,
      brand: `Brand ${marker}`,
      model: `Model ${label}`,
      year: 2024,
      currentKm: label === "A" ? 1000 : 2000,
      purchasePrice: label === "A" ? 10000 : 20000
    }
  });

  const customer = await prisma.rentalCustomer.create({
    data: {
      tenantId: tenant.id,
      firstName: `Cliente ${label}`,
      lastName: marker,
      email: `customer-${label.toLowerCase()}-${runId}@example.test`,
      phone: `+390600000${label === "A" ? "1" : "2"}`,
      drivingLicenseNumber: `DL-${marker}`
    }
  });

  const pickupAt = new Date(Date.now() - 2 * 86400000);
  const returnAt = new Date(Date.now() + 2 * 86400000);
  const booking = await prisma.rentalBooking.create({
    data: {
      tenantId: tenant.id,
      vehicleId: vehicle.id,
      customerId: customer.id,
      createdByUserId: user.id,
      code: `MTI-${runId}-${label}`,
      status: "CONFIRMED",
      contractStatus: "READY",
      customerName: `Cliente ${marker}`,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      pickupAt,
      returnAt,
      pickupLocation: `Pickup ${marker}`,
      returnLocation: `Return ${marker}`,
      expectedTotal: label === "A" ? 250 : 999
    }
  });

  const contract = await prisma.bookingContract.create({
    data: {
      tenantId: tenant.id,
      bookingId: booking.id,
      status: "READY",
      title: `Contratto ${marker}`,
      content: `Contenuto contratto ${marker}`,
      emailTo: customer.email,
      templateVersion: 1
    }
  });

  const storageKey = path.posix.join(env.UPLOAD_DIR, "tenant-isolation", `${marker}.txt`);
  await fs.mkdir(path.dirname(path.resolve(process.cwd(), storageKey)), { recursive: true });
  await fs.writeFile(path.resolve(process.cwd(), storageKey), `file ${marker}`);
  const photo = await prisma.vehiclePhoto.create({
    data: {
      vehicleId: vehicle.id,
      filePath: storageKey,
      fileName: `${marker}.txt`,
      mimeType: "text/plain",
      sizeBytes: Buffer.byteLength(`file ${marker}`)
    }
  });
  await prisma.storedFileObject.create({
    data: {
      tenantId: tenant.id,
      provider: "local",
      bucket: "local",
      storageKey,
      originalName: `${marker}.txt`,
      mimeType: "text/plain",
      sizeBytes: Buffer.byteLength(`file ${marker}`),
      resourceType: "VehiclePhoto",
      resourceId: photo.id,
      visibility: "private"
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      action: "MTI_FIXTURE_CREATED",
      resource: "tenant-isolation",
      resourceId: tenant.id,
      details: { marker }
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      action: "SETTINGS_INTEGRATIONS",
      resource: "integrations",
      details: {
        erpWebhookUrl: `https://example.test/${marker}`,
        telematicsWebhookUrl: "",
        ticketingWebhookUrl: ""
      }
    }
  });

  const session = await prisma.refreshSession.create({
    data: {
      userId: user.id,
      tenantId: tenant.id,
      tokenHash: `synthetic-${runId}-${marker}`,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000)
    }
  });

  return {
    tenantId: tenant.id,
    userId: user.id,
    token: signTenantAccessToken({ tenantId: tenant.id, userId: user.id, sessionId: session.id }),
    siteId: site.id,
    vehicleId: vehicle.id,
    customerId: customer.id,
    bookingId: booking.id,
    contractId: contract.id,
    vehiclePhotoId: photo.id,
    marker
  };
};

describe("black-box HTTP tenant isolation", () => {
  before(async () => {
    await prisma.$connect();
    await assertDatabaseMigrated();
    await cleanupRun();
    tenantA = await createTenantFixture("A");
    tenantB = await createTenantFixture("B");
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/api`;
  });

  after(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    try {
      await assertDatabaseMigrated();
      await cleanupRun();
    } catch {
      // If setup failed before migrations were available, there is nothing safe to clean up.
    }
    await prisma.$disconnect();
  });

  it("filters vehicle list by tenant and blocks cross-tenant vehicle mutation", async () => {
    const list = await jsonRequest("/master-data/vehicles?page=1&pageSize=50", tenantA.token);
    assert.equal(list.response.status, 200);
    assertPayloadDoesNotContain(list.body, tenantB.marker);

    const update = await jsonRequest(`/master-data/vehicles/${tenantB.vehicleId}`, tenantA.token, {
      method: "PATCH",
      body: JSON.stringify({ notes: `cross-tenant-write-${tenantA.marker}` })
    });
    assertForbiddenOrNotFound(update.response.status);

    const vehicleB = await prisma.vehicle.findUnique({ where: { id: tenantB.vehicleId }, select: { notes: true } });
    assert.notEqual(vehicleB?.notes, `cross-tenant-write-${tenantA.marker}`);
  });

  it("blocks cross-tenant rental customer access", async () => {
    const list = await jsonRequest("/rental-customers?page=1&pageSize=50", tenantA.token);
    assert.equal(list.response.status, 200);
    assertPayloadDoesNotContain(list.body, tenantB.marker);

    const direct = await jsonRequest(`/rental-customers/${tenantB.customerId}`, tenantA.token);
    assertForbiddenOrNotFound(direct.response.status);
  });

  it("blocks cross-tenant booking and contract access", async () => {
    const list = await jsonRequest("/rental-bookings?page=1&pageSize=50", tenantA.token);
    assert.equal(list.response.status, 200);
    assertPayloadDoesNotContain(list.body, tenantB.marker);

    const booking = await jsonRequest(`/rental-bookings/${tenantB.bookingId}`, tenantA.token);
    assertForbiddenOrNotFound(booking.response.status);

    const contract = await jsonRequest(`/rental-bookings/${tenantB.bookingId}/contract`, tenantA.token);
    assertForbiddenOrNotFound(contract.response.status);

    const originalBooking = await prisma.rentalBooking.findUnique({
      where: { id: tenantA.bookingId },
      select: { vehicleId: true }
    });
    assert.equal(originalBooking?.vehicleId, tenantA.vehicleId);

    const crossTenantUpdate = await jsonRequest(`/rental-bookings/${tenantA.bookingId}`, tenantA.token, {
      method: "PATCH",
      body: JSON.stringify({ vehicleId: tenantB.vehicleId })
    });
    assertForbiddenOrNotFound(crossTenantUpdate.response.status);
    assertPayloadDoesNotContain(crossTenantUpdate.body, tenantB.marker);

    const inactiveVehicle = await prisma.vehicle.create({
      data: {
        tenantId: tenantA.tenantId,
        siteId: tenantA.siteId,
        plate: `INA${runId.slice(-7).toUpperCase()}`,
        brand: "Inactive test vehicle",
        model: "Tenant A",
        year: 2024,
        isActive: false
      }
    });
    const deletedVehicle = await prisma.vehicle.create({
      data: {
        tenantId: tenantA.tenantId,
        siteId: tenantA.siteId,
        plate: `DEL${runId.slice(-7).toUpperCase()}`,
        brand: "Deleted test vehicle",
        model: "Tenant A",
        year: 2024,
        deletedAt: new Date()
      }
    });

    for (const vehicleId of [inactiveVehicle.id, deletedVehicle.id]) {
      const invalidUpdate = await jsonRequest(`/rental-bookings/${tenantA.bookingId}`, tenantA.token, {
        method: "PATCH",
        body: JSON.stringify({ vehicleId })
      });
      assert.equal(invalidUpdate.response.status, 404);
    }

    const bookingAfterRejectedUpdates = await prisma.rentalBooking.findUnique({
      where: { id: tenantA.bookingId },
      select: { vehicleId: true }
    });
    assert.equal(bookingAfterRejectedUpdates?.vehicleId, tenantA.vehicleId);

    const activeVehicle = await prisma.vehicle.create({
      data: {
        tenantId: tenantA.tenantId,
        siteId: tenantA.siteId,
        plate: `ACT${runId.slice(-7).toUpperCase()}`,
        brand: "Active test vehicle",
        model: "Tenant A",
        year: 2024,
        isActive: true
      }
    });
    const validUpdate = await jsonRequest(`/rental-bookings/${tenantA.bookingId}`, tenantA.token, {
      method: "PATCH",
      body: JSON.stringify({ vehicleId: activeVehicle.id })
    });
    assert.equal(validUpdate.response.status, 200);
    assert.equal((validUpdate.body as { vehicle?: { id?: string } }).vehicle?.id, activeVehicle.id);
    assertPayloadDoesNotContain(validUpdate.body, tenantB.marker);

    const persistedBooking = await prisma.rentalBooking.findUnique({
      where: { id: tenantA.bookingId },
      select: { vehicleId: true }
    });
    assert.equal(persistedBooking?.vehicleId, activeVehicle.id);
  });

  it("blocks cross-tenant upload download", async () => {
    const download = await jsonRequest(`/uploads/vehicle-photos/${tenantB.vehiclePhotoId}/file`, tenantA.token);
    assertForbiddenOrNotFound(download.response.status);
    assertPayloadDoesNotContain(download.body, tenantB.marker);
  });

  it("rejects a cross-tenant upload before staging or persistence", async () => {
    const beforeStaging = await listFiles(uploadStagingRootForTests());
    const beforeUploads = await listFiles(uploadRoot);
    const beforeObjects = await prisma.storedFileObject.count({ where: { tenantId: tenantA.tenantId } });
    const form = new FormData();
    form.append("files", new Blob([Buffer.from("synthetic-cross-tenant-upload")], { type: "image/png" }), "shared.png");

    const result = await multipartRequest(`/uploads/vehicles/${tenantB.vehicleId}/photos`, tenantA.token, form);
    assertForbiddenOrNotFound(result.response.status);
    assertPayloadDoesNotContain(result.body, tenantB.marker);

    assert.deepEqual(await listFiles(uploadStagingRootForTests()), beforeStaging);
    assert.deepEqual(await listFiles(uploadRoot), beforeUploads);
    assert.equal(
      await prisma.storedFileObject.count({ where: { tenantId: tenantA.tenantId } }),
      beforeObjects
    );
  });

  it("cleans the full staged batch when a later file fails validation", async () => {
    const beforeStaging = await listFiles(uploadStagingRootForTests());
    const beforeUploads = await listFiles(uploadRoot);
    const beforeObjects = await prisma.storedFileObject.count({ where: { tenantId: tenantA.tenantId } });
    const beforePhotos = await prisma.vehiclePhoto.count({ where: { vehicleId: tenantA.vehicleId } });
    const validPng = await sharp({
      create: { width: 2, height: 2, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } }
    }).png().toBuffer();
    const form = new FormData();
    form.append("files", new Blob([validPng], { type: "image/png" }), "first.png");
    form.append("files", new Blob([Buffer.from("not-a-png")], { type: "image/png" }), "second.png");

    const result = await multipartRequest(`/uploads/vehicles/${tenantA.vehicleId}/photos`, tenantA.token, form);
    assert.equal(result.response.status, 400);

    assert.deepEqual(await listFiles(uploadStagingRootForTests()), beforeStaging);
    assert.deepEqual(await listFiles(uploadRoot), beforeUploads);
    assert.equal(
      await prisma.storedFileObject.count({ where: { tenantId: tenantA.tenantId } }),
      beforeObjects
    );
    assert.equal(await prisma.vehiclePhoto.count({ where: { vehicleId: tenantA.vehicleId } }), beforePhotos);
  });

  it("keeps one referenced active logo under concurrent replacements", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "fleetum-logo-race-"));
    const buildFile = async (name: string, color: { r: number; g: number; b: number }) => {
      const filePath = path.join(directory, name);
      const payload = await sharp({
        create: { width: 2, height: 2, channels: 4, background: { ...color, alpha: 1 } }
      }).png().toBuffer();
      await fs.writeFile(filePath, payload);
      return {
        fieldname: "logo",
        originalname: name,
        encoding: "7bit",
        mimetype: "image/png",
        destination: directory,
        filename: name,
        path: filePath,
        size: payload.length
      } as Express.Multer.File;
    };

    try {
      const [first, second] = await Promise.all([
        buildFile("first.png", { r: 220, g: 20, b: 20 }),
        buildFile("second.png", { r: 20, g: 20, b: 220 })
      ]);
      const service = new TenantProfileService();
      const results = await Promise.allSettled([
        service.setLogo(tenantA.tenantId, tenantA.userId, first),
        service.setLogo(tenantA.tenantId, tenantA.userId, second)
      ]);
      assert.ok(results.some((result) => result.status === "fulfilled"));

      const branding = await prisma.tenantBranding.findUnique({ where: { tenantId: tenantA.tenantId } });
      assert.ok(branding?.logoFilePath);
      const objects = await prisma.storedFileObject.findMany({
        where: { tenantId: tenantA.tenantId, resourceType: "TenantBranding" },
        select: { storageKey: true, deletedAt: true }
      });
      const active = objects.filter((object) => object.deletedAt === null);
      assert.equal(active.length, 1);
      assert.equal(active[0]?.storageKey, branding?.logoFilePath);
      assert.equal(await storageProvider.exists(active[0]!.storageKey), true);
      for (const retired of objects.filter((object) => object.deletedAt !== null)) {
        assert.equal(await storageProvider.exists(retired.storageKey), false);
      }
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  describe("logos shared by branding and contract templates", () => {
    const company = "/tenant/branding/logo";
    const contract = "/contract-templates/default/logo";

    const uploadLogo = async (target: string, value: number) => {
      const png = await sharp({
        create: { width: 2, height: 2, channels: 4, background: { r: value, g: 100, b: 20, alpha: 1 } }
      }).png().toBuffer();
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "logo.png");
      const { response } = await multipartRequest(target, tenantB.token, form);
      assert.equal(response.status, 201);
    };

    const removeLogo = async (target: string) => {
      const { response } = await jsonRequest(target, tenantB.token, { method: "DELETE" });
      assert.equal(response.status, 200);
    };

    const assertStored = async (key: string, active: boolean) => {
      const object = await prisma.storedFileObject.findFirstOrThrow({
        where: { tenantId: tenantB.tenantId, storageKey: key }
      });
      assert.equal(object.deletedAt === null, active);
      assert.equal(await storageProvider.exists(key), active);
    };

    const inheritLogo = async () => {
      const tenantId = tenantB.tenantId;
      await uploadLogo(company, 10);
      const { logoFilePath: key } = await prisma.tenantBranding.findUniqueOrThrow({ where: { tenantId } });
      assert.ok(key);
      const response = await jsonRequest("/contract-templates/default", tenantB.token);
      assert.equal(response.response.status, 200);
      const template = await prisma.contractTemplate.findFirstOrThrow({ where: { tenantId, isDefault: true } });
      assert.equal(template.logoFilePath, key);
      assert.equal(template.logoMimeType, "image/png");
      return key;
    };

    afterEach(async () => {
      await prisma.contractTemplate.deleteMany({ where: { tenantId: tenantB.tenantId } });
    });

    for (const [first, last] of [[contract, company], [company, contract]]) {
      for (const action of ["replace", "remove"]) {
        it(`${action} ${first} keeps the inherited logo readable until its last reference is removed`, async () => {
          const key = await inheritLogo();
          const original = await storageProvider.read(key);
          if (action === "replace") await uploadLogo(first, 200);
          else await removeLogo(first);
          await assertStored(key, true);
          assert.deepEqual(await storageProvider.read(key), original);
          const tenantId = tenantB.tenantId;
          const branding = await prisma.tenantBranding.findUniqueOrThrow({ where: { tenantId } });
          const template = await prisma.contractTemplate.findFirstOrThrow({ where: { tenantId, isDefault: true } });
          assert.equal(last === company ? branding.logoFilePath : template.logoFilePath, key);
          const replacement = first === company ? branding.logoFilePath : template.logoFilePath;
          if (action === "replace") {
            assert.ok(replacement && replacement !== key);
            await assertStored(replacement, true);
          } else {
            assert.equal(replacement, null);
          }
          await removeLogo(last);
          await assertStored(key, false);
          await removeLogo(last);
          if (replacement) {
            await assertStored(replacement, true);
            await removeLogo(first);
            await assertStored(replacement, false);
          }
        });
      }
    }

    it("cannot retire another tenant's object and keeps the original on transaction rollback", async () => {
      const key = await inheritLogo();
      const tenantId = tenantB.tenantId;
      await assert.rejects(prisma.$transaction(async (tx) => {
        await tx.contractTemplate.updateMany({ where: { tenantId }, data: { logoFilePath: null } });
        await tx.tenantBranding.update({ where: { tenantId }, data: { logoFilePath: null } });
        assert.equal(await retireUnreferencedLogo(tx, tenantA.tenantId, key), null);
        assert.equal(await retireUnreferencedLogo(tx, tenantId, key), key);
        assert.equal(await retireUnreferencedLogo(tx, tenantId, key), null);
        throw new Error("Synthetic rollback");
      }, { isolationLevel: "Serializable" }), /Synthetic rollback/);
      await assertStored(key, true);
      await removeLogo(company);
      await removeLogo(contract);
      await assertStored(key, false);
    });

    it("initializes a single default template on concurrent first reads", async () => {
      await uploadLogo(company, 40);
      const tenantId = tenantB.tenantId;
      const reads = await Promise.all([1, 2].map(() => jsonRequest("/contract-templates/default", tenantB.token)));
      for (const result of reads) assert.equal(result.response.status, 200);
      const templates = await prisma.contractTemplate.findMany({ where: { tenantId, isDefault: true } });
      assert.equal(templates.length, 1);
      const key = templates[0].logoFilePath;
      assert.ok(key);
      await removeLogo(company);
      await assertStored(key, true);
      await removeLogo(contract);
      await assertStored(key, false);
    });

    it("preserves the logo while a non-default template still uses it", async () => {
      const key = await inheritLogo();
      await prisma.contractTemplate.create({
        data: { tenantId: tenantB.tenantId, name: "Second", content: "Example", isDefault: false, logoFilePath: key }
      });
      await removeLogo(company);
      await removeLogo(contract);
      await assertStored(key, true);
    });
  });

  it("does not leak cross-tenant data through stats and settings", async () => {
    const dashboard = await jsonRequest("/stats/dashboard", tenantA.token);
    assert.equal(dashboard.response.status, 200);
    assertPayloadDoesNotContain(dashboard.body, tenantB.marker);

    const profitability = await jsonRequest(`/stats/vehicles/profitability?vehicleId=${tenantB.vehicleId}`, tenantA.token);
    assertForbiddenOrNotFound(profitability.response.status);
    assertPayloadDoesNotContain(profitability.body, tenantB.marker);

    const settings = await jsonRequest("/settings/integrations", tenantA.token);
    assert.equal(settings.response.status, 200);
    assertPayloadDoesNotContain(settings.body, tenantB.marker);
  });

  it("does not leak cross-tenant audit logs", async () => {
    const audit = await jsonRequest("/audit/logs?page=1&pageSize=50", tenantA.token);
    assert.equal(audit.response.status, 200);
    assertPayloadDoesNotContain(audit.body, tenantB.marker);
  });
});
