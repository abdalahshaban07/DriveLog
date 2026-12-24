import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { fetchFreeCoachText, isAssistantOnline, usableCoachText } from '../../data/assistant';
import { Db } from '../../data/db';
import { todayDateOnly } from '../../domain/dues';
import { partDefinitionLabel } from '../../domain/part-name';
import { homeHealthSummary } from '../../domain/vehicle-facts';
import {
  healthScore,
  joinHealthNames,
  packHealthInsight,
  sectionForStatus,
  type HealthFactInput,
  type HealthItem,
} from '../../domain/vehicle-health';
import type { MsgKey } from '../../i18n/en';
import { I18n } from '../../i18n/i18n';
import { PageHeader } from '../../ui/page-header';
import { PageLine } from '../../ui/page-line/page-line';
import { HealthRow } from '../../ui/health-row/health-row';

type HealthSectionKey = 'attention' | 'upcoming' | 'healthy' | 'tracking';

@Component({
  selector: 'app-health',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeader, PageLine, HealthRow, RouterLink],
  templateUrl: './health.html',
  styleUrl: './health.scss',
})
export class HealthPage {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly router = inject(Router);

  readonly insight = signal('');
  readonly insightBusy = signal(false);
  readonly insightSource = signal<'local' | 'ai'>('local');
  readonly insightFailed = signal(false);
  private insightToken = 0;
  private insightCall: AbortController | null = null;
  private readonly stopOnLeave = inject(DestroyRef).onDestroy(() => this.insightCall?.abort());

  readonly online = computed(() => isAssistantOnline(this.db));

  readonly focus = signal<HealthSectionKey | null>(null);

  readonly sections: {
    key: HealthSectionKey;
    title: MsgKey;
    glance: MsgKey;
  }[] = [
    {
      key: 'attention',
      title: 'health.section.attention',
      glance: 'health.glance.attention',
    },
    {
      key: 'upcoming',
      title: 'health.section.upcoming',
      glance: 'health.glance.upcoming',
    },
    {
      key: 'healthy',
      title: 'health.section.healthy',
      glance: 'health.glance.healthy',
    },
    {
      key: 'tracking',
      title: 'health.section.tracking',
      glance: 'health.glance.tracking',
    },
  ];

  readonly grouped = computed(() => {
    const summary = homeHealthSummary(this.db);
    const items = summary.facts?.healthItems ?? [];
    return {
      attention: items.filter((i) => sectionForStatus(i.status) === 'attention'),
      upcoming: items.filter((i) => sectionForStatus(i.status) === 'upcoming'),
      healthy: items.filter((i) => sectionForStatus(i.status) === 'healthy'),
      tracking: items.filter((i) => sectionForStatus(i.status) === 'tracking'),
    };
  });

  readonly attentionCount = computed(() => this.grouped().attention.length);

  readonly score = computed(() => {
    const g = this.grouped();
    return healthScore(
      [...g.attention, ...g.upcoming, ...g.healthy, ...g.tracking].map((item) => item.status),
    );
  });

  readonly tone = computed((): 'ok' | 'warn' | 'stop' => {
    const score = this.score();
    if (score == null || score >= 80) return 'ok';
    if (score >= 50) return 'warn';
    return 'stop';
  });

  readonly nextUp = computed(() => {
    const g = this.grouped();
    if (g.attention[0]) return g.attention[0];
    const pool = [...g.upcoming, ...g.healthy].filter((item) => item.remainingKm != null);
    pool.sort((a, b) => a.remainingKm! - b.remainingKm!);
    return pool[0] ?? g.upcoming[0] ?? null;
  });

  readonly visibleSections = computed(() => {
    const focus = this.focus();
    return focus ? this.sections.filter((sec) => sec.key === focus) : this.sections;
  });

  readonly isEmpty = computed(() => {
    const g = this.grouped();
    return (
      g.attention.length === 0 &&
      g.upcoming.length === 0 &&
      g.healthy.length === 0 &&
      g.tracking.length === 0
    );
  });

  /** Remote coach text when we have it. The card always has localInsight underneath. */
  readonly shownInsight = computed(() => this.insight().trim() || this.localInsight());

  readonly insightPack = computed(() => {
    const g = this.grouped();
    this.i18n.language();
    const attention = [...g.attention].sort((a, b) => severity(a.status) - severity(b.status));
    return packHealthInsight({
      attention: attention.slice(0, 4).map((item) => this.factInput(item)),
      upcoming: g.upcoming.slice(0, 3).map((item) => this.factInput(item)),
      watch: null,
      total: g.attention.length + g.upcoming.length + g.healthy.length + g.tracking.length,
      urgentLabel: this.i18n.t('health.insight.factsUrgent'),
      nextLabel: this.i18n.t('health.insight.factsNext'),
      noneLabel: this.i18n.t('health.insight.factsNone'),
    });
  });

