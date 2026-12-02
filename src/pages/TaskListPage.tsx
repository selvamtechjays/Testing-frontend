import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  isQuickAddBusy,
  quickAddMessage,
  useQuickAdd,
  type QuickAddPhase,
} from '../ai/useQuickAdd';
import { AddTaskForm } from '../components/AddTaskForm';
import { DraftPreviewCard } from '../components/DraftPreviewCard';
import { FailureNotice } from '../components/FailureNotice';
import { FeedbackPrompt } from '../components/FeedbackPrompt';
import { ManageTagsPanel } from '../components/ManageTagsPanel';
import { OverdueSummary } from '../components/OverdueSummary';
import { QuickAddBox } from '../components/QuickAddBox';
import { StatusMessage } from '../components/StatusMessage';
import { TaskFilterBar } from '../components/TaskFilterBar';
import { TaskList } from '../components/TaskList';
import { SearchLiveRegion, TaskSearch } from '../components/TaskSearch';
import {
  TaskListEmpty,
  TaskListFilterNoMatch,
  TaskListLoading,
  TaskListNoMatch,
  TaskListSearchFailed,
} from '../components/TaskListStates';
import { UndoMessage } from '../components/UndoMessage';
import { useAuth } from '../auth/AuthContext';
import { copy } from '../copy';
import { FailureNoticeProvider, useFailureNotice } from '../lib/FailureNoticeContext';
import { filtersActive } from '../tasks/listFilters';
import { TasksProvider } from '../tasks/TasksProvider';
import type { ListStatus } from '../tasks/tasksContext';
import { tagsForIds } from '../tasks/taskState';
import { useTasks } from '../tasks/useTasks';

