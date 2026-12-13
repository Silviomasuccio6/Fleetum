/** A release can pause optional measurement on every app route. */
export const statisticsEnabled = import.meta.env?.VITE_FLEETUM_STATISTICS_ENABLED !== "false";
