import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { APP_VERSION, RELEASES_URL } from '../../core/config';
import { isNative } from '../../core/platform';
import { Db } from '../../data/db';
import { buildSampleDataset } from '../../domain/sample-data';
import { I18n } from '../../i18n/i18n';
import type { MsgKey } from '../../i18n/en';
import { WhatsNew } from '../../pwa/whats-new';
import type { Room, SceneCopy, WelcomeScene } from './scene/scene';

/** The colour of the tour in every look, as in welcome.scss and the splash. */
const INK = '#1c1a17';
/** The example month on the receipt. The page labels it as an example. */
const EXAMPLE_KM = 640;
const EXAMPLE_LITERS = 97;
const EXAMPLE_LINES: readonly { key: MsgKey; amount: number }[] = [
  { key: 'welcome.receipt.fuel', amount: 1392 },
  { key: 'welcome.receipt.service', amount: 850 },
  { key: 'welcome.receipt.wash', amount: 126 },
];
const EXAMPLE_PARTS: readonly { key: MsgKey; left: number }[] = [
  { key: 'parts.brakePads', left: 0.12 },
  { key: 'parts.oilFilter', left: 0.55 },
  { key: 'parts.battery', left: 0.8 },
];
const EXAMPLE_PAPERS: readonly { key: MsgKey; days: number }[] = [
  { key: 'vault.kind.license', days: 12 },
  { key: 'vault.kind.registration', days: 140 },
  { key: 'vault.kind.insurance', days: 250 },
];

/** False when the browser would have to draw the scene without a graphics chip. */
function canDraw3d(): boolean {
  const probe = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!probe;
}

@Component({
  selector: 'app-welcome',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  templateUrl: './welcome.html',
  styleUrl: './welcome.scss',
})
export class WelcomePage {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly whatsNew = inject(WhatsNew);
  private readonly router = inject(Router);

  readonly native = isNative();
  readonly version = APP_VERSION;
  readonly releasesUrl = RELEASES_URL;
  readonly lines = EXAMPLE_LINES;
  readonly total = EXAMPLE_LINES.reduce((sum, line) => sum + line.amount, 0);
  readonly perKm = this.total / EXAMPLE_KM;
  readonly points = ['pump', 'service', 'papers', 'private'] as const;

  readonly hasCar = computed(() => !!this.db.car());
  /** The first open of the phone app is the tour alone: nothing about the website. */
  readonly tourOnly = computed(() => this.native && !this.hasCar());

  private readonly tour = viewChild.required<ElementRef<HTMLElement>>('tour');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  /** The step the reader is on; 0 is the opening. */
  readonly step = signal(0);
  /** The 3D view is drawn and may be shown. */
  readonly lit = signal(false);
  /** No 3D here: the page prints the example receipt instead. */
  readonly flat = signal(false);

  private readonly still =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private view: WelcomeScene | null = null;
  private building = Promise.resolve();
  private wanted = false;
  private inView = false;
  private gone = false;

  constructor() {
    const destroyed = inject(DestroyRef);
    this.i18n.pageInk.set(INK);
    afterNextRender(() => {
      this.flat.set(!canDraw3d());
      this.follow(destroyed);
    });
    effect(() => {
      this.i18n.language();
      untracked(() => {
        if (this.wanted) {
          this.build();
        }
      });
    });
    destroyed.onDestroy(() => {
      this.gone = true;
      this.i18n.pageInk.set(null);
      this.view?.dispose(true);
    });
  }

  money(value: number): string {
    return this.i18n.formatNumber(value, { style: 'currency', currency: 'EGP' });
  }

  /** The other language, written in that language so its readers can find it. */
  async switchLanguage(): Promise<void> {
    await this.i18n.setLanguage(this.i18n.language() === 'ar' ? 'en' : 'ar');
  }

  async trySample(): Promise<void> {
    await this.db.installSampleData(buildSampleDataset());
    await this.router.navigateByUrl('/');
  }

  /** Scrolls to the next step. */
  more(): void {
    const steps = this.tour().nativeElement.querySelectorAll('.step');
    steps[this.step() + 1]?.scrollIntoView({ behavior: this.still ? 'auto' : 'smooth' });
  }

