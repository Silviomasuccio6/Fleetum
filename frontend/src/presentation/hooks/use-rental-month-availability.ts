import { useCallback, useEffect, useRef, useState } from "react";
import { rentalBookingsUseCases } from "../../application/usecases/rental-bookings-usecases";

type Input = {
  month: string;
  siteId?: string;
  search?: string;
  refreshKey?: number;
};

type MonthAvailabilityResponse = Awaited<ReturnType<typeof rentalBookingsUseCases.monthAvailability>>;

const emptyAvailability: Pick<MonthAvailabilityResponse, "data" | "summary"> = {
  data: [],
  summary: { totalVehicles: 0, availableVehicles: 0, bookedVehicles: 0, occupancyRate: 0 }
};

export const useRentalMonthAvailability = ({ month, siteId, search, refreshKey }: Input) => {
  const requestVersion = useRef(0);
  const requestKey = JSON.stringify([month, siteId, search, refreshKey]);
  const [response, setResponse] = useState<{
    key: string;
    result: MonthAvailabilityResponse | null;
    error: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setResponse(null);
    try {
      const result = await rentalBookingsUseCases.monthAvailability({ month, siteId, search });
      if (version === requestVersion.current) setResponse({ key: requestKey, result, error: null });
    } catch (e) {
      if (version === requestVersion.current) {
        setResponse({ key: requestKey, result: null, error: (e as Error).message });
      }
    }
  }, [month, siteId, search, requestKey]);

  useEffect(() => {
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  // A result for the previous filter must not appear as availability for the new one.
  const current = response?.key === requestKey ? response : null;
  return {
    loading: current === null,
    error: current?.error ?? null,
    data: current?.result?.data ?? emptyAvailability.data,
    summary: current?.result?.summary ?? emptyAvailability.summary,
    reload: load
  };
};
