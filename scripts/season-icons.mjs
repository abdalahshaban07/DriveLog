/**
 * Draws the app icons for the occasions in Seasons.java.
 *
 *   node scripts/season-icons.mjs            writes android/app/src/main/res
 *   node scripts/season-icons.mjs out.html   also writes a page to look at them
 *
 * Everything is a path on the 512 pixels that Android shows of an icon. A circle of
 * 235 around the middle is what every phone shows, whatever shape it cuts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RES = join(dirname(fileURLToPath(import.meta.url)), '../android/app/src/main/res');
const FUEL = '#E8A317';

const n = (v) => String(Math.round(v * 10) / 10);
const fill = (d, color) => ({ d, fill: color });
const line = (d, color, width) => ({ d, stroke: color, width });
const circle = (x, y, r, color) =>
  fill(`M${n(x - r)},${n(y)}a${n(r)},${n(r)} 0 1 0 ${n(2 * r)},0a${n(r)},${n(r)} 0 1 0 ${n(-2 * r)},0z`, color);
const oval = (x, y, rx, ry, color) =>
  fill(`M${n(x - rx)},${n(y)}a${n(rx)},${n(ry)} 0 1 0 ${n(2 * rx)},0a${n(rx)},${n(ry)} 0 1 0 ${n(-2 * rx)},0z`, color);
const box = (x, y, w, h, color) => fill(`M${n(x)},${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`, color);
const group = (x, y, scale, parts) => ({ x, y, scale, parts });

/** The same shapes as ic_launcher_mono.xml. */
const PUMP = [
  {
    ...fill(
      'M186,137h93a28,28 0 0 1 28,28v184h-149v-184a28,28 0 0 1 28,-28zM189,155a14,14 0 0 0 -14,14v52a14,14 0 0 0 14,14h87a14,14 0 0 0 14,-14v-52a14,14 0 0 0 -14,-14z',
      FUEL,
    ),
    evenOdd: true,
  },
  line('M153,354h159', FUEL, 28),
  line('M305,256h7a19.5,19.5 0 0 1 19.5,19.5v41a18.5,18.5 0 0 0 37,0v-64', FUEL, 17.5),
  line('M325,162l49.5,46v44.5h-6l-33,-20v-27l10,-14l10,-1', FUEL, 17),
];

/** Moon with its open side to the right, inside a circle of radius r. */
const moon = (x, y, r, color) =>
  fill(
    `M${n(x + r * 0.45)},${n(y - r * 0.89)}a${n(r)},${n(r)} 0 1 0 0,${n(r * 1.78)}a${n(r * 0.98)},${n(r * 0.98)} 0 0 1 0,${n(-r * 1.78)}z`,
    color,
  );
const star = (x, y, r, color) => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const at = i % 2 ? r * 0.45 : r;
    return `${n(x + at * Math.cos(a))},${n(y + at * Math.sin(a))}`;
  });
  return fill(`M${points.join('L')}z`, color);
};
const flower = (x, y, r, petals, middle) => [
  ...Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return circle(x + r * 0.62 * Math.cos(a), y + r * 0.62 * Math.sin(a), r * 0.42, petals);
  }),
  circle(x, y, r * 0.36, middle),
];
const egg = (x, y, w, color, stripe) => {
  const h = w * 1.3;
  return [
    fill(
      `M${n(x)},${n(y - h)}c${n(w * 0.38)},0 ${n(w / 2)},${n(h * 0.42)} ${n(w / 2)},${n(h * 0.62)}a${n(w / 2)},${n(h * 0.38)} 0 0 1 ${n(-w)},0c0,${n(-h * 0.2)} ${n(w * 0.12)},${n(-h * 0.62)} ${n(w / 2)},${n(-h * 0.62)}z`,
      color,
    ),
    line(
      `M${n(x - w * 0.4)},${n(y - h * 0.42)}l${n(w * 0.2)},${n(-h * 0.12)}l${n(w * 0.2)},${n(h * 0.12)}l${n(w * 0.2)},${n(-h * 0.12)}l${n(w * 0.2)},${n(h * 0.12)}`,
      stripe,
      w * 0.11,
    ),
  ];
};
const balloon = (x, y, r, color, tieX, tieY) => [
  line(`M${n(x)},${n(y + r * 1.2)}Q${n(x)},${n((y + tieY) / 2 + r)} ${n(tieX)},${n(tieY)}`, '#F3E9D2', 6),
  oval(x, y, r, r * 1.18, color),
  fill(`M${n(x - 9)},${n(y + r * 1.32)}l9,-14l9,14z`, color),
  oval(x - r * 0.36, y - r * 0.42, r * 0.17, r * 0.26, '#FFFFFF'),
];

