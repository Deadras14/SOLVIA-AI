import React, { useEffect, useMemo, useState } from "react";
import {
  Bell,
  BellRing,
  Check,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ActionsPanel } from "@/features/personal/actions-panel";
import { usePersonalI18n } from "@/features/personal/context";
import { PersonalLayout } from "@/features/personal/PersonalLayout";
import {
  ConfirmDialog,
  DeliveryStatusBadge,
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
  completeReminder,
  createReminder,
  deleteReminder,
  errorMessage,
  getClientTimeZone,
  getReminderPreferences,
  listDeliveries,
  listReminders,
  updateReminder,
  updateReminderPreferences,
  type DeliveryCapabilities,
  type PersonalReminder,
  type ReminderDelivery,
  type ReminderInput,
  type ReminderListResponse,
  type ReminderPreferences,
} from "@/lib/personal/api";
import type { RepeatRule } from "@/lib/personal/constants";
import {
  dateInputValue,
  timeInputValue,
  formatDate,
  formatDateTime,
  formatTime,
  humanizeCode,
  deliveryReasonLabel,
  repeatRuleLabel,
} from "@/lib/personal/format";
import { todayInTz } from "@/lib/personal/timezone";

type ReminderView = "upcoming" | "all" | "completed";
type RepeatFrequency = "none" | "daily" | "weekly" | "monthly" | "custom";
type RepeatUnit = "day" | "week" | "month";
type BrowserPermission = NotificationPermission | "unsupported";

interface RemindersBundle {
  list: ReminderListResponse;
  prefs: { reminderPreferences: ReminderPreferences; deliveryCapabilities: DeliveryCapabilities };
  deliveries: ReminderDelivery[];
}

