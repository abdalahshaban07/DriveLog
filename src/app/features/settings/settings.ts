import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { isNative } from '../../core/platform';
import { isAssistantOnline } from '../../data/assistant';
import { Db } from '../../data/db';
import { listCurrencyOptions, validCurrency } from '../../domain/currencies';
import { TANK_MAX, TANK_MIN } from '../../domain/fill-up-distance';
import { odometerInputValue } from '../../domain/odometer';
import { OCCASION_PARTS, occasionOn } from '../../domain/occasions';
import {
  decryptBackup,
  isEncryptedBackup,
  type EncryptedBackup,
} from '../../domain/backup-crypto';
import { THEMES, LOOKS, type BackupFile, type Look, type Theme } from '../../domain/models';
import { backupForCar, type ImportPlan } from '../../domain/backup-car';
import type { MsgKey } from '../../i18n/en';
import { downloadFile } from '../../domain/export-history';
import { I18n } from '../../i18n/i18n';
import { AutoBackup } from '../../pwa/auto-backup';
import { InstallPwa } from '../../pwa/install-pwa';
import { Notify } from '../../pwa/notify';
import { PushSync } from '../../pwa/push-sync';
import { ConfirmBar } from '../../ui/confirm-bar';
import { DateField } from '../../ui/date-field';
import { NumericField } from '../../ui/numeric-field';
import { PageHeader } from '../../ui/page-header';
import { groupKeys } from '../../ui/group-keys';
import { SelectField } from '../../ui/select-field';
import { TextField } from '../../ui/text-field';
import { OccasionSettings } from './occasion-settings';
import { PhoneScreenSettings } from './phone-screen-settings';
import { ReminderSettings } from './reminder-settings';

type DestructiveAction = 'removeCar' | 'startFresh';

/** The parts of the settings, in the order of the menu. Each has its own page. */
const SECTIONS = {
  car: 'settings.vehicleSection',
  look: 'settings.lookSection',
  reminders: 'settings.notifySection',
  occasions: 'settings.occasions',
  phone: 'settings.phoneScreen',
  assistant: 'settings.assistantSection',
  data: 'settings.dataSection',
} as const satisfies Record<string, MsgKey>;
type Section = keyof typeof SECTIONS;

interface MenuRow {
  section: Section;
  title: MsgKey;
  /** How it is set now, so that most looks need no tap. */
  now: string;
  warn?: boolean;
}

const SOON_PRESETS = [
  { ratio: 0.1, labelKey: 'settings.soonThreshold.late' as MsgKey },
  { ratio: 0.2, labelKey: 'settings.soonThreshold.default' as MsgKey },
  { ratio: 0.3, labelKey: 'settings.soonThreshold.early' as MsgKey },
] as const;

