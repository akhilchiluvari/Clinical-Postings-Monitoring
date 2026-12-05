import { createLocalRepository } from './local-repository';
import type { Repository } from './repository';

/** The active data source. Replace with a Supabase-backed Repository when the backend exists. */
export const repository: Repository = createLocalRepository();