/** The Manage tags panel, mounted only while it is open so it reads the tags afresh each time. */
function ManageTags({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { tags, updateTag, deleteTag, freshTaskCount, refreshTags } = useTasks();
  if (!open) return null;
  return (
    <ManageTagsPanel
      tags={tags}
      onUpdate={updateTag}
      onDelete={deleteTag}
      onFreshCount={freshTaskCount}
      onRefresh={refreshTags}
      onClose={onClose}
    />
  );
}

interface BodyProps {
  /** The Manage tags panel is open; a row panel opening closes it. */
  managing: boolean;
  onRowPanelOpened: () => void;
}

function Body({ managing, onRowPanelOpened }: BodyProps) {
  const {
    tasks,
    status,
    today,
    filtersApplied,
    toggleStatus,
    editTitle,
    changeDueDate,
    changePriority,
    changeNotes,
    tags,
    tagsStatus,
    refreshTags,
    changeTags,
    createTagAndTick,
    selectTag,
    startDelete,
    retrySearch,
    clearFilters,
  } = useTasks();
  if (status === 'loading') return <TaskListLoading />;
  if (status === 'loadFailed')
    return <StatusMessage kind="alert">{copy.tasksLoadFailed}</StatusMessage>;
  if (status === 'searchFailed') return <TaskListSearchFailed onRetry={retrySearch} />;
  if (status === 'noMatch')
    return filtersApplied ? <TaskListFilterNoMatch onClear={clearFilters} /> : <TaskListNoMatch />;
  if (status === 'empty') return <TaskListEmpty />;
  return (
    <TaskList
      tasks={tasks}
      today={today}
      onToggle={toggleStatus}
      onEditTitle={editTitle}
      onChangeDueDate={changeDueDate}
      onChangePriority={changePriority}
      onChangeNotes={changeNotes}
      onDelete={startDelete}
      tags={tags}
      tagsStatus={tagsStatus}
      onChangeTags={changeTags}
      onCreateTag={createTagAndTick}
      onRetryTags={() => void refreshTags()}
      onSelectTag={selectTag}
      manageOpen={managing}
      onRowPanelOpened={onRowPanelOpened}
    />
  );
}

/** What a screen reader hears once a search or filter settles: the match count, or that nothing matched. */
function announcement(
  status: ListStatus,
  narrowed: { search: boolean; filters: boolean },
  searching: boolean,
  count: number,
): string {
  if (status === 'noMatch' && !searching) {
    return narrowed.filters ? copy.filtersNoMatch : copy.searchNoMatch;
  }
  if (status === 'populated' && (narrowed.search || narrowed.filters) && !searching) {
    return copy.searchResultCount(count);
  }
  return '';
}

interface FilterToolsProps {
  managing: boolean;
  onToggleManage: () => void;
  onCloseManage: () => void;
  manageRef: RefObject<HTMLButtonElement | null>;
}

/** Search, the filter bar (with its Manage tags button), the panel it opens, and the overdue summary. */
function FilterTools({ managing, onToggleManage, onCloseManage, manageRef }: FilterToolsProps) {
  const { search, setSearch, filters, setFilter, clearFilters, tags, overdueCount } = useTasks();
  // Overdue tasks are always pending, so the summary also clears a Completed status (DEC-234).
  const showOverdue = () => {
    setFilter('status', 'all');
    setFilter('due', 'overdue');
  };
  return (
    <>
      <TaskSearch value={search} onChange={setSearch} />
      <TaskFilterBar
        filters={filters}
        onChange={setFilter}
        onClear={clearFilters}
        active={filtersActive(filters)}
        tags={tags}
        manage={{ open: managing, onToggle: onToggleManage, ref: manageRef }}
      />
      <ManageTags open={managing} onClose={onCloseManage} />
      <OverdueSummary count={overdueCount} onSelect={showOverdue} />
    </>
  );
}

const SETTLED_PHASES: ReadonlySet<QuickAddPhase> = new Set(['idle', 'done']);

/**
 * Puts focus where the person's hands should go next (DEC-345): a draft that could not be made sends
 * them to the normal add form, and anything that ends the flow after a request returns them to the
 * box, whose input was disabled and lost focus. The card and the prompt focus themselves.
 */
function useQuickAddFocus(
  phase: QuickAddPhase,
  boxRef: RefObject<HTMLInputElement | null>,
  addFormRef: RefObject<HTMLInputElement | null>,
) {
  const before = useRef(phase);
  useEffect(() => {
    const was = before.current;
    before.current = phase;
    if (was === phase) return;
    if (phase === 'needs_human') addFormRef.current?.focus();
    else if (SETTLED_PHASES.has(phase) && !SETTLED_PHASES.has(was)) boxRef.current?.focus();
  }, [phase, boxRef, addFormRef]);
}

type Quick = ReturnType<typeof useQuickAdd>;

/** Below the box: the draft card, its editor, or the feedback prompt, by the hook's state. */
function QuickAddSurface({ quick }: { quick: Quick }) {
  const { tasks, tags, today } = useTasks();
  const { state } = quick;
  const { draft, phase } = state;
  const busy = isQuickAddBusy(phase);
  if (draft === null) return null;
  if (phase === 'feedback') {
    return (
      <FeedbackPrompt
        draft={draft}
        tags={tags}
        today={today}
        status={state.feedback}
        onSend={(body) => void quick.sendFeedback(body)}
        onDismiss={quick.dismissFeedback}
      />
    );
  }
  if (state.editing) {
    return (
      <AddTaskForm
        today={today}
        initial={{ title: draft.title, dueDate: draft.dueDate, priority: draft.priority }}
        readOnlyTags={tagsForIds(tags, draft.tagIds)}
        onSubmitOverride={(values) => void quick.confirm(values)}
        onCancel={quick.cancelEdit}
        busy={busy}
      />
    );
  }
  const duplicate = tasks.find((task) => task.id === draft.possibleDuplicateOf)?.title ?? null;
  return (
    <DraftPreviewCard
      draft={draft}
      tags={tags}
      duplicateTitle={duplicate}
      onConfirm={() => void quick.confirm()}
      onEdit={quick.startEdit}
      onDiscard={() => void quick.discard()}
      busy={busy}
    />
  );
}

/** The quick-add box, and below it the card, the draft editor or the feedback prompt (DEC-342). */
function QuickAdd({ addFormRef }: { addFormRef: RefObject<HTMLInputElement | null> }) {
  const { adoptTask } = useTasks();
  const quick = useQuickAdd({ adopt: adoptTask });
  const boxRef = useRef<HTMLInputElement>(null);
  const { state } = quick;
  useQuickAddFocus(state.phase, boxRef, addFormRef);
  const message = quickAddMessage(state);
  return (
    <>
      <QuickAddBox
        value={state.text}
        onChange={quick.setText}
        onSubmit={() => void quick.submit()}
        busy={isQuickAddBusy(state.phase)}
        message={message.text}
        isError={message.isError}
        inputRef={boxRef}
      />
      <QuickAddSurface quick={quick} />
    </>
  );
}

function Content() {
  const { tasks, status, addTask, deletePending, undoDelete } = useTasks();
  const { searching, searchApplied, filtersApplied, today } = useTasks();
  const { message, dismiss } = useFailureNotice();
  const [managing, setManaging] = useState(false);
  const manageRef = useRef<HTMLButtonElement>(null);
  const addFormRef = useRef<HTMLInputElement>(null);
  const closeManage = () => {
    setManaging(false);
    manageRef.current?.focus();
  };
  // Only a list that loaded can take an add: while loading it would race the load, and after a
  // failed load or failed search an added task would never appear.
  const canAdd = status === 'empty' || status === 'populated' || status === 'noMatch';
  // Search and filters need a list to narrow: not during the first load, nor after it failed.
  const canSearch = status !== 'loading' && status !== 'loadFailed';
  return (
    <>
      <div className="page-header">
        <h1>{copy.homeHeading}</h1>
        <p className="page-intro">{copy.homeIntro}</p>
      </div>
      {canAdd ? <QuickAdd addFormRef={addFormRef} /> : null}
      {canAdd ? (
        <AddTaskForm onAdd={(task) => void addTask(task)} today={today} inputRef={addFormRef} />
      ) : null}
      {canSearch ? (
        <FilterTools
          managing={managing}
          onToggleManage={() => setManaging((was) => !was)}
          onCloseManage={closeManage}
          manageRef={manageRef}
        />
      ) : null}
      <SearchLiveRegion
        message={announcement(
          status,
          { search: searchApplied, filters: filtersApplied },
          searching,
          tasks.length,
        )}
      />
      <FailureNotice message={message} onDismiss={dismiss} />
      <UndoMessage visible={deletePending} onUndo={undoDelete} />
      <div aria-busy={searching}>
        <Body managing={managing} onRowPanelOpened={() => setManaging(false)} />
      </div>
    </>
  );
}

/**
 * The signed-in home (PAGE-TASK-01). Keyed by user so a different person never sees the previous
 * person's list: the providers remount and the in-memory list starts empty (AC-10).
 */
export function TaskListPage() {
  const { user } = useAuth();
  return (
    <FailureNoticeProvider key={user?.id ?? 'none'}>
      <TasksProvider userId={user?.id}>
        <Content />
      </TasksProvider>
    </FailureNoticeProvider>
  );
}
