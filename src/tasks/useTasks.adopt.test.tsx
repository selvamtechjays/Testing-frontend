// tier: integration
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FailureNoticeProvider } from '../lib/FailureNoticeContext';
import { buildTask } from '../test/builders/task';
import { listTasksWith, recordListQueries } from '../test/mocks/tasks';
import { server } from '../test/mocks/server';
import { TasksProvider } from './TasksProvider';
import { useTasks } from './useTasks';

const LONG_AGO = '2000-01-01';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <FailureNoticeProvider>
      <TasksProvider>{children}</TasksProvider>
    </FailureNoticeProvider>
  );
}

async function loaded(existing = [buildTask({ title: 'Existing' })]) {
  server.use(listTasksWith(existing));
  const view = renderHook(() => useTasks(), { wrapper });
  await waitFor(() => expect(view.result.current.status).toBe('populated'));
  return view;
}

describe('adoptTask (DEC-346)', () => {
  it('puts a saved task at the top of the list with no request', async () => {
    const view = await loaded();
    const queries = recordListQueries();
    act(() => view.result.current.adoptTask(buildTask({ id: 'adopted', title: 'Pay rent' })));
    expect(view.result.current.tasks.map((task) => task.title)).toEqual(['Pay rent', 'Existing']);
    expect(queries).toEqual([]);
  });

  it('moves the overdue count for an overdue pending task, as a normal add does', async () => {
    const view = await loaded();
    expect(view.result.current.overdueCount).toBe(0);
    act(() =>
      view.result.current.adoptTask(buildTask({ id: 'late', title: 'Late', dueDate: LONG_AGO })),
    );
    expect(view.result.current.overdueCount).toBe(1);
  });

  it('leaves the overdue count alone for a task that is not overdue', async () => {
    const view = await loaded();
    act(() => view.result.current.adoptTask(buildTask({ id: 'later', dueDate: '2999-01-01' })));
    act(() => view.result.current.adoptTask(buildTask({ id: 'none', dueDate: null })));
    expect(view.result.current.overdueCount).toBe(0);
  });

  it('never lists the same task twice', async () => {
    const view = await loaded();
    const task = buildTask({ id: 'once', title: 'Once', dueDate: LONG_AGO });
    act(() => view.result.current.adoptTask(task));
    act(() => view.result.current.adoptTask(task));
    expect(view.result.current.tasks.filter((row) => row.id === 'once')).toHaveLength(1);
  });

  it('remembers the task as saved, so a later tick moves the overdue count back', async () => {
    const view = await loaded();
    const late = buildTask({ id: 'late', title: 'Late', dueDate: LONG_AGO });
    server.use(
      http.patch('/api/tasks/:id', () =>
        HttpResponse.json({ task: { ...late, status: 'completed' } }),
      ),
    );
    act(() => view.result.current.adoptTask(late));
    expect(view.result.current.overdueCount).toBe(1);
    await act(async () => {
      await view.result.current.toggleStatus('late');
    });
    expect(view.result.current.overdueCount).toBe(0);
  });
});