const RED = '#D9382E';
const WHITE = '#FFF8EA';
const GOLD = '#FFD978';

export const ICONS = {
  christmas: {
    back: '#12303A',
    parts: [
      ...[
        [92, 190, 9],
        [120, 300, 11],
        [404, 128, 11],
        [428, 236, 8],
        [408, 334, 11],
        [330, 74, 8],
        [98, 372, 8],
        [246, 446, 8],
      ].map(([x, y, r]) => circle(x, y, r, WHITE)),
      group(18, 42, 0.95, PUMP),
      // Snow on the foot of the pump, then the hat.
      line('M158,374h160', WHITE, 14),
      fill('M160,168C168,96 226,58 300,74C340,83 352,112 346,142C332,118 314,112 298,118C314,134 320,150 320,168z', RED),
      line('M160,172h162', WHITE, 36),
      circle(344, 152, 23, WHITE),
    ],
  },
  ramadan: {
    back: '#1D1846',
    parts: [
      moon(286, 104, 58, GOLD),
      star(312, 104, 17, WHITE),
      star(400, 128, 12, WHITE),
      group(66, 36, 0.92, PUMP),
      // The lantern stands in front.
      group(-446, -208, 1.62, [
        line('M365,196a18,18 0 1 1 0.1,0', GOLD, 9),
        fill('M330,236q35,-52 70,0z', RED),
        fill('M330,247h70l14,76h-98z', '#2FA7A0'),
        fill('M352,247h26l6,76h-38z', '#FFE9A8'),
        fill('M316,323h98l-14,34h-70z', RED),
        box(322, 234, 86, 13, GOLD),
        box(316, 317, 98, 11, GOLD),
        box(322, 353, 86, 16, GOLD),
      ]),
    ],
  },
  fitr: {
    back: '#0E4A48',
    parts: [
      moon(150, 156, 74, GOLD),
      star(178, 156, 20, WHITE),
      ...balloon(290, 116, 44, '#F2607D', 330, 300),
      ...balloon(384, 158, 42, '#5BB7F0', 336, 300),
      ...balloon(340, 214, 40, '#F7F1E1', 334, 312),
      group(-10, 108, 0.86, PUMP),
    ],
  },
  spring: {
    back: '#1E6A3C',
    parts: [
      group(20, 0, 0.94, PUMP),
      line('M118,372C112,300 118,250 124,214', '#9BE07A', 11),
      fill('M116,310c-34,-4 -44,-26 -44,-40c26,0 44,14 44,40z', '#9BE07A'),
      ...flower(126, 196, 46, '#FF9CC2', '#FFE08A'),
      ...flower(334, 100, 36, WHITE, '#FFC93C'),
      ...egg(152, 420, 74, '#F2607D', WHITE),
      ...egg(236, 440, 78, '#5BB7F0', WHITE),
      ...egg(322, 422, 74, '#FFE08A', '#F2607D'),
    ],
  },
  adha: {
    back: '#173B55',
    parts: [
      moon(136, 134, 62, GOLD),
      star(160, 134, 17, WHITE),
      group(62, 0, 0.95, PUMP),
      // Legs, wool, then the head.
      line('M150,378v42M184,384v38M226,384v38M258,376v44', '#2B2320', 17),
      ...[
        [136, 334, 34],
        [166, 300, 38],
        [212, 292, 40],
        [256, 308, 36],
        [272, 346, 32],
        [240, 368, 34],
        [196, 372, 36],
        [156, 364, 34],
      ].map(([x, y, r]) => circle(x, y, r, WHITE)),
      oval(204, 334, 62, 44, WHITE),
      fill('M84,292c4,-20 48,-22 54,0c4,24 -8,62 -27,62c-19,0 -30,-38 -27,-62z', '#2B2320'),
      oval(80, 304, 18, 9, '#2B2320'),
      oval(142, 304, 18, 9, '#2B2320'),
      circle(111, 282, 24, WHITE),
      circle(100, 316, 5, WHITE),
      circle(122, 316, 5, WHITE),
    ],
  },
  mawlid: {
    back: '#5A1546',
    parts: [
      group(64, 26, 0.92, PUMP),
      // The sugar doll: her paper fans, the dress, then the crown.
      circle(150, 190, 82, '#F2607D'),
      circle(150, 190, 64, '#FFE08A'),
      circle(150, 190, 47, '#2FA7A0'),
      ...Array.from({ length: 12 }, (_, i) => {
        const a = (Math.PI / 6) * i;
        return circle(150 + 82 * Math.cos(a), 190 + 82 * Math.sin(a), 13, WHITE);
      }),
      fill('M150,226C110,250 84,330 74,398C120,416 180,416 226,398C216,330 190,250 150,226z', '#FF8DB8'),
      line('M91,342c38,12 80,12 118,0', WHITE, 11),
      line('M79,384c46,14 96,14 142,0', GOLD, 13),
      line('M126,262l-30,42l34,8M174,262l30,42l-34,8', '#F6C9A2', 15),
      circle(150, 192, 34, '#5B2C1D'),
      circle(150, 200, 26, '#F6C9A2'),
      fill('M118,176l6,-38l16,18l10,-26l10,26l16,-18l6,38z', GOLD),
    ],
  },
  october: {
    back: '#2C5D86',
    parts: [
      group(-6, 62, 0.94, PUMP),
      line('M176,206V72', '#F3E9D2', 12),
      fill('M182,70C232,48 276,94 330,72V112C276,134 232,88 182,110z', RED),
      fill('M182,109C232,87 276,133 330,111V152C276,174 232,128 182,150z', '#FFFFFF'),
      fill('M182,149C232,127 276,173 330,151V192C276,214 232,168 182,190z', '#101010'),
      // The eagle, as much of it as an icon can show.
      fill('M256,118l7,9l16,-3l-4,24l-12,6l-2,12h-10l-2,-12l-12,-6l-4,-24l16,3z', '#C8932A'),
      star(112, 214, 15, WHITE),
      star(396, 150, 15, WHITE),
      star(420, 330, 12, WHITE),
    ],
  },
};

