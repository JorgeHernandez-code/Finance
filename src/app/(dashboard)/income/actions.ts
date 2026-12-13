'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/infrastructure/supabase/server';
import { SupabaseIncomeRepository } from '@/infrastructure/supabase/repositories/SupabaseIncomeRepository';
import {
  DeleteIncomeSource,
  RecordIncomeReceipt,
  SaveIncomeSource,
  SetIncomeStatus,
} from '@/application/use-cases/income/IncomeUseCases';
import type { IncomeReceiptDto, IncomeSourceDto } from '@/application/dto/income';
import type { IncomeStatus } from '@/domain/finance/snapshot';

export interface IncomeActionResult {
  error?: string;
  success?: boolean;
}

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado.');
  return { repo: new SupabaseIncomeRepository(supabase), userId: user.id };
}

function fail(error: unknown, fallback: string): IncomeActionResult {
  if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Datos inválidos.' };
  return { error: error instanceof Error ? error.message : fallback };
}

function refresh() {
  for (const path of ['/income', '/dashboard', '/plan', '/accounts', '/transactions'] as const)
    revalidatePath(path);
}

export async function saveIncomeSourceAction(
  input: IncomeSourceDto,
  id?: string
): Promise<IncomeActionResult> {
  try {
    const { repo, userId } = await session();
    await new SaveIncomeSource(repo).execute(userId, input, id);
  } catch (error) {
    return fail(error, 'No se pudo guardar el ingreso.');
  }
  refresh();
  return { success: true };
}

const statusSchema = z.enum(['active', 'pending_confirmation', 'paused', 'cancelled']);

export async function setIncomeStatusAction(id: string, status: IncomeStatus): Promise<IncomeActionResult> {
  try {
    const { repo, userId } = await session();
    await new SetIncomeStatus(repo).execute(userId, z.string().uuid().parse(id), statusSchema.parse(status));
  } catch (error) {
    return fail(error, 'No se pudo actualizar el ingreso.');
  }
  refresh();
  return { success: true };
}

export async function deleteIncomeSourceAction(id: string): Promise<IncomeActionResult> {
  try {
    const { repo, userId } = await session();
    await new DeleteIncomeSource(repo).execute(userId, z.string().uuid().parse(id));
  } catch (error) {
    return fail(error, 'No se pudo eliminar el ingreso.');
  }
  refresh();
  return { success: true };
}

/** El usuario confirma lo que recibió: crea el ingreso en la cuenta. */
export async function recordIncomeReceiptAction(input: IncomeReceiptDto): Promise<IncomeActionResult> {
  try {
    const { repo } = await session();
    await new RecordIncomeReceipt(repo).execute(input);
  } catch (error) {
    return fail(error, 'No se pudo registrar el ingreso.');
  }
  refresh();
  return { success: true };
}
