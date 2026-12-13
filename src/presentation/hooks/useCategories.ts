'use client';

import { useQuery } from '@tanstack/react-query';
import { useServices } from '@/presentation/providers/ServicesProvider';
import { ListCategories } from '@/application/use-cases/categories/ListCategories';
import type { Category } from '@/domain/entities/Category';

export function useCategories(userId: string, initialData: Category[]) {
  const services = useServices();
  return useQuery({
    queryKey: ['categories', userId],
    queryFn: async () => {
      const useCase = new ListCategories(services().categories);
      return useCase.execute(userId);
    },
    initialData,
    staleTime: 30 * 1000,
  });
}
