'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListClients } from '@/application/use-cases/clients/ListClients';
import type { Client } from '@/domain/entities/Client';

export function useClients(userId: string, initialData: Client[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['clients', userId],
    queryFn: async () => {
      return new ListClients(services().clients).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
