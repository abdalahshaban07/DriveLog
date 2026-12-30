import {
  ChangeDetectionStrategy,
  Component,
  computed,
  afterNextRender,
  effect,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, fromEvent, map, merge, skip } from 'rxjs';
import { isNative } from '../core/platform';
import { Db } from '../data/db';
import { I18n } from '../i18n/i18n';
import { HolidayReminder } from '../pwa/holiday-reminder';
import { DueReminder } from '../pwa/due-reminder';
import { PushSync } from '../pwa/push-sync';
import { HealthReminder } from '../pwa/health-reminder';
import { AppUpdate } from '../pwa/app-update';
import { AutoBackup } from '../pwa/auto-backup';
import { InstallPwa } from '../pwa/install-pwa';
import { WhatsNew } from '../pwa/whats-new';
import { UpdateModal } from '../ui/update-modal';
import { AddSheet } from './add-sheet';
import { navSection } from './nav-section';
import { composeTitle, currentPageKey, titleKeyForUrl } from './page-title';

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, UpdateModal, AddSheet],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly whatsNew = inject(WhatsNew);
  /** Phone app from outside Google Play: a newer one can be downloaded. */
  readonly appUpdate = inject(AppUpdate);
  private readonly router = inject(Router);
  readonly install = inject(InstallPwa);
  private readonly holidayReminder = inject(HolidayReminder);
  private readonly healthReminder = inject(HealthReminder);
  private readonly dueReminder = inject(DueReminder);
  private readonly pushSync = inject(PushSync);
  private readonly autoBackup = inject(AutoBackup);
  private readonly injector = inject(Injector);

  /** ponytail: browser online flag only — no probe ping */
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  /** Null until the first NavigationEnd: boot must not flash home chrome on /setup. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e): string | null => e.urlAfterRedirects),
    ),
    { initialValue: null as string | null },
  );

  readonly showNav = computed(() => {
    const url = this.url();
    return url !== null && !url.startsWith('/setup') && !url.startsWith('/welcome');
  });
  /** The welcome page fills the window; every other page keeps the phone column. */
  readonly wide = computed(() => !!this.url()?.startsWith('/welcome'));
  /** Bottom-nav section for pages reached through in-section tabs. */
  readonly section = computed(() => navSection(this.url() ?? '/'));
  /** Notes wait until this build is running, so Later does not open the same sheet again. */
  readonly showNotes = computed(() => this.showNav() && this.whatsNew.visible());
  readonly notesTitle = computed(() => this.i18n.t('update.whatsNew'));
  readonly releaseId = computed(() => this.whatsNew.displayVersion);

  constructor() {
    if (typeof window !== 'undefined') {
      merge(fromEvent(window, 'online'), fromEvent(window, 'offline'))
        .pipe(takeUntilDestroyed())
        .subscribe(() => this.online.set(navigator.onLine));
    }
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        document.scrollingElement?.scrollTo(0, 0);
      });
    // Screen readers announce the page by its title; a static one made every
    // in-app navigation silent. Re-applied when the language flips.
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        currentPageKey.set(titleKeyForUrl(e.urlAfterRedirects));
      });
    effect(() => {
      const key = currentPageKey();
      this.i18n.language();
      document.title = composeTitle((k) => this.i18n.t(k), key);
    });
    if (isNative()) {
      // A page is up and the records can be read, so this version stays.
      const fine = effect(() => {
        if (this.url() !== null && this.db.ready() && !this.db.error()) {
          void import('../core/phone').then(({ Phone }) => Phone.pagesAreFine());
          fine.destroy();
        }
      });
    }
    afterNextRender(() => {
      const runReminders = (): void => {
        void this.holidayReminder.check();
        void this.healthReminder.check();
        void this.dueReminder.check();
      };
      let lastReminderRun = Date.now();
      runReminders();
      void this.autoBackup.check();
      void this.pushSync.sync();
      void import('../pwa/glance').then(({ GlanceSource }) =>
        this.injector.get(GlanceSource).start(),
      );
      if (isNative()) {
        void this.appUpdate.check();
        void import('../pwa/native-shell').then(({ NativeShell }) =>
          this.injector.get(NativeShell).start(),
        );
      }
      // A kept-open PWA can cross midnight or the weekly boundary without a cold start.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.autoBackup.check();
          void this.pushSync.sync();
          void this.appUpdate.check();
          if (Date.now() - lastReminderRun > 60 * 60 * 1000) {
            lastReminderRun = Date.now();
            runReminders();
          }
        }
      });
    });
  }

  dismissNotes(): void {
    void this.whatsNew.dismiss();
  }
        }
