import { FormDrafts, bindFormDraft } from '../../data/form-draft';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  Injector,
  runInInjectionContext,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Db } from '../../data/db';
import { comingHolidays } from '../../data/remote';
import { countryFromCurrency } from '../../domain/country';
import { addDays, buildDueItems, todayDateOnly } from '../../domain/dues';
import { firstDueHolidayNudge, type PublicHoliday } from '../../domain/holidays';
import { FEAST_NOTICE_DAYS } from '../../domain/occasions';
import { SYSTEM_ENGINE_OIL_ID } from '../../domain/part-catalog';
import { PART_INTERVALS, suggestNextDue, type PartInterval } from '../../domain/part-intervals';
import { legacyTypeForPart } from '../../domain/health-migration';
import { dueItemLabel, maintenanceRecordLabel, partDefinitionLabel } from '../../domain/part-name';
import { sampleDiscoveryHoliday } from '../../domain/sample-data';
import { ReminderSource } from '../../pwa/reminder-source';
import { odometerInputValue, roundOdometerKm } from '../../domain/odometer';
import {
  PART_CONDITIONS,
  type DueItem,
  type DueStatus,
  type Maintenance,
  type MaintenanceRecordType,
  type PartCondition,
  type PartDefinition,
} from '../../domain/models';
import { I18n } from '../../i18n/i18n';
import type { MsgKey } from '../../i18n/en';
import { ConfirmBar } from '../../ui/confirm-bar';
import { DateField } from '../../ui/date-field';
import { NumericField } from '../../ui/numeric-field';
import { PageHeader } from '../../ui/page-header';
import { PageLine } from '../../ui/page-line/page-line';
import { PrimaryButton } from '../../ui/primary-button';
import { SectionTabs, type SectionTab } from '../../ui/section-tabs/section-tabs';
import { SelectField } from '../../ui/select-field';
import { TextField } from '../../ui/text-field';

/** Another part from the same visit. Everything else is shared with the first one. */
interface ExtraPart {
  partId: string;
  cost: string;
  brand: string;
  dueKm: string;
  dueDate: string;
}
const NO_PART: ExtraPart = { partId: '', cost: '', brand: '', dueKm: '', dueDate: '' };

function readExtras(raw: string | null): ExtraPart[] {
  try {
    const rows = JSON.parse(raw || '[]') as Partial<ExtraPart>[];
    return rows.map((row) => ({ ...NO_PART, ...row }));
  } catch {
    return [];
  }
}

/** Undefined when nothing was typed, null when it is not an amount. */
function readCost(raw: string): number | undefined | null {
  if (!raw.trim()) {
    return undefined;
  }
  const cost = Number(raw);
  return Number.isFinite(cost) && cost >= 0 ? cost : null;
}

@Component({
  selector: 'app-maintenance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeader,
    PageLine,
    SectionTabs,
    TextField,
    NumericField,
    DateField,
    SelectField,
    PrimaryButton,
    ConfirmBar,
    RouterLink,
  ],
  templateUrl: './maintenance.html',
  styleUrl: './maintenance.scss',
})
export class MaintenancePage {
  readonly drafts = inject(FormDrafts);
  draft: ReturnType<typeof bindFormDraft> | null = null;
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly reminders = inject(ReminderSource);
  private readonly serviceForm = viewChild<ElementRef<HTMLElement>>('serviceForm');

  readonly sectionTabs: SectionTab[] = [
    { labelKey: 'maint.title', link: '/maintenance' },
    { labelKey: 'section.history', link: '/history/maintenance' },
  ];

  readonly pendingRestore = signal<string | null>(null);
  readonly restoreError = signal(false);
  readonly revisions = computed(() =>
    this.db
      .maintenanceRevisions()
      .filter(
        (r) => r.maintenanceId === this.editId() && (!r.carId || r.carId === this.db.car()?.id),
      )
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
  );

