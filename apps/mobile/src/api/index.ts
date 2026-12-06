import { createMockApi } from './mock';
import type { StudentApi } from './types';

/**
 * The backend the app talks to. Only the mock exists so far; swap in the Supabase implementation
 * here once the Edge Functions are deployed.
 */
export const api: StudentApi = createMockApi();
export const isMockApi = true;

export * from './types';
