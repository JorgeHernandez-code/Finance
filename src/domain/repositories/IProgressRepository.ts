import type { HealthScore, StoredHealthSnapshot } from '@/domain/finance/healthScore';
import type { PendingXp } from '@/domain/finance/progress';

export type XpGrant = Omit<PendingXp, 'sourceType'> & { sourceType: PendingXp['sourceType'] | 'lesson' };

export interface LessonProgressRecord {
  attempts: number;
  quiz_passed: boolean;
  completed_at: string | null;
  exercise_response: string | null;
}

/** Check-ins, lecciones, XP e historial del índice de salud financiera. */
export interface IProgressRepository {
  recordCheckin(userId: string, actionKey: string, periodStart: string, notes?: string | null): Promise<void>;
  grantXp(userId: string, events: XpGrant[]): Promise<void>;
  getLessonProgress(userId: string, lessonId: string): Promise<LessonProgressRecord | null>;
  saveLessonAttempt(
    userId: string,
    lessonId: string,
    exerciseResponse: string,
    passed: boolean,
    previousAttempts: number
  ): Promise<void>;
  listHealthSnapshots(userId: string): Promise<StoredHealthSnapshot[]>;
  saveHealthSnapshot(userId: string, score: HealthScore, isFinal: boolean): Promise<void>;
}
