'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { GetProfile } from '@/application/use-cases/profile/GetProfile';
import type { Profile } from '@/domain/entities/Profile';

export function useProfile(userId: string, initialData: Profile) {
  const services = useServices();
  return useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      return new GetProfile(services().profile).execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
