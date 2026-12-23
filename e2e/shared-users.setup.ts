import { test as setup } from '@playwright/test';
import { ensureSharedUser, SHARED_SLOTS } from './fixtures/sharedUsers';

// Runs once before the real-backend project: makes sure users A, B and C have live sessions,
// signing up at most three users (the backend allows five per address per hour, DEC-303).
setup('shared users A, B and C have live sessions', async ({ baseURL }) => {
  for (const slot of SHARED_SLOTS) await ensureSharedUser(baseURL as string, slot);
});
