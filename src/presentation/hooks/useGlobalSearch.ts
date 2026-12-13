'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { GlobalSearch } from '@/application/use-cases/search/GlobalSearch';

/** `enabled` corta la query antes de los 2 caracteres mínimos del schema — evita un round-trip que sabemos que va a fallar. */
export function useGlobalSearch(userId: string, query: string) {
  const trimmed = query.trim();

  const services = useServices();

  return useQuery({
    queryKey: ['global-search', userId, trimmed],
    queryFn: async () => {
      return new GlobalSearch(services().search).execute(userId, trimmed);
    },
    enabled: trimmed.length >= 2,
    staleTime: 10 * 1000,
  });
}
