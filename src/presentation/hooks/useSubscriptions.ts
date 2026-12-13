'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListSubscriptions } from '@/application/use-cases/subscriptions/ListSubscriptions';
import type { Subscription } from '@/domain/entities/Subscription';

export function useSubscriptions(userId: string, initialData: Subscription[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['subscriptions', userId],
    queryFn: async () => {
      return new ListSubscriptions(services().subscriptions).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