  readonly localInsight = computed(() => {
    const pack = this.insightPack();
    const lang = this.i18n.language();
    switch (pack.kind) {
      case 'attention': {
        const head = this.i18n.t('health.insight.attention', {
          details: joinHealthNames(pack.urgent, lang),
        });
        return pack.next
          ? `${head} ${this.i18n.t('health.insight.follow', { detail: pack.next })}`
          : head;
      }
      case 'next':
        return pack.lines
          .map((detail, index) =>
            index === 0
              ? this.i18n.t('health.insight.next', { detail })
              : this.i18n.t('health.insight.part', { detail }),
          )
          .join('\n');
      case 'quiet':
        return this.grouped().healthy.length
          ? this.i18n.t('health.summary.ok')
          : this.i18n.t('health.insight.quiet');
      case 'empty':
        return this.i18n.t('health.insight.empty');
      default: {
        const _never: never = pack;
        return _never;
      }
    }
  });

  constructor() {
    this.restoreInsight();
  }

  toggleFocus(key: HealthSectionKey): void {
    this.focus.update((cur) => (cur === key ? null : key));
  }

  partLabel(item: HealthItem): string {
    return partDefinitionLabel(item.part, (key) => this.i18n.t(key as MsgKey));
  }

  factInput(item: HealthItem): HealthFactInput {
    return {
      name: this.partLabel(item),
      status: this.i18n.t(healthStatusKey(item.status)),
      remain: this.factRemain(item),
    };
  }

  factRemain(item: HealthItem): string {
    if (item.remainingKm != null) {
      if (item.remainingKm < 0) {
        return this.i18n.t('health.insight.overdueKm', { n: Math.round(-item.remainingKm) });
      }
      return this.i18n.t('health.insight.remainKm', { n: Math.round(item.remainingKm) });
    }
    if (item.remainingMonths != null) {
      return this.i18n.t('health.insight.remainMonths', { n: item.remainingMonths });
    }
    return this.i18n.t('health.insight.noRemain');
  }

  /** Opening the page shows today's saved answer or the local summary. It never calls out. */
  private restoreInsight(): void {
    const settings = this.db.settings();
    if (!this.online() || settings.healthInsightDay !== insightCacheDay()) return;
    const cached = usableCoachText(settings.healthInsightText ?? '', this.i18n.language());
    if (!cached) return;
    this.insight.set(cached);
    this.insightSource.set('ai');
  }

  /** The button: the only thing here that sends part status to the online coach. */
  async loadInsight(): Promise<void> {
    const token = ++this.insightToken;
    this.insightCall?.abort();
    this.insightFailed.set(false);
    if (!this.online()) {
      this.insight.set('');
      this.insightSource.set('local');
      this.insightBusy.set(false);
      return;
    }

    const lang = this.i18n.language();
    const pack = this.insightPack();
    if (pack.kind === 'empty') {
      this.insight.set('');
      this.insightSource.set('local');
      return;
    }

    // Whatever is on screen stays until a new answer arrives. A miss is not stored.
    const call = new AbortController();
    this.insightCall = call;
    this.insightBusy.set(true);
    try {
      const user = `${this.i18n.t('health.insight.prompt')}\n\n${pack.facts}`;
      const raw = await fetchFreeCoachText(lang, this.i18n.t('health.insight.system'), user, call.signal);
      if (token !== this.insightToken) return;
      const remote = raw ? usableCoachText(raw, lang) : null;
      if (!remote) {
        this.insightFailed.set(true);
        return;
      }
      this.insight.set(remote);
      this.insightSource.set('ai');
      await this.db.updateSettings({
        healthInsightText: remote,
        healthInsightDay: insightCacheDay(),
      });
    } catch {
      if (token === this.insightToken) this.insightFailed.set(true);
    } finally {
      if (token === this.insightToken) this.insightBusy.set(false);
    }
  }
}

function insightCacheDay(): string {
  return `${todayDateOnly()}:v2`;
}

function healthStatusKey(status: HealthItem['status']): MsgKey {
  switch (status) {
    case 'good':
      return 'health.status.good';
    case 'soon':
      return 'health.status.soon';
    case 'due':
      return 'health.status.due';
    case 'overdue':
      return 'health.status.overdue';
    case 'inspect':
      return 'health.status.inspect';
    case 'unknown':
      return 'health.status.unknown';
    case 'critical':
      return 'health.status.critical';
    default: {
      const _never: never = status;
      return _never;
    }
  }
}

function severity(status: HealthItem['status']): number {
  switch (status) {
    case 'critical':
      return 0;
    case 'overdue':
      return 1;
    case 'due':
      return 2;
    case 'inspect':
      return 3;
    case 'soon':
      return 4;
    case 'unknown':
      return 5;
    case 'good':
      return 6;
    default: {
      const _never: never = status;
      return _never;
    }
  }
}
