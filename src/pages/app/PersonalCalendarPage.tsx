import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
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
  SectionCard,
  SegmentedTabs,
} from "@/features/personal/ui";
import { useAsyncData } from "@/features/personal/use-async";
import {
  createActivity,
  deleteActivity,
  errorMessage,
  getCalendar,
  getClientTimeZone,
  updateActivity,
  type ActivityInput,
  type CalendarEvent,
} from "@/lib/personal/api";
import { ACTIVITY_CATEGORIES } from "@/lib/personal/constants";
import {
  addMonthsToMonthString,
  dateInputValue,
  dayHeading,
  formatDate,
  formatTime,
  monthLabel,
  timeInputValue,
} from "@/lib/personal/format";
import {
  addDaysToDateString,
  buildMonthGrid,
  dateStringInTz,
  todayInTz,
  weekRangeOfDateString,
} from "@/lib/personal/timezone";

type CalendarView = "month" | "week" | "day";

const WEEKDAY_KEYS = [
  "calendar.weekday.mon",
  "calendar.weekday.tue",
  "calendar.weekday.wed",
  "calendar.weekday.thu",
  "calendar.weekday.fri",
  "calendar.weekday.sat",
  "calendar.weekday.sun",
];

function eventChipClass(event: CalendarEvent): string {
  if (event.kind === "task") {
    return event.status === "completed"
      ? "bg-[#F1F1EC] text-[#777780] line-through"
      : "bg-[#101014] text-[#FAFAF7]";
  }
  if (event.kind === "reminder") {
    return event.status === "completed"
      ? "bg-[#F1F1EC] text-[#777780]"
      : "bg-[#B6F184] text-[#101014]";
  }
  return "border border-[#E8E8E3] bg-white text-[#101014]";
}

function eventKindLabel(event: CalendarEvent, t: (key: string) => string): string {
  return t(`calendar.legend.${event.kind}`);
}

