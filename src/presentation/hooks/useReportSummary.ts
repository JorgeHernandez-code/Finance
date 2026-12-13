'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { GetYearlyReport } from '@/application/use-cases/reports/GetYearlyReport';
import type { ReportSummary } from '@/domain/entities/Report';

/**
 * `initialData` cubre el año por defecto (calculado server-side en page.tsx);
 * `placeholderData` mantiene el reporte anterior visible mientras carga el
 * año recién seleccionado, en vez de parpadear a vacío (mismo patrón que
 * useTransactions).
 */
export function useReportSummary(
  userId: string,
  year: number,
  initialYear: number,
  initialData: ReportSummary
) {
  const services = useServices();
  return useQuery({
    queryKey: ['report', userId, year],
    queryFn: async () => {
      return new GetYearlyReport(services().reports).execute(userId, year);
    },
    initialData: year === initialYear ? initialData : undefined,
    placeholderData: (previous) => previous,
    staleTime: 30 * 1000,
  });
}
