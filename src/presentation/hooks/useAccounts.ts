'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListAccounts } from '@/application/use-cases/accounts/ListAccounts';
import type { Account } from '@/domain/entities/Account';

export function useAccounts(userId: string, initialData: Account[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['accounts', userId],
    queryFn: async () => {
      return new ListAccounts(services().accounts).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