function PrefToggle({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#E8E8E3] bg-white p-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-semibold text-[#101014]">
          {label}
        </label>
        <p className="mt-1 text-xs leading-relaxed text-[#777780]">{hint}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? "border-[#101014] bg-[#101014]" : "border-[#D5D5CF] bg-[#F1F1EC]"
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 transform rounded-full transition-transform ${
            checked ? "translate-x-[22px] bg-[#B6F184]" : "translate-x-[3px] bg-white"
          }`}
          style={{ height: 18, width: 18 }}
        />
      </button>
    </div>
  );
}

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === "email") return <Mail className="h-4 w-4" />;
  if (channel === "browser") return <BellRing className="h-4 w-4" />;
  return <Smartphone className="h-4 w-4" />;
}

export default function PersonalRemindersPage() {
  const { t, language } = usePersonalI18n();
  const tz = getClientTimeZone();
  const today = todayInTz(tz);

  const [view, setView] = useState<ReminderView>("upcoming");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const data = useAsyncData<RemindersBundle>(async () => {
    const [list, prefs, deliveries] = await Promise.all([
      listReminders({ view, q: debouncedSearch || undefined }),
      getReminderPreferences(),
      listDeliveries(),
    ]);
    return { list, prefs, deliveries };
  }, [view, debouncedSearch]);
  const reload = data.reload;

  const reminders = data.data?.list.reminders ?? [];
  const prefs = data.data?.prefs.reminderPreferences;
  const capabilities = data.data?.prefs.deliveryCapabilities;
  const deliveries = useMemo(() => data.data?.deliveries ?? [], [data.data?.deliveries]);
  const serverNow = data.data?.list.now ?? new Date().toISOString();

  // Feedback
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [savingPref, setSavingPref] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  // Browser notification permission (honest client-side capability)
  const [permission, setPermission] = useState<BrowserPermission | "loading">("loading");
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    setPermission(Notification.permission);
  }, []);

  async function handleRequestPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      setPermission("unsupported");
    }
  }

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<PersonalReminder | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [remindDate, setRemindDate] = useState(today);
  const [remindTime, setRemindTime] = useState("09:00");
  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>("none");
  const [repeatInterval, setRepeatInterval] = useState("1");
  const [repeatUnit, setRepeatUnit] = useState<RepeatUnit>("day");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingReminder, setDeletingReminder] = useState<PersonalReminder | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openCreate() {
    setEditingReminder(null);
    setTitle("");
    setDescription("");
    setRemindDate(today);
    setRemindTime("09:00");
    setRepeatFrequency("none");
    setRepeatInterval("1");
    setRepeatUnit("day");
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(reminder: PersonalReminder) {
    setEditingReminder(reminder);
    setTitle(reminder.title);
    setDescription(reminder.description ?? "");
    setRemindDate(dateInputValue(reminder.remindAt, tz));
    setRemindTime(timeInputValue(reminder.remindAt, tz) || "09:00");
    const rule = reminder.repeatRule ?? { frequency: "none" as RepeatFrequency };
    setRepeatFrequency(rule.frequency);
    setRepeatInterval(String(rule.interval ?? 1));
    setRepeatUnit(rule.unit ?? "day");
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
      setFormError(t("reminders.titleRequired"));
      return;
    }
    if (!remindDate) {
      setFormError(t("reminders.dateRequired"));
      return;
    }
    const timeValue = remindTime || "09:00";
    if (!editingReminder) {
      // New reminders must be scheduled in the future (in the browser's timezone).
      const candidate = new Date(`${remindDate}T${timeValue}:00`);
      if (!Number.isNaN(candidate.getTime()) && candidate.getTime() <= Date.now()) {
        setFormError(t("reminders.futureRequired"));
        return;
      }
    }
    let repeatRule: RepeatRule;
    if (repeatFrequency === "custom") {
      const interval = Number(repeatInterval);
      if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
        setFormError(t("reminders.intervalInvalid"));
        return;
      }
      if (repeatUnit === "month" && interval > 12) {
        setFormError(t("reminders.intervalMonthsInvalid"));
        return;
      }
      repeatRule = { frequency: "custom", interval, unit: repeatUnit };
    } else {
      repeatRule = { frequency: repeatFrequency };
    }

    const payload: ReminderInput = {
      title: trimmedTitle,
      description: description.trim() || null,
      remindAtLocal: `${remindDate}T${timeValue}`,
      timezone: tz,
      repeatRule,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editingReminder) {
        await updateReminder(editingReminder.id, payload);
        setFlash(t("reminders.updated"));
      } else {
        await createReminder(payload);
        setFlash(t("reminders.created"));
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

  function handleComplete(reminder: PersonalReminder) {
    void withRowBusy(reminder.id, async () => {
      await completeReminder(reminder.id);
      setFlash(t("reminders.completed"));
      reload();
    });
  }

  function handleReopen(reminder: PersonalReminder) {
    void withRowBusy(reminder.id, async () => {
      await updateReminder(reminder.id, { status: "scheduled" });
      setFlash(t("reminders.reopened"));
      reload();
    });
  }

  async function handleDelete() {
    if (!deletingReminder) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteReminder(deletingReminder.id);
      setDeletingReminder(null);
      setFlash(t("reminders.deleted"));
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleTogglePref(key: keyof ReminderPreferences, value: boolean) {
    setSavingPref(key);
    setPrefError(null);
    try {
      await updateReminderPreferences({ [key]: value });
      setFlash(t("reminders.pref.saved"));
      reload();
    } catch (err) {
      setPrefError(errorMessage(err));
    } finally {
      setSavingPref(null);
    }
  }

  const sortedDeliveries = useMemo(
    () =>
      [...deliveries].sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor)),
    [deliveries]
  );

  const permissionLabel = (() => {
    switch (permission) {
      case "granted":
        return t("reminders.pref.browserGranted");
      case "denied":
        return t("reminders.pref.browserDenied");
      case "unsupported":
        return t("reminders.pref.browserUnsupported");
      case "loading":
        return t("common.loading");
      default:
        return t("reminders.pref.browserDefault");
    }
  })();

  return (
    <PersonalLayout
      page="reminders"
      title={t("page.reminders.title")}
      subtitle={t("page.reminders.subtitle")}
      actions={
        <Button variant="accent" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t("reminders.add")}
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

      {/* View + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedTabs<ReminderView>
          ariaLabel={t("page.reminders.title")}
          value={view}
          onChange={setView}
          options={[
            { value: "upcoming", label: t("reminders.view.upcoming") },
            { value: "all", label: t("reminders.view.all") },
            { value: "completed", label: t("reminders.view.completed") },
          ]}
        />
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#777780]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("reminders.searchPlaceholder")}
            aria-label={t("common.search")}
            className="pl-9"
          />
        </div>
      </div>

      {/* Reminder list */}
      {data.loading ? (
        <LoadingBlock />
      ) : data.error && !data.data ? (
        <ErrorBlock message={data.error} onRetry={reload} />
      ) : reminders.length === 0 ? (
        <div className="rounded-3xl border border-[#E8E8E3] bg-white p-5">
          <MiniEmpty
            icon={<Bell className="h-4 w-4" />}
            title={t("reminders.emptyTitle")}
            description={t("reminders.emptyHint")}
            action={
              <Button variant="accent" size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                {t("reminders.add")}
              </Button>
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
            {reminders.map((reminder) => {
              const busy = busyIds.has(reminder.id);
              const completed = reminder.status === "completed";
              const overdue =
                reminder.status === "scheduled" &&
                new Date(reminder.remindAt).getTime() < new Date(serverNow).getTime();
              return (
                <li
                  key={reminder.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        completed
                          ? "bg-[#F1F1EC] text-[#777780]"
                          : overdue
                          ? "bg-rose-100 text-rose-700"
                          : "bg-[#101014] text-[#B6F184]"
                      }`}
                    >
                      <Bell className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold text-[#101014] ${
                          completed ? "text-[#777780] line-through" : ""
                        }`}
                      >
                        {reminder.title}
                      </p>
                      {reminder.description && (
                        <p className="mt-1 text-xs leading-relaxed text-[#777780]">
                          {reminder.description}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge variant={overdue ? "danger" : completed ? "default" : "info"}>
                          {formatDate(dateInputValue(reminder.remindAt, tz), language)} ·{" "}
                          {formatTime(reminder.remindAt, tz, language)}
                        </Badge>
                        <Badge variant="default">{repeatRuleLabel(reminder.repeatRule)}</Badge>
                        <span className="text-[11px] text-[#777780]">
                          {reminder.timezone}
                          {overdue ? ` · ${t("overview.overdue")}` : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#777780]">
                        {reminder.lastNotifiedAt
                          ? `${t("reminders.lastNotified")}: ${formatDateTime(
                              reminder.lastNotifiedAt,
                              tz,
                              language
                            )}`
                          : t("reminders.neverNotified")}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {completed ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReopen(reminder)}
                        disabled={busy}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t("reminders.reopen")}
                      </Button>
                    ) : (
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() => handleComplete(reminder)}
                        disabled={busy}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t("reminders.complete")}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(reminder)}
                      aria-label={`${t("common.edit")}: ${reminder.title}`}
                      title={t("common.edit")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-[#F1F1EC] hover:text-[#101014]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingReminder(reminder)}
                      aria-label={`${t("common.delete")}: ${reminder.title}`}
                      title={t("common.delete")}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#777780] transition-colors hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Preferences */}
      <SectionCard
        title={t("reminders.preferences")}
        description={t("reminders.preferencesHint")}
      >
        {prefError && (
          <InlineNotice tone="danger" className="mb-3 px-3 py-2 text-xs">
            {prefError}
          </InlineNotice>
        )}
        <div className="grid gap-3 lg:grid-cols-3">
          <PrefToggle
            id="pref-in-app"
            label={t("reminders.pref.inApp")}
            hint={t("reminders.pref.inAppHint")}
            checked={prefs?.inAppEnabled ?? true}
            disabled={!prefs || savingPref !== null}
            onChange={(next) => void handleTogglePref("inAppEnabled", next)}
          />
          <div className="space-y-3">
            <PrefToggle
              id="pref-browser"
              label={t("reminders.pref.browser")}
              hint={t("reminders.pref.browserHint")}
              checked={prefs?.browserEnabled ?? false}
              disabled={!prefs || savingPref !== null}
              onChange={(next) => void handleTogglePref("browserEnabled", next)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                  {t("reminders.pref.browserPermission")}
                </p>
                <p className="mt-0.5 text-xs font-medium text-[#101014]">{permissionLabel}</p>
              </div>
              {permission === "default" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRequestPermission()}
                >
                  {t("reminders.pref.requestPermission")}
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-3">
            <PrefToggle
              id="pref-email"
              label={t("reminders.pref.email")}
              hint={t("reminders.pref.emailHint")}
              checked={prefs?.emailEnabled ?? false}
              disabled={!prefs || savingPref !== null}
              onChange={(next) => void handleTogglePref("emailEnabled", next)}
            />
            <div className="rounded-2xl border border-dashed border-[#E8E8E3] bg-[#FAFAF7] px-4 py-3">
              <p className="text-[11px] font-semibold tracking-wide text-[#777780]">
                {t("reminders.pref.emailStatus")}
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#101014]">
                {capabilities?.email === "configured"
                  ? t("reminders.pref.emailConfigured")
                  : t("reminders.pref.emailNotConfigured")}
              </p>
            </div>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-[#777780]">
          {t("reminders.pref.capabilitiesNote")}
        </p>
      </SectionCard>

      {/* Delivery ledger */}
      <SectionCard
        title={t("reminders.delivery")}
        description={t("reminders.deliveryHint")}
        action={
          <Button variant="outline" size="sm" onClick={reload} disabled={data.refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${data.refreshing ? "animate-spin" : ""}`} />
            {t("docs.refresh")}
          </Button>
        }
      >
        {sortedDeliveries.length === 0 ? (
          <MiniEmpty icon={<BellRing className="h-4 w-4" />} title={t("reminders.delivery.empty")} />
        ) : (
          <ul className="divide-y divide-[#E8E8E3]">
            {sortedDeliveries.map((delivery) => (
              <li key={delivery.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#101014]">
                    <ChannelIcon channel={delivery.channel} />
                    {t(`reminders.delivery.${delivery.channel}`)}
                  </span>
                  <DeliveryStatusBadge status={delivery.status} />
                  <span className="text-[11px] text-[#777780]">
                    {t("reminders.delivery.for")}:{" "}
                    {formatDateTime(delivery.scheduledFor, tz, language)}
                  </span>
                </div>
                {delivery.title && (
                  <p className="mt-1 text-sm font-medium text-[#101014]">{delivery.title}</p>
                )}
                {delivery.lastError && (
                  <p className="mt-1 text-xs leading-relaxed text-[#4b4b55]">
                    {deliveryReasonLabel(delivery.lastError)}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-[#777780]">
                  {t("reminders.delivery.attempts")}: {delivery.attemptCount}
                  {delivery.sentAt
                    ? ` · ${t("reminders.delivery.sentAt")}: ${formatDateTime(
                        delivery.sentAt,
                        tz,
                        language
                      )}`
                    : ` · ${humanizeCode(delivery.status)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <ActionsPanel onChanged={reload} />

      {/* Create / edit reminder modal */}
      <Modal
        open={modalOpen}
        title={editingReminder ? t("reminders.edit") : t("reminders.new")}
        description={t("reminders.modalHint")}
        onClose={closeModal}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModal} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form="reminder-form" variant="accent" size="sm" disabled={saving}>
              {saving ? t("common.saving") : editingReminder ? t("common.save") : t("reminders.add")}
            </Button>
          </>
        }
      >
        <form
          id="reminder-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <Field label={t("common.title")} htmlFor="reminder-title">
            <Input
              id="reminder-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("reminders.titlePlaceholder")}
              maxLength={160}
              autoFocus
            />
          </Field>
          <Field
            label={`${t("common.description")} (${t("common.optional")})`}
            htmlFor="reminder-description"
          >
            <Textarea
              id="reminder-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("common.date")} htmlFor="reminder-date">
              <Input
                id="reminder-date"
                type="date"
                value={remindDate}
                onChange={(e) => setRemindDate(e.target.value)}
              />
            </Field>
            <Field
              label={t("common.time")}
              htmlFor="reminder-time"
              hint={`${tz} · ${t("reminders.timeHint")}`}
            >
              <Input
                id="reminder-time"
                type="time"
                value={remindTime}
                onChange={(e) => setRemindTime(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("reminders.repeat")} htmlFor="reminder-repeat">
              <Select
                id="reminder-repeat"
                value={repeatFrequency}
                onChange={(e) => setRepeatFrequency(e.target.value as RepeatFrequency)}
              >
                <option value="none">{t("reminders.repeat.none")}</option>
                <option value="daily">{t("reminders.repeat.daily")}</option>
                <option value="weekly">{t("reminders.repeat.weekly")}</option>
                <option value="monthly">{t("reminders.repeat.monthly")}</option>
                <option value="custom">{t("reminders.repeat.custom")}</option>
              </Select>
            </Field>
            {repeatFrequency === "custom" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("reminders.repeat.interval")} htmlFor="reminder-interval">
                  <Input
                    id="reminder-interval"
                    type="number"
                    min={1}
                    max={365}
                    value={repeatInterval}
                    onChange={(e) => setRepeatInterval(e.target.value)}
                  />
                </Field>
                <Field label={t("reminders.repeatUnit")} htmlFor="reminder-unit">
                  <Select
                    id="reminder-unit"
                    value={repeatUnit}
                    onChange={(e) => setRepeatUnit(e.target.value as RepeatUnit)}
                  >
                    <option value="day">{t("reminders.repeat.unit.day")}</option>
                    <option value="week">{t("reminders.repeat.unit.week")}</option>
                    <option value="month">{t("reminders.repeat.unit.month")}</option>
                  </Select>
                </Field>
              </div>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[#777780]">
            {t("reminders.repeatHint")}
          </p>
          {formError && (
            <InlineNotice tone="danger" className="px-3 py-2 text-xs">
              {formError}
            </InlineNotice>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={deletingReminder !== null}
        title={t("reminders.deleteConfirm")}
        body={t("reminders.deleteBody", { title: deletingReminder?.title ?? "" })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeletingReminder(null);
        }}
      />
    </PersonalLayout>
  );
}
