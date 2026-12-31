import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ActionsPanel } from "@/features/personal/actions-panel";
import { usePersonalI18n } from "@/features/personal/context";
import { PersonalLayout } from "@/features/personal/PersonalLayout";
import {
  ConfirmDialog,
  ErrorBlock,
  Field,
  InlineNotice,
  LoadingBlock,
  MiniEmpty,
  Modal,
  PriorityBadge,
  SegmentedTabs,
  TaskStatusBadge,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  createTask,
  deleteTask,
  errorMessage,
  getClientTimeZone,
  listTasks,
  updateTask,
  type PersonalTask,
  type TaskInput,
  type TaskListParams,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/personal/api";
import { TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/personal/constants";
import {
  addMonthsToMonthString,
  dateInputValue,
  monthLabel,
  timeInputValue,
} from "@/lib/personal/format";
import {
  addDaysToDateString,
  buildMonthGrid,
  dateStringInTz,
  localDateTimeToUtcIso,
  todayInTz,
} from "@/lib/personal/timezone";

type TaskView = "all" | "today" | "upcoming" | "completed";
type TaskLayout = "list" | "board" | "calendar";
type TaskSort = NonNullable<TaskListParams["sort"]>;

const BOARD_COLUMNS: Array<{ status: TaskStatus; labelKey: string }> = [
  { status: "pending", labelKey: "tasks.status.pending" },
  { status: "in_progress", labelKey: "tasks.status.in_progress" },
  { status: "completed", labelKey: "tasks.status.completed" },
];

function isOverdue(task: PersonalTask): boolean {
  if (!task.dueAt) return false;
  if (task.status === "completed" || task.status === "archived") return false;
  return new Date(task.dueAt).getTime() < Date.now();
}

export default function PersonalTasksPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);

  // Filters & layout
  const [view, setView] = useState<TaskView>("all");
  const [layout, setLayout] = useState<TaskLayout>("list");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [sort, setSort] = useState<TaskSort>("due_asc");
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const data = useAsyncData(
    () =>
      listTasks({
        view,
        q: debouncedSearch || undefined,
        status: (statusFilter || undefined) as TaskListParams["status"],
        priority: (priorityFilter || undefined) as TaskPriority | undefined,
        category: categoryFilter || undefined,
        sort,
      }),
    [view, debouncedSearch, statusFilter, priorityFilter, categoryFilter, sort]
  );
  const reload = data.reload;

  // Row action state
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // Task modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<PersonalTask | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>("Personal");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [status, setStatus] = useState<TaskStatus>("pending");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirm state
  const [deletingTask, setDeletingTask] = useState<PersonalTask | null>(null);
  const [deleting, setDeleting] = useState(false);

  const tasks = useMemo(() => data.data?.tasks ?? [], [data.data?.tasks]);

  function openCreate() {
    setEditingTask(null);
    setTitle("");
    setDescription("");
    setCategory("Personal");
    setPriority("medium");
    setStatus("pending");
    setDueDate("");
    setDueTime("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(task: PersonalTask) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description ?? "");
    setCategory(task.category);
    setPriority(task.priority);
    setStatus(task.status);
    setDueDate(dateInputValue(task.dueAt, tz));
    setDueTime(task.dueAt ? timeInputValue(task.dueAt, tz) : "");
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
  }

  async function handleSave() {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError(t("tasks.titleRequired"));
      return;
    }
    let dueAt: string | null = null;
    if (dueDate) {
      dueAt = localDateTimeToUtcIso(dueDate, dueTime || "23:59", tz);
    }
    const payload: TaskInput = {
      title: trimmedTitle,
      description: description.trim() || null,
      category,
      priority,
      status,
      dueAt,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editingTask) {
        await updateTask(editingTask.id, payload);
        setFlash(t("tasks.updated"));
      } else {
        await createTask(payload);
        setFlash(t("tasks.created"));
      }
      setModalOpen(false);
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function withRowBusy(id: string, fn: () => Promise<void>) {
    setBusyIds((prev) => new Set(prev).add(id));
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  function handleToggleComplete(task: PersonalTask) {
    const nextStatus: TaskStatus = task.status === "completed" ? "pending" : "completed";
    void withRowBusy(task.id, async () => {
      await updateTask(task.id, { status: nextStatus });
      setFlash(nextStatus === "completed" ? t("tasks.completed") : t("tasks.reopened"));
      reload();
    });
  }

  function handleStart(task: PersonalTask) {
    void withRowBusy(task.id, async () => {
      await updateTask(task.id, { status: "in_progress" });
      setFlash(t("tasks.started"));
      reload();
    });
  }

  async function handleDelete() {
    if (!deletingTask) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteTask(deletingTask.id);
      setDeletingTask(null);
      setFlash(t("tasks.deleted"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const boardTasks = useMemo(() => {
    const map: Record<string, PersonalTask[]> = { pending: [], in_progress: [], completed: [] };
    for (const task of tasks) {
      if (map[task.status]) map[task.status].push(task);
    }
    return map;
  }, [tasks]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, PersonalTask[]>();
    for (const task of tasks) {
      if (!task.dueAt) continue;
      const date = dateStringInTz(new Date(task.dueAt), tz);
      const list = map.get(date) ?? [];
      list.push(task);
      map.set(date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.dueAt ?? "").localeCompare(b.dueAt ?? ""));
    }
    return map;
  }, [tasks, tz]);

  const calendarDays = useMemo(() => buildMonthGrid(calMonth), [calMonth]);
  const monthHasTasks = useMemo(
    () => tasks.some((task) => task.dueAt && dateInputValue(task.dueAt, tz).startsWith(calMonth)),
    [tasks, calMonth, tz]
  );

  function dueLabel(task: PersonalTask): string {
    if (!task.dueAt) return t("tasks.noDeadline");
    const datePart = dateInputValue(task.dueAt, tz);
    const dateText =
      datePart === today
        ? t("common.today")
        : datePart === addDaysToDateString(today, 1)
        ? t("common.tomorrow")
        : `${datePart.slice(5, 7)}/${datePart.slice(8, 10)}/${datePart.slice(0, 4)}`;
    return `${dateText} · ${timeInputValue(task.dueAt, tz)}`;
  }

  const hasFilters = Boolean(
    debouncedSearch || statusFilter || priorityFilter || categoryFilter || view !== "all"
  );

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("");
    setPriorityFilter("");
    setCategoryFilter("");
    setView("all");
  }

  function renderTaskActions(task: PersonalTask) {
    const busy = busyIds.has(task.id);
    const completed = task.status === "completed";
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {task.status === "pending" && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleStart(task)}
            disabled={busy}
            className="px-2.5"
          >
            {t("tasks.start")}
          </Button>
        )}
        <Button
          variant={completed ? "outline" : "accent"}
          size="sm"
          onClick={() => handleToggleComplete(task)}
          disabled={busy}
        >
          {completed ? (
            <RotateCcw className="h-3.5 w-3.5" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          {completed ? t("tasks.reopen") : t("tasks.complete")}
        </Button>
        <button
          type="button"
          onClick={() => openEdit(task)}
          aria-label={`${t("common.edit")}: ${task.title}`}
          title={t("common.edit")}
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setDeletingTask(task)}
          aria-label={`${t("common.delete")}: ${task.title}`}
          title={t("common.delete")}
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  function renderTaskMeta(task: PersonalTask) {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <PriorityBadge priority={task.priority} />
        <TaskStatusBadge status={task.status} />
        <span className="inline-flex items-center rounded-full border border-[#E8E8E3] bg-[#FAFAF7] px-2.5 py-0.5 text-[11px] font-medium text-[#4b4b55]">
          {task.category}
        </span>
        <span
          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
            isOverdue(task) ? "text-rose-600" : "text-[#777780]"
          }`}
        >
          {t("tasks.due")}: {dueLabel(task)}
          {isOverdue(task) && ` · ${t("overview.overdue")}`}
        </span>
      </div>
    );
  }

  return (
    <PersonalLayout
      page="tasks"
      title={t("page.tasks.title")}
      subtitle={t("page.tasks.subtitle")}
      actions={
        <Button variant="accent" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t("tasks.add")}
        </Button>
      }
    >
      {flash && (
        <InlineNotice tone="success" className="px-3 py-2 text-xs">
          {flash}
        </InlineNotice>
      )}
      {actionError && (
        <InlineNotice tone="danger" className="px-3 py-2 text-xs">
          {actionError}
        </InlineNotice>
      )}

      {/* View + layout controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<TaskView>
          ariaLabel={t("page.tasks.title")}
          value={view}
          onChange={setView}
          options={[
            { value: "all", label: t("tasks.view.all") },
            { value: "today", label: t("tasks.view.today") },
            { value: "upcoming", label: t("tasks.view.upcoming") },
            { value: "completed", label: t("tasks.view.completed") },
          ]}
        />
        <SegmentedTabs<TaskLayout>
          ariaLabel={t("tasks.layout.label")}
          value={layout}
          onChange={setLayout}
          options={[
            {
              value: "list",
              label: (
                <>
                  <List className="h-3.5 w-3.5" /> {t("tasks.layout.list")}
                </>
              ),
            },
            {
              value: "board",
              label: (
                <>
                  <Columns3 className="h-3.5 w-3.5" /> {t("tasks.layout.board")}
                </>
              ),
            },
            {
              value: "calendar",
              label: (
                <>
                  <CalendarDays className="h-3.5 w-3.5" /> {t("tasks.layout.calendar")}
                </>
              ),
            },
          ]}
        />
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-[#E8E8E3] bg-white p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#777780]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("tasks.searchPlaceholder")}
              aria-label={t("common.search")}
              className="pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label={t("common.status")}
          >
            <option value="">{t("tasks.allStatuses")}</option>
            <option value="open">{t("tasks.status.open")}</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`tasks.status.${s}`)}
              </option>
            ))}
          </Select>
          <Select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label={t("common.priority")}
          >
            <option value="">{t("tasks.allPriorities")}</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </option>
            ))}
          </Select>
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={t("common.category")}
          >
            <option value="">{t("tasks.allCategories")}</option>
            {TASK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select
            value={sort}
            onChange={(e) => setSort(e.target.value as TaskSort)}
            aria-label={t("tasks.sort.label")}
          >
            <option value="due_asc">{t("tasks.sort.due_asc")}</option>
            <option value="due_desc">{t("tasks.sort.due_desc")}</option>
            <option value="priority_desc">{t("tasks.sort.priority_desc")}</option>
            <option value="created_desc">{t("tasks.sort.created_desc")}</option>
            <option value="created_asc">{t("tasks.sort.created_asc")}</option>
            <option value="title_asc">{t("tasks.sort.title_asc")}</option>
          </Select>
        </div>
        {hasFilters && (
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-xs text-[#777780]">
              {t("tasks.showingCount", { count: tasks.length })}
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="cursor-pointer text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
            >
              {t("tasks.clearFilters")}
            </button>
          </div>
        )}
      </div>

      {/* Results */}
      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : layout === "list" ? (
        tasks.length === 0 ? (
          <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
            <MiniEmpty
              icon={<List className="h-4 w-4" />}
              title={t("tasks.emptyTitle")}
              description={t("tasks.emptyHint")}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="accent" size="sm" onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    {t("tasks.add")}
                  </Button>
                  {hasFilters && (
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {t("tasks.clearFilters")}
                    </Button>
                  )}
                </div>
              }
            />
          </div>
        ) : (
          <div
            className={`overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white ${
              data.refreshing ? "opacity-70" : ""
            }`}
          >
            <ul className="divide-y divide-[#E8E8E3]">
              {tasks.map((task) => (
                <li key={task.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(task)}
                        disabled={busyIds.has(task.id)}
                        aria-label={
                          task.status === "completed"
                            ? `${t("tasks.reopen")}: ${task.title}`
                            : `${t("tasks.complete")}: ${task.title}`
                        }
                        className={`mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                          task.status === "completed"
                            ? "border-[#101014] bg-[#B6F184] text-[#101014]"
                            : "border-[#C9C9C2] bg-white text-transparent hover:border-[#101014]"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold text-[#101014] ${
                            task.status === "completed"
                              ? "text-[#777780] line-through"
                              : ""
                          }`}
                        >
                          {task.title}
                        </p>
                        {task.description && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#777780]">
                            {task.description}
                          </p>
                        )}
                        {renderTaskMeta(task)}
                      </div>
                    </div>
                  </div>
                  {renderTaskActions(task)}
                </li>
              ))}
            </ul>
          </div>
        )
      ) : layout === "board" ? (
        <div className={`grid gap-4 md:grid-cols-3 ${data.refreshing ? "opacity-70" : ""}`}>
          {BOARD_COLUMNS.map((column) => {
            const columnTasks = boardTasks[column.status] ?? [];
            return (
              <div
                key={column.status}
                className="flex min-h-[160px] flex-col rounded-3xl border border-[#E8E8E3] bg-white"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#E8E8E3] px-4 py-3">
                  <h2 className="text-sm font-semibold text-[#101014]">
                    {t(column.labelKey)}
                  </h2>
                  <span className="rounded-full bg-[#F1F1EC] px-2 py-0.5 text-[11px] font-semibold text-[#101014]">
                    {columnTasks.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2.5 p-3">
                  {columnTasks.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-[#E8E8E3] px-3 py-6 text-center text-xs text-[#777780]">
                      {t("tasks.boardEmpty")}
                    </p>
                  ) : (
                    columnTasks.map((task) => (
                      <article
                        key={task.id}
                        className="rounded-2xl border border-[#E8E8E3] bg-[#FDFDFB] p-3.5"
                      >
                        <p
                          className={`text-sm font-semibold text-[#101014] ${
                            task.status === "completed"
                              ? "text-[#777780] line-through"
                              : ""
                          }`}
                        >
                          {task.title}
                        </p>
                        {task.description && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#777780]">
                            {task.description}
                          </p>
                        )}
                        {renderTaskMeta(task)}
                        <div className="mt-3">{renderTaskActions(task)}</div>
                      </article>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        // Calendar layout
        <div className={`rounded-3xl border border-[#E8E8E3] bg-white ${data.refreshing ? "opacity-70" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E3] px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-sm font-semibold text-[#101014]">
                {monthLabel(calMonth, language)}
              </h2>
              <p className="text-xs text-[#777780]">
                {t("tasks.calendarHint", { month: monthLabel(calMonth, language) })}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalMonth((m) => addMonthsToMonthString(m, -1))}
                aria-label={t("calendar.prev")}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] text-[#101014] hover:bg-[#F1F1EC]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCalMonth(today.slice(0, 7))}
              >
                {t("calendar.today")}
              </Button>
              <button
                type="button"
                onClick={() => setCalMonth((m) => addMonthsToMonthString(m, 1))}
                aria-label={t("calendar.next")}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] text-[#101014] hover:bg-[#F1F1EC]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-[#E8E8E3] bg-[#FAFAF7] text-center text-[11px] font-semibold text-[#777780]">
            {[t("calendar.weekday.mon"), t("calendar.weekday.tue"), t("calendar.weekday.wed"), t("calendar.weekday.thu"), t("calendar.weekday.fri"), t("calendar.weekday.sat"), t("calendar.weekday.sun")].map(
              (day) => (
                <div key={day} className="px-1 py-2">
                  {day}
                </div>
              )
            )}
          </div>
          <div className="grid grid-cols-7">
            {calendarDays.map((day) => {
              const inMonth = day.startsWith(calMonth);
              const dayTasks = tasksByDate.get(day) ?? [];
              const isToday = day === today;
              return (
                <div
                  key={day}
                  className={`min-h-[96px] border-r border-b border-[#E8E8E3] p-1.5 last:border-r-0 sm:min-h-[112px] sm:p-2 ${
                    inMonth ? "bg-white" : "bg-[#FAFAF7]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                        isToday
                          ? "bg-[#101014] text-[#B6F184]"
                          : inMonth
                          ? "text-[#101014]"
                          : "text-[#B0B0AA]"
                      }`}
                    >
                      {Number(day.slice(8, 10))}
                    </span>
                  </div>
                  <div className="mt-1 space-y-1">
                    {dayTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEdit(task)}
                        title={`${task.title} · ${dueLabel(task)}`}
                        className={`block w-full cursor-pointer truncate rounded-md px-1.5 py-0.5 text-left text-[10px] font-medium transition-opacity hover:opacity-80 sm:text-[11px] ${
                          task.status === "completed"
                            ? "bg-[#F1F1EC] text-[#777780] line-through"
                            : task.priority === "urgent"
                            ? "bg-rose-100 text-rose-800"
                            : task.priority === "high"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-[#B6F184] text-[#101014]"
                        }`}
                      >
                        {task.title}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {!monthHasTasks && (
            <p className="border-t border-[#E8E8E3] px-4 py-3 text-center text-xs text-[#777780]">
              {t("tasks.noTasksThisMonth")}
            </p>
          )}
        </div>
      )}

      {/* AI draft panel */}
      <ActionsPanel onChanged={reload} />

      {/* Create / edit modal */}
      <Modal
        open={modalOpen}
        title={editingTask ? t("tasks.edit") : t("tasks.new")}
        description={t("tasks.modalHint")}
        onClose={closeModal}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModal} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              form="task-form"
              variant="accent"
              size="sm"
              disabled={saving}
            >
              {saving ? t("common.saving") : editingTask ? t("common.save") : t("tasks.add")}
            </Button>
          </>
        }
      >
        <form
          id="task-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <Field label={t("common.title")} htmlFor="task-title">
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("tasks.titlePlaceholder")}
              maxLength={160}
              autoFocus
            />
          </Field>
          <Field label={`${t("common.description")} (${t("common.optional")})`} htmlFor="task-description">
            <Textarea
              id="task-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t("common.priority")} htmlFor="task-priority">
              <Select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("common.category")} htmlFor="task-category">
              <Select
                id="task-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {TASK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("common.status")} htmlFor="task-status">
              <Select
                id="task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`tasks.status.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("tasks.dueDate")} htmlFor="task-due-date" hint={t("tasks.dueHint")}>
              <Input
                id="task-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </Field>
            <Field label={t("tasks.dueTime")} htmlFor="task-due-time">
              <Input
                id="task-due-time"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                disabled={!dueDate}
              />
            </Field>
          </div>
          {formError && (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              {formError}
            </InlineNotice>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={deletingTask !== null}
        title={t("tasks.deleteConfirm")}
        body={t("tasks.deleteBody", { title: deletingTask?.title ?? "" })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeletingTask(null);
        }}
      />
    </PersonalLayout>
  );
}