export default function PersonalCalendarPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);

  const [view, setView] = useState<CalendarView>("month");
  const [selectedDate, setSelectedDate] = useState(today);
  const anchorMonth = selectedDate.slice(0, 7);

  const range = useMemo(() => {
    if (view === "month") {
      const days = buildMonthGrid(anchorMonth);
      return { from: days[0], to: days[days.length - 1] };
    }
    if (view === "week") {
      const week = weekRangeOfDateString(selectedDate);
      return { from: week.start, to: week.end };
    }
    return { from: selectedDate, to: selectedDate };
  }, [view, selectedDate, anchorMonth]);

  const data = useAsyncData(
    () => getCalendar(range.from, range.to),
    [range.from, range.to]
  );
  const reload = data.reload;
  const events = useMemo(() => data.data?.events ?? [], [data.data?.events]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const date = dateStringInTz(new Date(event.startAt), tz);
      const list = map.get(date) ?? [];
      list.push(event);
      map.set(date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startAt.localeCompare(b.startAt));
    }
    return map;
  }, [events, tz]);

  const monthDays = useMemo(() => buildMonthGrid(anchorMonth), [anchorMonth]);
  const weekStart = useMemo(() => weekRangeOfDateString(selectedDate).start, [selectedDate]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysToDateString(weekStart, i)),
    [weekStart]
  );
  const selectedEvents = eventsByDate.get(selectedDate) ?? [];

  // Feedback
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Activity modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<CalendarEvent | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>("Personal");
  const [location, setLocation] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState(selectedDate);
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingEvent, setDeletingEvent] = useState<CalendarEvent | null>(null);
  const [deleting, setDeleting] = useState(false);

  function goPrev() {
    setFlash(null);
    if (view === "month") setSelectedDate((d) => addMonthsToMonthString(d, -1));
    else if (view === "week") setSelectedDate((d) => addDaysToDateString(d, -7));
    else setSelectedDate((d) => addDaysToDateString(d, -1));
  }

  function goNext() {
    setFlash(null);
    if (view === "month") setSelectedDate((d) => addMonthsToMonthString(d, 1));
    else if (view === "week") setSelectedDate((d) => addDaysToDateString(d, 7));
    else setSelectedDate((d) => addDaysToDateString(d, 1));
  }

  function goToday() {
    setFlash(null);
    setSelectedDate(today);
  }

  function openCreate(forDate?: string) {
    setEditingActivity(null);
    setTitle("");
    setDescription("");
    setCategory("Personal");
    setLocation("");
    setAllDay(false);
    setStartDate(forDate ?? selectedDate);
    setStartTime("09:00");
    setEndDate("");
    setEndTime("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(event: CalendarEvent) {
    if (event.kind !== "activity") {
      setSelectedDate(dateStringInTz(new Date(event.startAt), tz));
      setView("day");
      return;
    }
    const meta = (event.meta ?? {}) as { location?: string | null };
    setEditingActivity(event);
    setTitle(event.title);
    setDescription(event.description ?? "");
    setCategory(event.category ?? "Personal");
    setLocation(meta.location ?? "");
    setAllDay(Boolean(event.allDay));
    setStartDate(dateInputValue(event.startAt, tz));
    setStartTime(timeInputValue(event.startAt, tz) || "09:00");
    setEndDate(event.endAt ? dateInputValue(event.endAt, tz) : "");
    setEndTime(event.endAt ? timeInputValue(event.endAt, tz) : "");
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
      setFormError(t("calendar.titleRequired"));
      return;
    }
    if (!startDate) {
      setFormError(t("calendar.startRequired"));
      return;
    }
    const startClock = allDay ? "00:00" : startTime || "09:00";
    const startsAtLocal = `${startDate}T${startClock}`;
    let endsAtLocal: string | null = null;
    if (endDate) {
      const endClock = allDay ? "23:59" : endTime || startClock;
      endsAtLocal = `${endDate}T${endClock}`;
      if (endsAtLocal < startsAtLocal) {
        setFormError(t("calendar.endBeforeStart"));
        return;
      }
    }
    const payload: ActivityInput = {
      title: trimmedTitle,
      description: description.trim() || null,
      category,
      location: location.trim() || null,
      allDay,
      startsAtLocal,
      endsAtLocal,
      timezone: tz,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editingActivity) {
        await updateActivity(editingActivity.id, payload);
        setFlash(t("calendar.activityUpdated"));
      } else {
        await createActivity(payload);
        setFlash(t("calendar.activityCreated"));
        setSelectedDate(startDate);
      }
      setModalOpen(false);
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deletingEvent) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteActivity(deletingEvent.id);
      setDeletingEvent(null);
      setFlash(t("calendar.activityDeleted"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const rangeHeading = (() => {
    if (view === "month") return monthLabel(anchorMonth, language);
    if (view === "week") {
      const end = addDaysToDateString(weekStart, 6);
      return t("calendar.weekOf", {
        start: formatDate(weekStart, language),
        end: formatDate(end, language),
      });
    }
    return dayHeading(selectedDate, today, language, {
      today: t("common.today"),
      tomorrow: t("common.tomorrow"),
      yesterday: t("common.yesterday"),
    });
  })();

  function renderChip(event: CalendarEvent, options?: { showTime?: boolean; full?: boolean }) {
    const startDate = dateStringInTz(new Date(event.startAt), tz);
    const timeLabel = event.allDay
      ? t("calendar.allDay")
      : formatTime(event.startAt, tz, language);
    return (
      <button
        key={`${event.kind}-${event.id}`}
        type="button"
        onClick={() => openEdit(event)}
        title={`${event.title} · ${eventKindLabel(event, t)} · ${timeLabel}`}
        className={`flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-[11px] font-medium transition-opacity hover:opacity-80 ${eventChipClass(
          event
        )}`}
      >
        {options?.showTime && (
          <span className="shrink-0 tabular-nums opacity-80">{timeLabel}</span>
        )}
        <span className={`truncate ${options?.full ? "" : "max-w-full"}`}>{event.title}</span>
        {startDate === "" && null}
      </button>
    );
  }

  return (
    <PersonalLayout
      page="calendar"
      title={t("page.calendar.title")}
      subtitle={t("page.calendar.subtitle")}
      actions={
        <Button variant="accent" size="sm" onClick={() => openCreate()}>
          <Plus className="h-4 w-4" />
          {t("calendar.addActivity")}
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

      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={goPrev}
            aria-label={t("calendar.prev")}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#F1F1EC]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label={t("calendar.next")}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#E8E8E3] bg-white text-[#101014] transition-colors hover:bg-[#F1F1EC]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <Button variant="outline" size="sm" onClick={goToday}>
            {t("calendar.today")}
          </Button>
          <h2 className="ml-1 text-base font-semibold tracking-tight text-[#101014]">
            {rangeHeading}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#777780]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#101014]" />
              {t("calendar.legend.task")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#B6F184] ring-1 ring-[#101014]/20" />
              {t("calendar.legend.reminder")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#E8E8E3] bg-white" />
              {t("calendar.legend.activity")}
            </span>
          </div>
          <SegmentedTabs<CalendarView>
            ariaLabel={t("page.calendar.title")}
            value={view}
            onChange={(next) => {
              setFlash(null);
              setView(next);
            }}
            options={[
              { value: "month", label: t("calendar.view.month") },
              { value: "week", label: t("calendar.view.week") },
              { value: "day", label: t("calendar.view.day") },
            ]}
          />
        </div>
      </div>

      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : view === "month" ? (
        <div
          className={`overflow-hidden rounded-3xl border border-[#E8E8E3] bg-white ${
            data.refreshing ? "opacity-70" : ""
          }`}
        >
          <div className="grid grid-cols-7 border-b border-[#E8E8E3] bg-[#FAFAF7] text-center text-[11px] font-semibold text-[#777780]">
            {WEEKDAY_KEYS.map((key) => (
              <div key={key} className="px-1 py-2">
                {t(key)}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthDays.map((day) => {
              const inMonth = day.startsWith(anchorMonth);
              const dayEvents = eventsByDate.get(day) ?? [];
              const isToday = day === today;
              const isSelected = day === selectedDate;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDate(day)}
                  aria-label={formatDate(day, language)}
                  aria-pressed={isSelected}
                  className={`min-h-[92px] cursor-pointer border-r border-b border-[#E8E8E3] p-1.5 text-left align-top transition-colors last:border-r-0 sm:min-h-[112px] sm:p-2 ${
                    isSelected
                      ? "bg-[#B6F184]/15 ring-1 ring-inset ring-[#101014]"
                      : inMonth
                      ? "bg-white hover:bg-[#FAFAF7]"
                      : "bg-[#FAFAF7] hover:bg-[#F5F5F0]"
                  }`}
                >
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
                  <div className="mt-1 space-y-1">
                    {dayEvents.slice(0, 3).map((event) => (
                      <span
                        key={`${event.kind}-${event.id}`}
                        className={`block truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium sm:text-[11px] ${eventChipClass(
                          event
                        )}`}
                      >
                        {event.kind === "activity" && !event.allDay
                          ? `${formatTime(event.startAt, tz, language)} `
                          : ""}
                        {event.title}
                      </span>
                    ))}
                    {dayEvents.length > 3 && (
                      <span className="block px-1 text-[10px] font-medium text-[#777780]">
                        +{dayEvents.length - 3} {t("calendar.more")}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : view === "week" ? (
        <div
          className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-7 ${
            data.refreshing ? "opacity-70" : ""
          }`}
        >
          {weekDays.map((day, index) => {
            const dayEvents = eventsByDate.get(day) ?? [];
            const isToday = day === today;
            const isSelected = day === selectedDate;
            return (
              <div
                key={day}
                className={`flex min-h-[170px] flex-col rounded-3xl border bg-white p-2.5 ${
                  isSelected ? "border-[#101014] shadow-xs" : "border-[#E8E8E3]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedDate(day)}
                  className="mb-2 flex cursor-pointer items-center justify-between gap-2 rounded-xl px-1.5 py-1 text-left hover:bg-[#FAFAF7]"
                >
                  <span className="text-[11px] font-semibold tracking-wide text-[#777780]">
                    {t(WEEKDAY_KEYS[index])}
                  </span>
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                      isToday ? "bg-[#101014] text-[#B6F184]" : "text-[#101014]"
                    }`}
                  >
                    {Number(day.slice(8, 10))}
                  </span>
                </button>
                <div className="flex-1 space-y-1.5">
                  {dayEvents.length === 0 ? (
                    <p className="px-1 py-2 text-[11px] text-[#B0B0AA]">—</p>
                  ) : (
                    dayEvents.map((event) => renderChip(event, { showTime: true }))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Day agenda */}
          <div className="lg:col-span-2">
            <SectionCard
              title={dayHeading(selectedDate, today, language, {
                today: t("common.today"),
                tomorrow: t("common.tomorrow"),
                yesterday: t("common.yesterday"),
              })}
              description={t("calendar.eventsCount", { count: selectedEvents.length })}
              action={
                <Button variant="outline" size="sm" onClick={() => openCreate(selectedDate)}>
                  <Plus className="h-3.5 w-3.5" />
                  {t("calendar.addActivity")}
                </Button>
              }
            >
              {selectedEvents.length === 0 ? (
                <MiniEmpty
                  icon={<CalendarDays className="h-4 w-4" />}
                  title={t("calendar.noEvents")}
                  description={t("calendar.noEventsHint")}
                />
              ) : (
                <ul className="space-y-2.5">
                  {selectedEvents.map((event) => {
                    const meta = (event.meta ?? {}) as { location?: string | null };
                    return (
                      <li
                        key={`${event.kind}-${event.id}`}
                        className="rounded-2xl border border-[#E8E8E3] bg-[#FDFDFB] p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${eventChipClass(
                                  event
                                )}`}
                              >
                                {eventKindLabel(event, t)}
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4b4b55]">
                                <Clock className="h-3.5 w-3.5" />
                                {event.allDay
                                  ? t("calendar.allDay")
                                  : formatTime(event.startAt, tz, language)}
                                {event.endAt
                                  ? ` – ${
                                      event.allDay
                                        ? formatDate(
                                            dateInputValue(event.endAt, tz),
                                            language
                                          )
                                        : formatTime(event.endAt, tz, language)
                                    }`
                                  : ""}
                              </span>
                            </div>
                            <p className="mt-2 text-sm font-semibold text-[#101014]">
                              {event.title}
                            </p>
                            {event.description && (
                              <p className="mt-1 text-xs leading-relaxed text-[#777780]">
                                {event.description}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#777780]">
                              {event.category && event.kind === "activity" && (
                                <span>{event.category}</span>
                              )}
                              {meta.location && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3" />
                                  {meta.location}
                                </span>
                              )}
                            </div>
                          </div>

                          {event.kind === "activity" ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(event)}
                                aria-label={`${t("common.edit")}: ${event.title}`}
                                title={t("common.edit")}
                                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingEvent(event)}
                                aria-label={`${t("common.delete")}: ${event.title}`}
                                title={t("common.delete")}
                                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <Link
                              to={event.kind === "task" ? "/app/personal/tasks" : "/reminders"}
                              className="text-xs font-semibold text-[#101014] underline underline-offset-2 hover:text-[#4b4b55]"
                            >
                              {event.kind === "task"
                                ? t("calendar.manageTasks")
                                : t("calendar.manageReminders")}
                            </Link>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
          </div>

          {/* Quick month overview / picker */}
          <div>
            <SectionCard title={t("calendar.jumpTitle")} description={t("calendar.jumpHint")}>
              <div className="grid grid-cols-7 gap-1">
                {monthDays
                  .filter((day) => day.startsWith(selectedDate.slice(0, 7)))
                  .map((day) => {
                    const hasEvents = (eventsByDate.get(day) ?? []).length > 0;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setSelectedDate(day)}
                        className={`relative flex h-9 cursor-pointer items-center justify-center rounded-xl text-xs font-medium transition-colors ${
                          day === selectedDate
                            ? "bg-[#101014] text-[#B6F184]"
                            : day === today
                            ? "bg-[#B6F184]/40 text-[#101014]"
                            : "text-[#4b4b55] hover:bg-[#F1F1EC]"
                        }`}
                      >
                        {Number(day.slice(8, 10))}
                        {hasEvents && (
                          <span
                            className={`absolute bottom-1 h-1 w-1 rounded-full ${
                              day === selectedDate ? "bg-[#B6F184]" : "bg-[#101014]"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-[#777780]">
                {t("calendar.jumpNote")}
              </p>
            </SectionCard>
          </div>
        </div>
      )}

      {view !== "day" && (eventsByDate.get(selectedDate)?.length ?? 0) > 0 && (
        <p className="text-xs text-[#777780]">
          {t("calendar.selectedDayHint", {
            date: formatDate(selectedDate, language),
            count: eventsByDate.get(selectedDate)?.length ?? 0,
          })}
        </p>
      )}

      {/* Activity modal */}
      <Modal
        open={modalOpen}
        title={editingActivity ? t("calendar.editActivity") : t("calendar.newActivity")}
        description={t("calendar.modalHint")}
        onClose={closeModal}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModal} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="activity-form" variant="accent" size="sm" disabled={saving}>
              {saving ? t("common.saving") : editingActivity ? t("common.save") : t("calendar.addActivity")}
            </Button>
          </>
        }
      >
        <form
          id="activity-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <Field label={t("common.title")} htmlFor="activity-title">
            <Input
              id="activity-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("calendar.titlePlaceholder")}
              maxLength={160}
              autoFocus
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("common.category")} htmlFor="activity-category">
              <Select
                id="activity-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {ACTIVITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={`${t("calendar.location")} (${t("common.optional")})`}
              htmlFor="activity-location"
            >
              <Input
                id="activity-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={200}
              />
            </Field>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#101014]">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
              className="h-4 w-4 accent-[#101014]"
            />
            {t("calendar.allDay")}
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("calendar.start")} htmlFor="activity-start-date">
              <Input
                id="activity-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </Field>
            <Field label={t("common.time")} htmlFor="activity-start-time">
              <Input
                id="activity-start-time"
                type="time"
                value={allDay ? "00:00" : startTime}
                onChange={(e) => setStartTime(e.target.value)}
                disabled={allDay}
              />
            </Field>
            <Field
              label={`${t("calendar.end")}`}
              htmlFor="activity-end-date"
              hint={t("calendar.endHint")}
            >
              <Input
                id="activity-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </Field>
            <Field label={t("common.time")} htmlFor="activity-end-time">
              <Input
                id="activity-end-time"
                type="time"
                value={endDate ? (allDay ? "23:59" : endTime) : ""}
                onChange={(e) => setEndTime(e.target.value)}
                disabled={!endDate || allDay}
              />
            </Field>
          </div>

          <Field
            label={`${t("common.description")} (${t("common.optional")})`}
            htmlFor="activity-description"
          >
            <Textarea
              id="activity-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
            />
          </Field>

          <p className="text-[11px] leading-relaxed text-[#777780]">
            {t("calendar.timezoneNote", { timezone: tz })}
          </p>

          {formError && (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              {formError}
            </InlineNotice>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={deletingEvent !== null}
        title={t("calendar.deleteConfirm")}
        body={t("calendar.deleteBody", { title: deletingEvent?.title ?? "" })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeletingEvent(null);
        }}
      />
    </PersonalLayout>
  );
}
