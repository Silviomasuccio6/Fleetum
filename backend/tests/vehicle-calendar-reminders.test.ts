import assert from "node:assert/strict";
import test from "node:test";
import { NotificationsService } from "../src/application/services/notifications-service.js";

function inbox(kind: "KM" | "REVISION", otherAlerts = 0) {
  const now = new Date();
  const service = new NotificationsService({
    listOpenStoppages: async () => [],
    listFailedReminders: async () => [],
    listInvitedUsers: async () => Array.from({length: otherAlerts}, (_, i) => ({
      id: String(i), firstName: "QA", lastName: "Test", email: "qa@example.invalid", createdAt: now
    })),
    listDueVehicleReminders: async () => [{
      id: "timed", vehicleId: "car", title: "Test", description: "Test", kind,
      createdAt: new Date(+now - 1000)
    }],
    listVehicleDeadlineCandidates: async () => [{
      id: "car", plate: "QA100AA", site: {name: "QA"}, brand: "QA", model: "QA",
      revisionDueAt: new Date(+now - 86400000), currentKm: 19900, maintenanceIntervalKm: 20000,
      maintenances: [], updatedAt: now
    }]
  });
  return service.inbox("tenant", "owner");
}

test("a scheduled service does not hide a different inspection warning on the same vehicle", async () => {
  const rows = await inbox("KM");
  assert.equal(rows.length, 2);
  assert.match(rows.find(row => row?.type === "VEHICLE_DEADLINE")?.title ?? "", /revisione scaduta/);
});

test("a scheduled inspection does not hide a different maintenance warning", async () => {
  const rows = await inbox("REVISION");
  assert.equal(rows.length, 2);
  assert.match(rows.find(row => row?.type === "VEHICLE_DEADLINE")?.title ?? "", /manutenzione km/);
});

test("the 50 item limit cannot bury the imminent reminder under newer ordinary items", async () => {
  const rows = await inbox("KM", 55);
  assert.equal(rows.length, 50);
  assert.equal(rows[0]?.id, "timed");
});
