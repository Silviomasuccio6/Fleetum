// The fleet calendar operates in Italian civil time, even on a UTC server.
const rome = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", hourCycle: "h23"
});
const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
export const deadlineReminderMinutes = 60;

// This UTC number is a civil-day key, not the instant of midnight in Rome.
export function deadlineDay(date: Date): number {
  const parts = Object.fromEntries(rome.formatToParts(date).map(p => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function firstSlot(day: number): number {
  // Italy's clock changes before 08:30. Read each day's offset at noon,
  // never carrying the preceding day's offset through a DST transition.
  const noon = new Date(day + 12 * hourMs);
  const localHour = Number(rome.formatToParts(noon).find(p => p.type === "hour")!.value);
  return day + (8.5 - (localHour - 12)) * hourMs;
}

export function createDeadlineScheduler(now: Date, reserved: Date[] = []) {
  const earliest = now.getTime() + deadlineReminderMinutes * 60_000;
  const today = deadlineDay(now);
  const occupied = new Set(reserved.map(date => date.getTime()));
  const slots = new Map<number, { first: number; index: number }>();

  return (anchor: Date) => {
    for (let day = Math.max(today, deadlineDay(anchor)); ; day += dayMs) {
      let cursor = slots.get(day);
      if (!cursor) {
        cursor = { first: firstSlot(day), index: 0 };
        slots.set(day, cursor);
      }
      while (cursor.index < 10) {
        const at = cursor.first + cursor.index++ * hourMs;
        if (at <= earliest || occupied.has(at)) continue;
        return { startAt: new Date(at), endAt: new Date(at + 45 * 60_000) };
      }
    }
  };
}

export function extractAutoDeadlineMarker(description: string | null | undefined) {
  const value = String(description ?? "");
  const match = value.match(/\[\[AUTO_(?:SCADENZA|VEICOLO)\|(KM|REVISION)\|([a-zA-Z0-9_\-]+)\]\]/);
  if (!match) return null;
  return {
    kind: match[1] as "KM" | "REVISION",
    vehicleId: match[2],
    marker: match[0]
  };
}
