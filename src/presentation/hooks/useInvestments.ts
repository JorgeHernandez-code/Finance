'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListInvestments } from '@/application/use-cases/investments/ListInvestments';
import type { Investment } from '@/domain/entities/Investment';

export function useInvestments(userId: string, initialData: Investment[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['investments', userId],
    queryFn: async () => {
      return new ListInvestments(services().investments).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
