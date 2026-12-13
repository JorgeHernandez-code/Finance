'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListBudgets } from '@/application/use-cases/budgets/ListBudgets';
import type { Budget } from '@/domain/entities/Budget';

export function useBudgets(userId: string, initialData: Budget[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['budgets', userId],
    queryFn: async () => {
      return new ListBudgets(services().budgets).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