  revisionTime(value: string): string {
    return this.i18n.formatDate(new Date(value), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  async restoreRevision(): Promise<void> {
    const id = this.pendingRestore();
    this.pendingRestore.set(null);
    if (!id) return;
    this.restoreError.set(false);
    try {
      await this.db.restoreMaintenanceRevision(id);
      const row = this.db.maintenance().find((m) => m.id === this.editId());
      this.draft?.clear();
      if (row) this.startEdit(row);
    } catch {
      this.restoreError.set(true);
    }
  }

  readonly partId = signal('');
  /** Persisted for budget/routine; no UI — default service, preserve on edit. */
  readonly recordType = signal<MaintenanceRecordType>('service');
  readonly cost = signal('');
  readonly odometer = signal(odometerInputValue(this.db.car()?.currentOdometer));
  readonly date = signal(todayDateOnly());
  readonly note = signal('');
  readonly dueKm = signal('');
  readonly dueDate = signal('');
  readonly partModel = signal('');
  readonly condition = signal('');
  readonly extras = signal<ExtraPart[]>([]);
  readonly saving = signal(false);
  readonly editId = signal<string | null>(null);
  /** The page is a list first. The form comes with a tap, a link to it, or a kept draft. */
  readonly formOpen = signal(false);
  /** The record whose buttons are showing. */
  readonly openRow = signal<string | null>(null);
  readonly pendingDelete = signal<string | null>(null);
  readonly odoError = signal('');
  readonly costError = signal('');
  readonly holidays = signal<PublicHoliday[]>([]);

  readonly partOptions = computed(() => {
    const opts = this.db.catalog().map((p) => ({
      value: p.id,
      label: this.partLabel(p),
    }));
    return opts;
  });

  /** One part is serviced once per visit, so each list leaves out what the others hold. */
  readonly freeOptions = computed(() => {
    const taken = [this.partId(), ...this.extras().map((extra) => extra.partId)];
    return taken.map((own) =>
      this.partOptions().filter((o) => o.value === own || !taken.includes(o.value)),
    );
  });

  readonly visitTotal = computed(() =>
    [this.cost(), ...this.extras().map((extra) => extra.cost)].reduce(
      (sum, raw) => sum + (readCost(raw) ?? 0),
      0,
    ),
  );

  readonly conditionOptions = computed(() =>
    PART_CONDITIONS.map((value) => ({
      value,
      label: this.i18n.t(`maint.condition.${value}` as MsgKey),
    })),
  );

  readonly newServiceLabel = computed(() =>
    this.i18n.t(this.partId() === SYSTEM_ENGINE_OIL_ID ? 'maint.newOilChange' : 'maint.newService'),
  );

  readonly canSave = computed(
    () => !!this.partId() && this.extras().every((extra) => !!extra.partId),
  );

  /** What the form filled in by itself, to tell it from what the user typed. */
  private suggested = { km: '', date: '' };

  /** Prefill next due from the part's estimated interval; stays fully editable. */
  private readonly intervalSuggestion = effect(() => {
    const partId = this.partId();
    untracked(() => this.suggestDue(partId));
  });

  private suggestDue(partId: string): void {
    const car = this.db.car();
    if (this.editId() !== null || !car) {
      return;
    }
    const suggestion = this.suggestionFor(partId);
    const holds = (due: typeof suggestion) =>
      this.dueKm() === due.km && this.dueDate() === due.date;
    // A date or distance the user typed stays when the part changes.
    if (holds({ km: '', date: '' }) || holds(this.suggested) || holds(suggestion)) {
      this.dueKm.set(suggestion.km);
      this.dueDate.set(suggestion.date);
      this.suggested = suggestion;
    }
  }

  private suggestionFor(partId: string): { km: string; date: string } {
    const next = suggestNextDue(partId, this.db.car()?.currentOdometer ?? 0);
    return {
      km: next?.dueKm != null ? odometerInputValue(next.dueKm) : '',
      date: next?.dueDate ?? '',
    };
  }

  addExtra(): void {
    this.extras.update((rows) => [...rows, NO_PART]);
  }

  removeExtra(index: number): void {
    this.extras.update((rows) => rows.filter((_, i) => i !== index));
  }

  setExtra(index: number, patch: Partial<ExtraPart>): void {
    this.extras.update((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  /** Fills in the next due like the first part does, and leaves what the user typed. */
  setExtraPart(index: number, partId: string): void {
    const row = this.extras()[index]!;
    const before = this.suggestionFor(row.partId);
    const next = this.suggestionFor(partId);
    const own = row.dueKm !== before.km || row.dueDate !== before.date;
    this.setExtra(index, own ? { partId } : { partId, dueKm: next.km, dueDate: next.date });
  }

  extraCostError(extra: ExtraPart): string {
    return readCost(extra.cost) === null ? this.i18n.t('maint.err.cost') : '';
  }

  /** "Every 5,000 km or 6 months" text for the selected part, when known. */
  readonly intervalHint = computed(() => {
    const interval: PartInterval | undefined = PART_INTERVALS[this.partId()];
    if (!interval) {
      return '';
    }
    const parts: string[] = [];
    if (interval.km != null) {
      parts.push(this.i18n.formatUnit(interval.km, 'common.km'));
    }
    if (interval.months != null) {
      const years = interval.months / 12;
      if (Number.isInteger(years)) {
        const key =
          years === 1
            ? 'maint.interval.year1'
            : years === 2
              ? 'maint.interval.year2'
              : 'maint.interval.years';
        parts.push(this.i18n.t(key as MsgKey, { n: years }));
      } else {
        parts.push(this.i18n.t('maint.interval.months' as MsgKey, { n: interval.months }));
      }
    }
    return this.i18n.t('maint.interval.hint' as MsgKey, {
      value: parts.join(this.i18n.t('maint.interval.or' as MsgKey)),
    });
  });

  readonly history = computed(() =>
    [...this.db.maintenance()].sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    ),
  );

  readonly recentHistory = computed(() => this.history().slice(0, 3));
  readonly hasMoreHistory = computed(() => this.history().length > 3);

  readonly dues = computed((): DueItem[] => {
    const car = this.db.car();
    if (!car) return [];
    const rank: Record<DueStatus, number> = { overdue: 0, dueSoon: 1, future: 2 };
    return buildDueItems(
      this.db.settings(),
      this.db.maintenance(),
      car.currentOdometer,
      todayDateOnly(),
      car,
    )
      .filter((d) => d.status === 'overdue' || d.status === 'dueSoon')
      .sort((a, b) => rank[a.status] - rank[b.status]);
  });

  /** Shown from the day its notice goes out until the Eid. */
  readonly feastNudge = computed((): string | null => {
    const hit = this.reminders.feastDue();
    return hit && addDays(hit.feast.from, -FEAST_NOTICE_DAYS) <= todayDateOnly()
      ? this.reminders.feastText(hit).body
      : null;
  });

  readonly holidayNudge = computed(() => {
    const car = this.db.car();
    if (!car) return null;
    const today = todayDateOnly();
    const items = buildDueItems(
      this.db.settings(),
      this.db.maintenance(),
      car.currentOdometer,
      today,
      car,
    );
    return firstDueHolidayNudge(
      items.map((d) => d.dueDate),
      this.holidays(),
      today,
    );
  });

  constructor() {
    const id = this.route.snapshot.queryParamMap.get('id');
    const partQ = this.route.snapshot.queryParamMap.get('partId');
    const serviceFor = this.route.snapshot.queryParamMap.get('serviceFor');
    if (serviceFor && !id) {
      const part = this.partOf(serviceFor);
      if (part) this.partId.set(part);
    }
    if (partQ) this.partId.set(partQ);
    if (id) {
      const row = this.db.maintenance().find((m) => m.id === id);
      if (row) this.startEdit(row);
    }
    this.bindDraft();
    const asked = this.route.snapshot.queryParamMap.has('add') || id || partQ || serviceFor;
    this.formOpen.set(!!asked || this.hasDraft());
    void this.loadHolidays();
  }

  private hasDraft(): boolean {
    return this.draft?.restored() === true;
  }

  /** The catalog part of a saved service. Old records have a type and a name only. */
  private partOf(maintenanceId: string | undefined): string | undefined {
    const row = maintenanceId && this.db.maintenance().find((m) => m.id === maintenanceId);
    return row
      ? (row.partDefinitionId ??
          this.db.catalog().find((p) => {
            const legacy = legacyTypeForPart(p);
            return legacy.type === row.type && legacy.otherLabel === row.otherLabel;
          })?.id)
      : undefined;
  }

  /** Papers are due too, but they are not logged here. */
  partDue(due: DueItem): string | undefined {
    return this.partOf(due.maintenanceId);
  }

  openForm(): void {
    this.openRow.set(null);
    this.formOpen.set(true);
    afterNextRender(
      () => {
        this.serviceForm()?.nativeElement.focus({ preventScroll: true });
        document.scrollingElement?.scrollTo(0, 0);
      },
      { injector: this.injector },
    );
  }

  /** Back to the lists. A new service that was half written waits as a draft. */
  closeForm(): void {
    if (this.editId()) {
      this.draft?.stop();
      this.resetForm();
      this.bindDraft();
    }
    this.formOpen.set(false);
    void this.router.navigate([], { relativeTo: this.route, replaceUrl: true });
  }

  private draftKey(): string {
    const carId = this.db.car()?.id ?? '';
    const editId = this.editId();
    if (!editId) return `maintenance:${carId}:new`;
    const updatedAt = this.db.maintenance().find((m) => m.id === editId)?.updatedAt;
    return `maintenance:${carId}:${editId}:${updatedAt}`;
  }

  private bindDraft(): void {
    this.draft?.stop();
    this.draft = runInInjectionContext(this.injector, () =>
      bindFormDraft(
        this.drafts,
        this.draftKey(),
        {
          partId: this.partId,
          cost: this.cost,
          odometer: this.odometer,
          date: this.date,
          note: this.note,
          dueKm: this.dueKm,
          dueDate: this.dueDate,
          partModel: this.partModel,
          condition: this.condition,
          extras: Object.assign(
            () => (this.extras().length ? JSON.stringify(this.extras()) : ''),
            { set: (raw: string | null) => this.extras.set(readExtras(raw)) },
          ),
        },
      ),
    );
  }

  discardDraft(): void {
    this.draft?.clear();
    const row = this.db.maintenance().find((m) => m.id === this.editId());
    this.resetForm();
    if (row) this.startEdit(row);
    else this.bindDraft();
  }

  private async loadHolidays(): Promise<void> {
    const today = todayDateOnly();
    const demo = this.db.settings().sampleMode
      ? sampleDiscoveryHoliday(today, this.i18n.t('home.sample.holiday'))
      : null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.holidays.set(demo ? [demo] : []);
      return;
    }
    const cc = countryFromCurrency(this.db.settings().currency);
    const list = await comingHolidays(cc, today);
    this.holidays.set(demo ? [demo, ...list] : list);
  }

  partLabel(p: PartDefinition): string {
    return partDefinitionLabel(p, (key) => this.i18n.t(key as MsgKey));
  }

  dueLabel(d: DueItem): string {
    return dueItemLabel(d, this.db.maintenance(), this.db.catalog(), (key) =>
      this.i18n.t(key as MsgKey),
    );
  }

  dueStateLabel(status: DueStatus): string {
    switch (status) {
      case 'overdue':
        return this.i18n.t('due.overdue');
      case 'dueSoon':
        return this.i18n.t('due.dueSoon');
      case 'future':
        return '';
      default: {
        const neverStatus: never = status;
        return neverStatus;
      }
    }
  }

  dueMeta(d: DueItem): string {
    if (d.dueKm != null) {
      return `${this.i18n.formatNumber(d.dueKm, { maximumFractionDigits: 0 })} ${this.i18n.t('common.km')}`;
    }
    if (d.dueDate) {
      return this.i18n.formatDate(d.dueDate, { day: 'numeric', month: 'short' });
    }
    return '';
  }

  dayNumber(date: string): string {
    return this.i18n.formatDate(date, { day: 'numeric' });
  }

  monthShort(date: string): string {
    return this.i18n.formatDate(date, { month: 'short' });
  }

  resetForm(): void {
    this.editId.set(null);
    this.partId.set('');
    this.recordType.set('service');
    this.cost.set('');
    this.odometer.set(odometerInputValue(this.db.car()?.currentOdometer));
    this.date.set(todayDateOnly());
    this.note.set('');
    this.dueKm.set('');
    this.dueDate.set('');
    this.partModel.set('');
    this.condition.set('');
    this.extras.set([]);
    this.odoError.set('');
    this.costError.set('');
  }

  /** A real new service keeps only the part, never the old cost or service details. */
  startNewService(partId = ''): void {
    this.draft?.stop();
    this.resetForm();
    // An explicit part (history quick action, part details) starts a clean form: drop any
    // unsaved draft for the plain new-service form so its values cannot override the part.
    if (partId) this.drafts.remove(this.draftKey());
    this.partId.set(partId);
    this.bindDraft();
    this.openForm();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: partId ? { partId } : {},
      replaceUrl: true,
    });
  }

  newServiceFor(row: Maintenance): string {
    return this.i18n.t(
      row.partDefinitionId === SYSTEM_ENGINE_OIL_ID ? 'maint.newOilChange' : 'maint.newService',
    );
  }

  startEdit(row: Maintenance): void {
    this.draft?.stop();
    this.editId.set(row.id);
    this.partId.set(row.partDefinitionId ?? '');
    this.recordType.set(row.recordType ?? 'service');
    this.cost.set(row.cost != null ? String(row.cost) : '');
    this.odometer.set(odometerInputValue(row.odometer));
    this.date.set(row.date);
    this.note.set(row.note ?? '');
    this.dueKm.set(row.dueKm != null ? String(row.dueKm) : '');
    this.dueDate.set(row.dueDate ?? '');
    this.partModel.set(row.partModel ?? '');
    this.condition.set(row.condition ?? '');
    this.extras.set([]);
    if (this.draft) this.bindDraft();
    this.openForm();
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (this.canSave()) {
      void this.save();
    }
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    const odometer = roundOdometerKm(Number(this.odometer()));
    this.odoError.set('');
    this.costError.set('');
    if (!Number.isFinite(odometer) || odometer < 0) {
      this.odoError.set(this.i18n.t('maint.err.odometer'));
      return;
    }
    const cost = readCost(this.cost());
    if (cost === null) {
      this.costError.set(this.i18n.t('maint.err.cost'));
      return;
    }
    if (this.extras().some((extra) => readCost(extra.cost) === null)) {
      return;
    }
    const part = this.db.catalog().find((p) => p.id === this.partId());
    if (!part) return;
    const legacy = legacyTypeForPart(part);
    const dueKmRaw = this.dueKm().trim();
    const dueKm = dueKmRaw ? Number(dueKmRaw) : undefined;
    const dueDate = this.dueDate().trim() || undefined;
    const dueKmVal = Number.isFinite(dueKm) ? dueKm : undefined;
    const cond = this.condition();

    this.saving.set(true);
    try {
      const first = {
        id: this.editId() ?? undefined,
        type: legacy.type,
        otherLabel: legacy.otherLabel,
        partDefinitionId: part.id,
        recordType: this.recordType(),
        cost,
        odometer,
        date: this.date(),
        note: this.note().trim() || undefined,
        dueKm: dueKmVal,
        dueDate,
        partModel: this.partModel().trim() || undefined,
        condition: (cond as PartCondition) || undefined,
      };
      const others = this.extras().map((extra) => {
        const extraPart = this.db.catalog().find((p) => p.id === extra.partId)!;
        return {
          ...legacyTypeForPart(extraPart),
          partDefinitionId: extraPart.id,
          recordType: first.recordType,
          cost: readCost(extra.cost) ?? undefined,
          odometer,
          date: first.date,
          note: first.note,
          dueKm: Number(extra.dueKm) || undefined,
          dueDate: extra.dueDate || undefined,
          partModel: extra.brand.trim() || undefined,
        };
      });
      const rows = [first, ...others];
      await (others.length
        ? this.db.saveMaintenanceVisit(rows)
        : this.db.saveMaintenance(first));
      if (
        rows.some((row) => row.dueKm != null || !!row.dueDate) &&
        !this.db.settings().firstDueAt &&
        this.db.settings().sampleMode !== true
      ) {
        await this.db.updateSettings({ firstDueAt: new Date().toISOString() });
      }
      this.draft?.clear();
      this.draft?.stop();
      this.resetForm();
      this.bindDraft();
      this.closeForm();
    } finally {
      this.saving.set(false);
    }
  }

  rowLabel(m: Maintenance): string {
    return maintenanceRecordLabel(m, this.db.catalog(), (key) => this.i18n.t(key as MsgKey));
  }

  askDelete(id: string): void {
    this.pendingDelete.set(id);
  }

  async doDelete(): Promise<void> {
    const id = this.pendingDelete();
    this.pendingDelete.set(null);
    if (!id) return;
    await this.db.deleteMaintenance(id);
    if (this.editId() === id) this.closeForm();
  }

  formatMoney(value: number | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return this.i18n.t('budget.notEnoughData');
    }
    return this.i18n.formatMoney(value, this.db.settings().currency, 2);
  }
}
