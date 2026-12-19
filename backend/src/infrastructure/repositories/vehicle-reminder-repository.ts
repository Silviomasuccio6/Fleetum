import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { deadlineReminderMinutes, extractAutoDeadlineMarker } from "../../application/services/vehicle-deadline-slots.js";
import { resolveSiteAccess } from "../../domain/policies/site-access.js";
import { visibleVehicleWhere } from "./resource-site-scope.js";
import type { CalendarSource } from "./calendar-event-scope.js";

export const vehicleReminderType = "VEHICLE_CALENDAR_REMINDER";
const leadMs = deadlineReminderMinutes * 60_000;
const rome = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
});

export const dueTasks = (now: Date) => ({
  type: "TASK", calendarId: "work", allDay: false, reminder: deadlineReminderMinutes,
  userId: { not: null }, startAt: { gt: now, lte: new Date(now.getTime() + leadMs) }
});

// Both the bell and the email worker use the authenticated source binding.
// Neither a title nor a marker copied into a personal event grants access.
export async function dueVehicleReminders(
  db: Prisma.TransactionClient, tenantId: string, now: Date,
  filter: { userId: string; eventId?: string } | { afterId?: string; take: number }
) {
  const personal = "userId" in filter;
  const events = await db.calendarEvent.findMany({
    where: {
      tenantId, ...dueTasks(now),
      ...(personal ? { userId: filter.userId, id: filter.eventId } : filter.afterId ? { id: { gt: filter.afterId } } : {})
    },
    select: { id: true, userId: true, description: true, startAt: true },
    orderBy: { id: "asc" }, take: personal ? undefined : filter.take
  });
  const marked = events.flatMap(event => {
    const marker = extractAutoDeadlineMarker(event.description);
    return marker && event.userId ? [{ ...marker, eventId: event.id, userId: event.userId, startAt: event.startAt }] : [];
  });
  const cursor = !personal && events.length === filter.take ? events.at(-1)?.id : undefined;
  if (!marked.length) return { reminders: [], cursor };

  const userIds = [...new Set(marked.map(row => row.userId))];
  const [bindings, vehicles, owners] = await Promise.all([
    db.auditLog.findMany({
      where: { tenantId, action: "CALENDAR_SOURCE_V1", resource: "CalendarEvent",
        userId: { in: userIds }, resourceId: { in: marked.map(row => row.eventId) } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], distinct: ["resourceId", "userId"],
      select: { userId: true, resourceId: true, details: true }
    }),
    db.vehicle.findMany({
      where: { ...visibleVehicleWhere(tenantId), id: { in: marked.map(row => row.vehicleId) },
        isActive: true, site: { is: { tenantId, isActive: true, deletedAt: null } } },
      select: { id: true, plate: true, siteId: true }
    }),
    db.user.findMany({
      where: { tenantId, id: { in: userIds }, status: "ACTIVE", deletedAt: null,
        tenant: { is: { isActive: true, deletedAt: null } } },
      select: { id: true, email: true, tenantId: true,
        assignedSite: { select: { id: true, tenantId: true, isActive: true, deletedAt: true } },
        roles: { select: { role: { select: { key: true,
          permissions: { select: { permission: { select: { key: true } } } }
        } } } }
      }
    })
  ]);
  const sources = new Map(bindings.map(b => [JSON.stringify([b.userId, b.resourceId]), b.details as CalendarSource | null]));
  const fleet = new Map(vehicles.map(v => [v.id, v]));
  const authorized = new Map(owners.flatMap(owner => {
    const roles = owner.roles.map(r => r.role.key);
    const permissions = new Set(owner.roles.flatMap(r => r.role.permissions.map(p => p.permission.key)));
    if (!roles.includes("ADMIN") && !["vehicles:read", "stoppages:read", "dashboard:read"].every(p => permissions.has(p))) return [];
    return [[owner.id, { email: owner.email, scope: resolveSiteAccess({ ...owner, roles }) }] as const];
  }));
  const reminders = marked.flatMap(row => {
    const source = sources.get(JSON.stringify([row.userId, row.eventId]));
    const vehicle = fleet.get(row.vehicleId);
    const owner = authorized.get(row.userId);
    if (!vehicle || !owner || source?.version !== 1 || source.kind !== "vehicle_deadline" ||
        source.source !== "deadline" || source.vehicleId !== vehicle.id || source.siteId !== vehicle.siteId ||
        (!owner.scope.allSites && !owner.scope.siteIds.includes(vehicle.siteId))) return [];
    // A resync changes updatedAt and writes a new binding, but is still the same occurrence.
    const key = createHash("sha256").update(JSON.stringify([
      tenantId, row.userId, vehicle.id, row.kind, row.startAt
    ])).digest("hex");
    return [{
      key: "vehicle-calendar-" + key, tenantId, userId: row.userId, eventId: row.eventId,
      startAt: row.startAt, dueAt: new Date(row.startAt.getTime() - leadMs), when: rome.format(row.startAt),
      kind: row.kind, vehicleId: vehicle.id, siteId: vehicle.siteId, plate: vehicle.plate, email: owner.email,
      action: row.kind === "KM" ? "Programmare tagliando" : "Programmare revisione"
    }];
  });
  return { reminders: [...new Map(reminders.map(row => [row.key, row])).values()], cursor };
}

export type VehicleReminder = Awaited<ReturnType<typeof dueVehicleReminders>>["reminders"][number];
