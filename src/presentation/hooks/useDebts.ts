'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListDebts } from '@/application/use-cases/debts/ListDebts';
import type { Debt } from '@/domain/entities/Debt';

export function useDebts(userId: string, initialData: Debt[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['debts', userId],
    queryFn: async () => {
      return new ListDebts(services().debts).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
