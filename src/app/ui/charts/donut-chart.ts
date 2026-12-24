import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { I18n } from '../../i18n/i18n';

export interface DonutSlice {
  label: string;
  value: number;
  color?: string;
  /** Preformatted amount, shown in the legend. */
  detail?: string;
}

@Component({
  selector: 'app-donut-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { dir: 'ltr' },
  template: `
    @if (arcs().length) {
      <svg
        class="donut-chart"
        [attr.viewBox]="'0 0 ' + size + ' ' + size"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        [attr.aria-label]="label()"
      >
        @for (arc of arcs(); track arc.i) {
          <circle
            class="donut-chart__seg"
            [attr.cx]="cx"
            [attr.cy]="cy"
            [attr.r]="radius"
            [attr.stroke]="arc.color"
            [attr.stroke-dasharray]="arc.dash"
            [style.stroke-dashoffset]="arc.offset"
            [style.animation-delay.ms]="arc.i * 60"
            fill="none"
            [attr.stroke-width]="stroke"
            pathLength="100"
          />
        }
        @if (lead(); as lead) {
          <text
            class="donut-chart__hole-label"
            [attr.x]="cx"
            [attr.y]="cy - 4"
            text-anchor="middle"
          >
            {{ lead.label }}
          </text>
          <text
            class="donut-chart__hole-pct"
            [attr.x]="cx"
            [attr.y]="cy + 14"
            text-anchor="middle"
          >
            {{ lead.pct }}%
          </text>
        }
      </svg>
      @if (legend().length) {
        <ul class="donut-chart__legend">
          @for (item of legend(); track item.label) {
            <li>
              <span class="donut-chart__swatch" [style.background]="item.color"></span>
              <span>{{ item.label }} · {{ item.pct }}%{{ item.detail ? ' · ' + item.detail : '' }}</span>
            </li>
          }
        </ul>
      }
    } @else {
      <div class="donut-chart donut-chart--empty" [attr.aria-label]="label()"></div>
    }
  `,
  styles: `
    :host {
      display: block;
      direction: ltr;
    }
    .donut-chart {
      display: block;
      width: 100%;
      max-width: 11rem;
      margin-inline: auto;
      height: auto;
    }
    .donut-chart__hole-label {
      fill: var(--muted);
      font-size: 9px;
      font-weight: 600;
    }
    .donut-chart__hole-pct {
      fill: var(--text);
      font-size: 16px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .donut-chart__seg {
      transform-origin: center;
      transform: rotate(-90deg);
      animation: donut-in var(--motion-slow, 0.4s) var(--ease-out, ease-out) backwards;
    }
    @keyframes donut-in {
      from {
        opacity: 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .donut-chart__seg {
        animation: none;
      }
    }
    .donut-chart__legend {
      margin: var(--space-2) 0 0;
      padding: 0;
      list-style: none;
      font-size: 0.8rem;
      color: var(--muted);
    }
    .donut-chart__legend li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-block-end: var(--space-1);
    }
    .donut-chart__swatch {
      flex: 0 0 0.6rem;
      width: 0.6rem;
      height: 0.6rem;
      border-radius: 2px;
    }
    .donut-chart--empty {
      height: 9rem;
      border-radius: calc(var(--radius) - 8px);
      background: var(--fill-well);
    }
  `,
})
export class DonutChart {
  readonly size = 120;
  readonly cx = this.size / 2;
  readonly cy = this.size / 2;
  readonly radius = 44;
  readonly stroke = 14;
  readonly slices = input<DonutSlice[]>([]);
  readonly label = input('');

  private readonly i18n = inject(I18n);

  /** Neighbours must read as different slices: --cta is the same amber as --fuel. */
  private static readonly palette = [
    'var(--fuel)',
    'var(--petrol-muted)',
    'var(--mint)',
    'color-mix(in srgb, var(--fuel) 45%, var(--surface))',
    'var(--stop)',
  ];

  readonly total = computed(() =>
    this.slices().reduce((sum, s) => sum + (Number.isFinite(s.value) ? s.value : 0), 0),
  );

  readonly arcs = computed(() => {
    const total = this.total();
    if (total <= 0) {
      return [];
    }
    let cumulative = 0;
    return this.slices()
      .filter((s) => s.value > 0)
      .map((s, i) => {
        const pct = (s.value / total) * 100;
        const offset = 100 - cumulative;
        cumulative += pct;
        return {
          i,
          color: s.color ?? DonutChart.palette[i % DonutChart.palette.length]!,
          dash: `${pct} ${100 - pct}`,
          offset,
        };
      });
  });

  readonly legend = computed(() => {
    const total = this.total();
    if (total <= 0) {
      return [];
    }
    return this.slices()
      .filter((s) => s.value > 0)
      .map((s, i) => ({
        label: s.label,
        detail: s.detail ?? '',
        color: s.color ?? DonutChart.palette[i % DonutChart.palette.length]!,
        pct: this.i18n.formatNumber(Math.round((s.value / total) * 100), {
          maximumFractionDigits: 0,
        }),
      }));
  });

  readonly lead = computed(() => this.legend()[0] ?? null);
}
