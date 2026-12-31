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
import type { MsgKey } from '../i18n/en';
import { AddSheet } from './add-sheet';
import { NavFacts } from './nav-facts';
import { navSection, type NavSection } from './nav-section';
import { UpdateStrip } from './update-strip';
import { composeTitle, currentPageKey, titleKeyForUrl } from './page-title';

interface NavTab {
  path: string;
  section: NavSection;
  labelKey: MsgKey;
  icon: readonly string[];
}

/** The + button comes between the second and the third. */
const TABS: readonly NavTab[] = [
  {
    path: '/',
    section: 'home',
    labelKey: 'nav.home',
    icon: [
      'M4 11 12 4l8 7v7.6a1.9 1.9 0 0 1-1.9 1.9H5.9A1.9 1.9 0 0 1 4 18.6z',
      'M9.6 20.3v-4.6a1.2 1.2 0 0 1 1.2-1.2h2.4a1.2 1.2 0 0 1 1.2 1.2v4.6',
    ],
  },
  {
    path: '/fuel',
    section: 'fuel',
    labelKey: 'nav.fuel',
    icon: [
      'M4.5 20.5V5.9a1.9 1.9 0 0 1 1.9-1.9h5.2a1.9 1.9 0 0 1 1.9 1.9v14.6',
      'M3.2 20.5h11.6',
      'M7.2 7.4h3.6v3H7.2z',
      'M13.5 12h1.3a1.6 1.6 0 0 1 1.6 1.6v2.6a1.7 1.7 0 0 0 3.4 0V9.4L16.9 6.5',
    ],
  },
  {
    path: '/maintenance',
    section: 'maintenance',
    labelKey: 'nav.maintenance',
    icon: [
      'M14.7 6.3a4.2 4.2 0 0 0-5.6 5.4L4.2 16.6a2.26 2.26 0 0 0 3.2 3.2l4.9-4.9a4.2 4.2 0 0 0 5.4-5.6L15 12l-3-3 2.7-2.7z',
    ],
  },
  {
    path: '/more',
    section: 'more',
    labelKey: 'nav.more',
    icon: [
      'M5.6 4.2h3.2a1.4 1.4 0 0 1 1.4 1.4v3.2a1.4 1.4 0 0 1-1.4 1.4H5.6a1.4 1.4 0 0 1-1.4-1.4V5.6a1.4 1.4 0 0 1 1.4-1.4z',
      'M15.2 4.2h3.2a1.4 1.4 0 0 1 1.4 1.4v3.2a1.4 1.4 0 0 1-1.4 1.4h-3.2a1.4 1.4 0 0 1-1.4-1.4V5.6a1.4 1.4 0 0 1 1.4-1.4z',
      'M5.6 13.8h3.2a1.4 1.4 0 0 1 1.4 1.4v3.2a1.4 1.4 0 0 1-1.4 1.4H5.6a1.4 1.4 0 0 1-1.4-1.4v-3.2a1.4 1.4 0 0 1 1.4-1.4z',
      'M16.8 14v5.6M14 16.8h5.6',
    ],
  },
];

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, UpdateModal, AddSheet, UpdateStrip],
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
  readonly tabs = TABS;
  readonly facts = inject(NavFacts);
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
        void this.appUpdate.start();
        void import('../pwa/native-shell').then(({ NativeShell }) =>
          this.injector.get(NativeShell).start(),
        );
      }
      // A kept-open PWA can cross midnight or the weekly boundary without a cold start.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.autoBackup.check();
          void this.pushSync.sync();
          if (Date.now() - lastReminderRun > 60 * 60 * 1000) {
            lastReminderRun = Date.now();
            runReminders();
          }
        }
      });
    });
  }

  count(n: number): string {
    return n > 9 ? `${this.i18n.formatNumber(9)}+` : this.i18n.formatNumber(n);
  }

  /** A tab that is already open goes back to the top of its page. */
  toTop(path: string): void {
    if (this.url()?.split(/[?#]/)[0] === path) {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.scrollingElement?.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    }
  }

  dismissNotes(): void {
    void this.whatsNew.dismiss();
  }
        }