const flat = (parts) => parts.flat();

function svg({ back, parts }) {
  const draw = (list) =>
    flat(list)
      .map((p) =>
        p.parts
          ? `<g transform="translate(${p.x} ${p.y}) scale(${p.scale})">${draw(p.parts)}</g>`
          : `<path d="${p.d}" fill="${p.fill ?? 'none'}" ${p.evenOdd ? 'fill-rule="evenodd"' : ''} ${
              p.stroke
                ? `stroke="${p.stroke}" stroke-width="${n(p.width)}" stroke-linecap="round" stroke-linejoin="round"`
                : ''
            }/>`,
      )
      .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="${back}" d="M0 0h512v512H0z"/>${draw(parts)}</svg>`;
}

function vector({ parts }) {
  const draw = (list, pad) =>
    flat(list)
      .map((p) => {
        if (p.parts) {
          return `${pad}<group android:translateX="${p.x}" android:translateY="${p.y}" android:scaleX="${p.scale}" android:scaleY="${p.scale}">\n${draw(p.parts, `${pad}    `)}\n${pad}</group>`;
        }
        const looks = p.stroke
          ? `android:strokeColor="${p.stroke}" android:strokeWidth="${n(p.width)}" android:strokeLineCap="round" android:strokeLineJoin="round"`
          : `android:fillColor="${p.fill}"${p.evenOdd ? ' android:fillType="evenOdd"' : ''}`;
        return `${pad}<path ${looks} android:pathData="${p.d}" />`;
      })
      .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Drawn by scripts/season-icons.mjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="768"
    android:viewportHeight="768">
    <group android:translateX="128" android:translateY="128">
${draw(parts, '        ')}
    </group>
</vector>
`;
}

const adaptive = (name, back) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Drawn by scripts/season-icons.mjs. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background>
        <color android:color="${back}" />
    </background>
    <foreground android:drawable="@drawable/season_${name}" />
    <monochrome android:drawable="@drawable/ic_launcher_mono" />
</adaptive-icon>
`;

mkdirSync(join(RES, 'mipmap-anydpi-v26'), { recursive: true });
for (const [name, icon] of Object.entries(ICONS)) {
  writeFileSync(join(RES, 'drawable', `season_${name}.xml`), vector(icon));
  writeFileSync(join(RES, 'mipmap-anydpi-v26', `ic_launcher_${name}.xml`), adaptive(name, icon.back));
}
console.log(`${Object.keys(ICONS).length} icons`);

const page = process.argv[2];
if (page) {
  const cells = Object.entries(ICONS)
    .map(
      ([name, icon]) =>
        `<figure><div class="big">${svg(icon)}</div><div class="small">${svg(icon)}</div><div class="small sq">${svg(icon)}</div><figcaption>${name}</figcaption></figure>`,
    )
    .join('');
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><style>body{background:#8a94a6;font:14px sans-serif;display:grid;grid-template-columns:repeat(4,280px);gap:14px;margin:14px}figure{margin:0;display:flex;flex-wrap:wrap;gap:8px;align-items:end}.big{width:200px;height:200px;border-radius:50%;overflow:hidden}.small{width:52px;height:52px;border-radius:50%;overflow:hidden}.sq{border-radius:14px}figcaption{width:100%}</style>${cells}`,
  );
}
