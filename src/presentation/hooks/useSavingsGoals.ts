'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListSavingsGoals } from '@/application/use-cases/savings/ListSavingsGoals';
import type { SavingsGoal } from '@/domain/entities/SavingsGoal';

export function useSavingsGoals(userId: string, initialData: SavingsGoal[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['savings-goals', userId],
    queryFn: async () => {
      return new ListSavingsGoals(services().savingsGoals).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
