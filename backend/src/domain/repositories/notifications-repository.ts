export type NotificationStoppageRow = {
  id: string;
  openedAt: Date;
  status: string;
  vehicle: { plate: string };
  site: { name: string };
  workshop: { name: string };
};

export type NotificationReminderRow = {
  id: string;
  recipient: string;
  errorMessage: string | null;
  sentAt: Date;
};

export type NotificationInvitedUserRow = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  createdAt: Date;
};

export type NotificationVehicleDeadlineRow = {
  id: string;
  plate: string;
  brand: string;
  model: string;
  updatedAt: Date;
  currentKm: number | null;
  maintenanceIntervalKm: number | null;
  revisionDueAt: Date | null;
  site: { name: string };
  maintenances: Array<{ performedAt: Date; kmAtService: number | null }>;
};

export type NotificationVehicleReminderRow = {
  id: string;
  vehicleId: string;
  kind: "KM" | "REVISION";
  title: string;
  description: string;
  createdAt: Date;
};

export interface NotificationsRepository {
  listDueVehicleReminders(tenantId: string, userId: string, now: Date): Promise<NotificationVehicleReminderRow[]>;
  listOpenStoppages(tenantId: string, take: number): Promise<NotificationStoppageRow[]>;
  listFailedReminders(tenantId: string, take: number): Promise<NotificationReminderRow[]>;
  listInvitedUsers(tenantId: string, take: number): Promise<NotificationInvitedUserRow[]>;
  listVehicleDeadlineCandidates(tenantId: string, take: number): Promise<NotificationVehicleDeadlineRow[]>;
}