  /** Ties the view to the scroll position, and draws only while someone can see it. */
  private follow(destroyed: DestroyRef): void {
    const tour = this.tour().nativeElement;
    const root = document.documentElement;
    const leaving = new AbortController();
    const on = { passive: true, signal: leaving.signal };

    const place = () => {
      const progress = this.progress();
      this.step.set(Math.round(progress));
      this.view?.goTo(progress);
    };
    const play = () => this.view?.play(this.inView && !document.hidden);
    addEventListener('scroll', place, on);
    window.addEventListener(
      'resize',
      () => {
        this.view?.resize(this.room());
        place();
      },
      on,
    );
    document.addEventListener('visibilitychange', play, on);
    window.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if (e.pointerType === 'mouse') {
          this.view?.lean((e.clientX / innerWidth) * 2 - 1);
        }
      },
      on,
    );
    // Android can take the graphics memory back while the app is away.
    this.canvas().nativeElement.addEventListener('webglcontextrestored', () => this.build(), on);
    if (typeof IntersectionObserver === 'function') {
      const watcher = new IntersectionObserver(([entry]) => {
        this.inView = !!entry?.isIntersecting;
        play();
        if (this.inView && !this.wanted && !this.flat()) {
          this.wanted = true;
          this.build();
        }
      });
      watcher.observe(tour);
      destroyed.onDestroy(() => watcher.disconnect());
    }
    root.style.scrollSnapType = this.tourOnly() ? 'y mandatory' : 'y proximity';
    destroyed.onDestroy(() => {
      leaving.abort();
      root.style.scrollSnapType = '';
    });
    place();
  }

  /** How far the tour is scrolled, in steps. */
  private progress(): number {
    const { top, height } = this.tour().nativeElement.getBoundingClientRect();
    const last = this.points.length;
    return height ? Math.min(last, Math.max(0, (-top / height) * (last + 1))) : 0;
  }

  /** What the words leave free for the scene. */
  private room(): Room {
    const tour = this.tour().nativeElement;
    return {
      top: tour.querySelector<HTMLElement>('.brand')!.getBoundingClientRect().height + 20,
      bottoms: [...tour.querySelectorAll<HTMLElement>('.step__text')].map((text) => text.offsetTop),
    };
  }

  /** Builds the scene, or builds it again in another language. One at a time: they share a canvas. */
  private build(): void {
    this.building = this.building.then(async () => {
      if (this.gone || this.flat()) {
        return;
      }
      const intro = !this.lit() && this.progress() < 0.2;
      this.view?.dispose();
      this.view = null;
      try {
        const [{ createScene }] = await Promise.all([
          import('./scene/scene'),
          ...['500', '600', '700'].map((weight) => document.fonts.load(`${weight} 40px Outfit`)),
        ]);
        const view = await createScene(this.canvas().nativeElement, this.sceneCopy(), {
          still: this.still,
          intro,
          progress: this.progress(),
          room: this.room(),
        });
        if (this.gone) {
          view.dispose(true);
          return;
        }
        this.view = view;
        view.goTo(this.progress());
        view.play(this.inView && !document.hidden);
        this.lit.set(true);
      } catch {
        // No graphics after all, or no internet to fetch the scene: the receipt is enough.
        this.lit.set(false);
        this.flat.set(true);
      }
    });
  }

  private sceneCopy(): SceneCopy {
    const t = (key: MsgKey, params?: Record<string, string | number>) => this.i18n.t(key, params);
    const language = this.i18n.language();
    return {
      rtl: language === 'ar',
      font: getComputedStyle(document.body).fontFamily,
      receipt: {
        title: t('welcome.receipt.title'),
        lines: this.lines.map((line) => [t(line.key), this.money(line.amount)]),
        total: [t('welcome.receipt.total'), this.money(this.total)],
        perKm: [t('welcome.receipt.perKm'), this.money(this.perKm)],
      },
      pump: {
        liters: 32.5,
        price: EXAMPLE_LINES[0]!.amount / EXAMPLE_LITERS,
        labels: [t('fillUp.cost'), t('fillUp.liters')],
        number: (value, digits) =>
          this.i18n.formatNumber(value, {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          }),
      },
      parts: EXAMPLE_PARTS.map(({ key, left }) => ({ name: t(key), left })),
      papers: EXAMPLE_PAPERS.map(({ key, days }) => ({
        name: t(key),
        note: t('home.license.days', { days }),
        left: days / 365,
      })),
      shot: `screenshots/welcome-${language}.webp`,
    };
  }
}
