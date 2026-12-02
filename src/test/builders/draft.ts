import type { Draft } from '../../api/types';

// Plain TS builder: sensible defaults, override only what the test cares about.
let sequence = 0;

export function buildDraft(overrides: Partial<Draft> = {}): Draft {
  sequence += 1;
  return {
    id: `draft-${sequence}`,
    title: `Draft ${sequence}`,
    dueDate: null,
    priority: 'medium',
    tagIds: [],
    possibleDuplicateOf: null,
    status: 'ready',
    traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
    ...overrides,
  };
}
