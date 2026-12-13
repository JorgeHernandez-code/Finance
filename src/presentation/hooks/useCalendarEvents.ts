'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { GetCalendarEvents } from '@/application/use-cases/calendar/GetCalendarEvents';
import type { CalendarEvent } from '@/domain/entities/CalendarEvent';

/**
 * `initialData` solo aplica al mes calculado server-side (initialFrom/initialTo);
 * para cualquier otro mes se pasa `undefined` explícitamente (no un valor
 * "reciclado") para no sembrar el cache de un mes con eventos de otro —
 * mismo criterio que useReportSummary.
 */
export function useCalendarEvents(
  userId: string,
  from: string,
  to: string,
  initialRange: { from: string; to: string },
  initialData: CalendarEvent[]
) {
  const isInitialRange = from === initialRange.from && to === initialRange.to;

  const services = useServices();

  return useQuery({
    queryKey: ['calendar-events', userId, from, to],
    queryFn: async () => {
      return new GetCalendarEvents(services().calendar).execute(userId, { from, to });
    },
    initialData: isInitialRange ? initialData : undefined,
    placeholderData: (previous) => previous,
    staleTime: 30 * 1000,
  });
}