function snapSoonRatio(raw: number | undefined): number {
  const n = Number.isFinite(raw) ? Number(raw) : 0.2;
  let best: number = SOON_PRESETS[1]!.ratio;
  let bestDist = Infinity;
  for (const p of SOON_PRESETS) {
    const d = Math.abs(p.ratio - n);
    if (d < bestDist) {
      bestDist = d;
      best = p.ratio;
    }
  }
  return best;
}

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeader,
    SelectField,
    DateField,
    ConfirmBar,
    RouterLink,
    TextField,
    NumericField,
    ReminderSettings,
    PhoneScreenSettings,
    OccasionSettings,
  ],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage {
  onGroupKey(event: KeyboardEvent): void {
    groupKeys(event);
  }

  readonly i18n = inject(I18n);
  readonly install = inject(InstallPwa);
  readonly notify = inject(Notify);
  readonly push = inject(PushSync);
  readonly pushOn = signal(this.push.isOn());
  readonly pushFailed = signal(false);
  readonly db = inject(Db);
  readonly router = inject(Router);
  readonly autoBackup = inject(AutoBackup);

  readonly native = isNative();
  private readonly route = inject(ActivatedRoute);
  /** Null on the menu itself. */
  readonly section = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const asked = params.get('section') ?? '';
        return Object.hasOwn(SECTIONS, asked) ? (asked as Section) : null;
      }),
    ),
    { requireSync: true },
  );
  readonly titleKey = computed((): MsgKey => {
    const section = this.section();
    return section ? SECTIONS[section] : 'settings.title';
  });
  readonly menu = computed((): MenuRow[] =>
    (Object.keys(SECTIONS) as Section[])
      .filter((section) => section !== 'phone' || this.native)
      .map((section) => ({ section, title: SECTIONS[section], ...this.now(section) })),
  );
  readonly remindersLbl = 'settings-reminders';
  readonly assistantOnlineLbl = 'settings-assistant-online';
  readonly theme = computed(() => this.db.settings().theme);
  readonly look = computed(() => this.db.settings().look);
  readonly remindersEnabled = computed(() => this.db.settings().remindersEnabled === true);
  /** Off until the user turns it on. */
  readonly assistantOnline = computed(() => isAssistantOnline(this.db));
  readonly notifyMaintenance = computed(() => this.db.settings().notifyMaintenance !== false);
  readonly notifyBudget = computed(() => this.db.settings().notifyBudget !== false);
  readonly notifyForecast = computed(() => this.db.settings().notifyForecast !== false);
  readonly notifyFuelPrices = computed(() => this.db.settings().notifyFuelPrices !== false);
  readonly soonPresets = SOON_PRESETS;
  readonly soonRatio = signal(snapSoonRatio(this.db.settings().soonThresholdRatio));
  readonly soonPercent = computed(() => Math.round(this.soonRatio() * 100));
  readonly soonExampleKm = computed(() => Math.round(10_000 * this.soonRatio()));
  readonly notifyPerm = signal(this.notify.permission());
  readonly themeOptions = computed(() =>
    THEMES.map((value) => ({
      value,
      label: this.i18n.t(`settings.theme.${value}`),
    })),
  );
  readonly lookOptions = computed(() =>
    LOOKS.map((value) => ({
      value,
      label: this.i18n.t(`settings.look.${value}`),
    })),
  );
  readonly currency = signal(validCurrency(this.db.settings().currency));
  readonly langOptions = computed(() => [
    { value: 'en', label: this.i18n.t('settings.lang.en') },
    { value: 'ar', label: this.i18n.t('settings.lang.ar') },
  ]);
  readonly currencyOptions = computed(() =>
    listCurrencyOptions(this.i18n.language(), this.currency()),
  );
  readonly plate = signal(this.db.car()?.plate ?? '');
  readonly license = signal(this.db.car()?.licenseExpiry ?? '');
  readonly registration = signal(this.db.car()?.registrationExpiry ?? '');
  readonly tankCapacity = signal(
    this.db.car()?.tankCapacityLiters != null ? String(this.db.car()!.tankCapacityLiters) : '',
  );
  readonly correctOdometer = signal(odometerInputValue(this.db.car()?.currentOdometer));
  readonly tankCapacityError = signal('');
  readonly odometerError = signal('');
  readonly pendingImport = signal<BackupFile | null>(null);
  readonly pendingDestructive = signal<DestructiveAction | null>(null);
  readonly importFileName = signal('');
  readonly importError = signal('');
  readonly importOk = signal(false);
  /** What the last import kept, and what belonged to another vehicle. */
  readonly importReport = signal<ImportPlan | null>(null);
  private readonly importSource = signal<BackupFile | null>(null);
  readonly pendingEncrypted = signal<EncryptedBackup | null>(null);
  readonly decryptPass = signal('');
  readonly decryptError = signal('');
  readonly backupPass = signal(this.autoBackup.state()?.passphrase ?? '');
  readonly autoBusy = signal(false);
  readonly autoBackupError = signal('');
  /** Visible only after a reminder-toggle write has actually persisted. */
  readonly settingsSaved = signal(false);
  readonly autoBackupOk = signal(false);
  readonly passSaved = signal(false);
  readonly lastBackupLabel = computed(() => {
    const at = this.autoBackup.state()?.lastBackupAt;
    if (!at) {
      return this.i18n.t('backup.never');
    }
    return this.i18n.formatDate(new Date(at), { dateStyle: 'medium' });
  });

  readonly showTankBanner = computed(() => this.db.car()?.tankCapacityLiters == null);

  constructor() {
    // The odometer reminder lands here, ready to type. Its address is the one from before the
    // settings had parts: reminders already waiting on phones carry it.
    const injector = inject(Injector);
    this.route.fragment
      .pipe(
        filter((f) => f === 'odometer'),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (this.section() !== 'car') {
          void this.router.navigateByUrl('/settings/car#odometer', { replaceUrl: true });
          return;
        }
        afterNextRender(
          () => document.querySelector<HTMLInputElement>('#odometer input')?.focus(),
          { injector },
        );
      });
  }

  private now(section: Section): { now: string; warn?: boolean } {
    const settings = this.db.settings();
    const onOff = (on: boolean) => this.i18n.t(on ? 'settings.isOn' : 'settings.isOff');
    const list = (...parts: (string | undefined)[]) =>
      parts.filter((part) => part).join(this.i18n.language() === 'ar' ? '، ' : ', ');
    switch (section) {
      case 'car': {
        if (this.showTankBanner()) return { now: this.i18n.t('settings.noTank'), warn: true };
        const car = this.db.car();
        return {
          now: list(car?.plate, this.i18n.formatUnit(car?.currentOdometer ?? 0, 'common.km', 0)),
        };
      }
      case 'look':
        return {
          now: list(
            this.i18n.t(`settings.theme.${settings.theme}`),
            this.i18n.t(`settings.look.${settings.look}`),
            this.i18n.t(`settings.lang.${this.i18n.language()}`),
            this.currency(),
          ),
        };
      case 'reminders':
        return { now: onOff(this.remindersEnabled()) };
      case 'occasions': {
        const on = OCCASION_PARTS.filter((part) => occasionOn(settings, part)).length;
        const all = OCCASION_PARTS.length;
        return { now: on && on < all ? this.i18n.t('settings.someOn', { on, all }) : onOff(on > 0) };
      }
      case 'phone':
        return { now: this.i18n.t('settings.phoneNow') };
      case 'assistant':
        return { now: onOff(this.assistantOnline()) };
      case 'data':
        return this.autoBackup.overdue()
          ? { now: this.i18n.t('backup.overdue'), warn: true }
          : { now: `${this.i18n.t('backup.lastBackup')}: ${this.lastBackupLabel()}` };
      default: {
        const _never: never = section;
        return _never;
      }
    }
  }

  notifyStatus(): string {
    const p = this.notifyPerm();
    if (p === 'unsupported' || p === 'denied') {
      return this.i18n.t('due.notificationsUnavailable');
    }
    if (p === 'granted') {
      return this.i18n.t('settings.notificationsOn');
    }
    return this.i18n.t('settings.notificationsOff');
  }

  async onLang(value: string): Promise<void> {
    await this.i18n.setLanguage(value === 'ar' ? 'ar' : 'en');
  }

  async onTheme(value: string): Promise<void> {
    if (!(THEMES as readonly string[]).includes(value)) {
      return;
    }
    await this.db.updateSettings({ theme: value as Theme });
  }

  async onLook(value: string): Promise<void> {
    if (!(LOOKS as readonly string[]).includes(value)) {
      return;
    }
    await this.db.updateSettings({ look: value as Look });
  }

  async onReminders(event: Event): Promise<void> {
    const on = (event.target as HTMLInputElement).checked;
    await this.db.updateSettings({ remindersEnabled: on });
    if (on && this.native) {
      await this.enableNotify();
    }
    this.flashSettingsSaved();
  }

  async onAssistantOnline(event: Event): Promise<void> {
    const on = (event.target as HTMLInputElement).checked;
    await this.db.updateSettings({ assistantOptIn: on });
  }

  async onNotifyFlag(
    key: 'notifyMaintenance' | 'notifyBudget' | 'notifyForecast' | 'notifyFuelPrices',
    event: Event,
  ): Promise<void> {
    const on = (event.target as HTMLInputElement).checked;
    await this.db.updateSettings({ [key]: on });
    this.flashSettingsSaved();
  }

  private flashSettingsSaved(): void {
    this.settingsSaved.set(true);
    setTimeout(() => this.settingsSaved.set(false), 2000);
  }

  async setSoonPreset(ratio: number): Promise<void> {
    const n = snapSoonRatio(ratio);
    this.soonRatio.set(n);
    await this.db.updateSettings({ soonThresholdRatio: n });
  }

  async onCurrency(code: string): Promise<void> {
    this.currency.set(code);
    await this.db.updateSettings({ currency: code });
  }

  private syncCarFields(): void {
    const car = this.db.car();
    this.plate.set(car?.plate ?? '');
    this.license.set(car?.licenseExpiry ?? '');
    this.registration.set(car?.registrationExpiry ?? '');
    this.tankCapacity.set(
      car?.tankCapacityLiters != null ? String(car.tankCapacityLiters) : '',
    );
    this.correctOdometer.set(odometerInputValue(car?.currentOdometer));
    this.tankCapacityError.set('');
    this.odometerError.set('');
  }

  async onPlate(value: string): Promise<void> {
    this.plate.set(value);
    await this.db.updateCar({ plate: value.trim() || undefined });
  }

  async onLicense(value: string): Promise<void> {
    this.license.set(value);
    await this.db.updateCar({ licenseExpiry: value || undefined });
  }

  async onRegistration(value: string): Promise<void> {
    this.registration.set(value);
    await this.db.updateCar({ registrationExpiry: value || undefined });
  }

  async onTankCapacity(value: string): Promise<void> {
    this.tankCapacity.set(value);
    const n = Number(value);
    if (!Number.isFinite(n) || n < TANK_MIN || n > TANK_MAX) {
      this.tankCapacityError.set(this.i18n.t('setup.err.tankCapacity'));
      return;
    }
    this.tankCapacityError.set('');
    await this.db.updateCar({ tankCapacityLiters: n });
  }

  async onCorrectOdometer(value: string): Promise<void> {
    this.correctOdometer.set(value);
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      this.odometerError.set(this.i18n.t('setup.err.odometer'));
      return;
    }
    this.odometerError.set('');
    await this.db.updateCar({ currentOdometer: n });
  }

  /** A backup held more than one vehicle: hand the other one its own file. */
  downloadOtherCar(carId: string): void {
    const source = this.importSource();
    if (!source) {
      return;
    }
    const other = backupForCar(source, carId);
    const name = other.car?.nickname || carId;
    void this.saveJson(other, `drivelog-${name.replace(/\s+/g, '-')}`);
  }

  exportBackup(prefix = 'drivelog-backup'): Promise<void> {
    return this.saveJson(this.db.exportBackup(), prefix);
  }

  private async saveJson(data: unknown, prefix: string): Promise<void> {
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const file = new File([JSON.stringify(data, null, 2)], `${prefix}-${day}.json`, {
      type: 'application/json',
    });
    try {
      if (!(await downloadFile(file))) {
        return;
      }
    } catch (err) {
      console.error('backup export failed', err);
      this.autoBackupError.set(this.i18n.t('backup.writeFailed'));
      return;
    }
    // A downloaded copy is a real backup: count it so the weekly nudge and the
    // "last backup" line tell the truth on browsers without folder access.
    await this.autoBackup.noteManualExport();
  }

  async onFile(event: Event): Promise<void> {
    this.importError.set('');
    this.importOk.set(false);
    this.importReport.set(null);
    this.pendingImport.set(null);
    this.pendingDestructive.set(null);
    this.pendingEncrypted.set(null);
    this.decryptPass.set('');
    this.decryptError.set('');
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Allow re-selecting the same file after a cancel or failed import.
    input.value = '';
    this.importFileName.set(file?.name ?? '');
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      if (isEncryptedBackup(raw)) {
        this.pendingEncrypted.set(raw);
        return;
      }
      const parsed = this.db.validateBackup(raw);
      this.pendingImport.set(parsed);
    } catch (err) {
      // Swallowing this hid a real import failure behind one sentence.
      console.error('backup import failed', err);
      this.importError.set(this.i18n.t('backup.failed'));
    }
  }

  async decryptPending(): Promise<void> {
    const enc = this.pendingEncrypted();
    if (!enc) {
      return;
    }
    this.decryptError.set('');
    try {
      const text = await decryptBackup(enc, this.decryptPass());
      const parsed = this.db.validateBackup(JSON.parse(text));
      this.pendingEncrypted.set(null);
      this.decryptPass.set('');
      this.pendingImport.set(parsed);
    } catch {
      this.decryptError.set(this.i18n.t('backup.decryptWrong'));
    }
  }

  cancelDecrypt(): void {
    this.pendingEncrypted.set(null);
    this.decryptPass.set('');
    this.decryptError.set('');
    this.importFileName.set('');
  }

  async chooseBackupFolder(): Promise<void> {
    this.autoBackupError.set('');
    this.autoBackupOk.set(false);
    this.autoBusy.set(true);
    try {
      const ok = await this.autoBackup.chooseFolder();
      if (this.autoBackup.connected()) {
        if (ok) {
          this.autoBackupOk.set(true);
        } else {
          this.autoBackupError.set(this.i18n.t('backup.writeFailed'));
        }
      }
    } finally {
      this.autoBusy.set(false);
    }
  }

  async runAutoBackup(): Promise<void> {
    this.autoBackupError.set('');
    this.autoBackupOk.set(false);
    this.autoBusy.set(true);
    try {
      const ok = await this.autoBackup.grantAndBackUp();
      if (ok) {
        this.autoBackupOk.set(true);
      } else {
        this.autoBackupError.set(this.i18n.t('backup.writeFailed'));
      }
    } finally {
      this.autoBusy.set(false);
    }
  }

  async saveBackupPassphrase(): Promise<void> {
    await this.autoBackup.setPassphrase(this.backupPass().trim());
    this.passSaved.set(true);
  }

  async stopAutoBackup(): Promise<void> {
    await this.autoBackup.disconnect();
    this.backupPass.set('');
    this.autoBackupOk.set(false);
    this.autoBackupError.set('');
    this.passSaved.set(false);
  }

  async runImport(mode: 'replace' | 'merge'): Promise<void> {
    const backup = this.pendingImport();
    if (!backup) {
      return;
    }
    try {
      // Safety copy of what is on the device now, before anything is changed.
      if (this.db.fillUps().length || this.db.maintenance().length || this.db.car()) {
        if (this.autoBackup.automatic) {
          await this.autoBackup.backUpBeforeImport();
        } else {
          await this.exportBackup('drivelog-before-import');
        }
      }
      const report =
        mode === 'replace' ? await this.db.importReplace(backup) : await this.db.importMerge(backup);
      this.importSource.set(backup);
      this.importReport.set(report.otherCars.length ? report : null);
      this.pendingImport.set(null);
      this.importOk.set(true);
      this.currency.set(this.db.settings().currency);
      this.syncCarFields();
      await this.i18n.setLanguage(this.db.settings().language);
    } catch (err) {
      // Swallowing this hid a real import failure behind one sentence.
      console.error('backup import failed', err);
      this.importError.set(this.i18n.t('backup.failed'));
    }
  }

  async onPushBackground(event: Event): Promise<void> {
    const want = (event.target as HTMLInputElement).checked;
    this.pushFailed.set(false);
    if (want) {
      const ok = await this.push.enable();
      this.pushOn.set(ok);
      this.pushFailed.set(!ok);
      (event.target as HTMLInputElement).checked = ok;
      this.notifyPerm.set(this.notify.permission());
    } else {
      await this.push.disable();
      this.pushOn.set(false);
    }
  }

  async enableNotify(): Promise<void> {
    await this.notify.requestPermission();
    this.notifyPerm.set(this.notify.permission());
  }

  async doInstall(): Promise<void> {
    await this.install.promptInstall();
  }

  askRemoveCar(): void {
    if (!this.db.hasCar()) {
      return;
    }
    this.pendingImport.set(null);
    this.pendingDestructive.set('removeCar');
  }

  askStartFresh(): void {
    this.pendingImport.set(null);
    this.pendingDestructive.set('startFresh');
  }

  destructiveMessage(): string {
    const action = this.pendingDestructive();
    if (action === 'removeCar') {
      return this.i18n.t('settings.removeCarConfirm');
    }
    if (action === 'startFresh') {
      return this.i18n.t('settings.startFreshConfirm');
    }
    return '';
  }

  destructiveConfirmLabel(): string {
    const action = this.pendingDestructive();
    if (action === 'removeCar') {
      return this.i18n.t('settings.removeCar');
    }
    if (action === 'startFresh') {
      return this.i18n.t('settings.startFresh');
    }
    return this.i18n.t('common.confirm');
  }

  async runDestructive(): Promise<void> {
    const action = this.pendingDestructive();
    this.pendingDestructive.set(null);
    if (action === 'startFresh') {
      await this.db.wipeAll();
      await this.router.navigateByUrl('/setup');
      return;
    }
    if (action === 'removeCar') {
      const id = this.db.car()?.id;
      if (!id) {
        return;
      }
      await this.db.removeCar(id);
      if (!this.db.hasCar()) {
        await this.router.navigateByUrl('/setup');
      }
    }
  }
}
