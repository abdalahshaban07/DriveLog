# DriveLog design

The canonical visual specification is [`design-system/MASTER.md`](design-system/MASTER.md).
Read it before changing any user-facing interface.

## Direction

Night Receipt: a phone-first fuel utility with night canvas / warm paper slips,
amber as the only strong accent, self-hosted Outfit typography, and
restrained motion. Home uses a flat glance strip — not a paper hero card.

**Motion libraries:** none. The bar chart draw-in and the receipt count-up
use the browser's own animation API. Nav, filters, and grade chips
stay CSS/instant. Honor `prefers-reduced-motion`. See
`src/app/ui/motion/motion-policy.ts`.

**3D:** the welcome tour only, drawn with `three` in `features/welcome/scene`. It loads
after the words, stays out of the offline install, and the page prints the example
receipt instead where there is no graphics chip.

Use [Hallmark](https://www.usehallmark.com/) as an audit lens only: purposeful
screen macrostructures, biased hierarchy, one restrained accent, and no generic
AI chrome (centered-everything, purple gradients, icon-tile soup, fake metrics).
Do not install Hallmark or any other design package as a runtime dependency.

Do not install or mix in a generic design preset. Preserve the canonical
tokens, four themes, EN/AR support, RTL behavior, accessibility requirements,
and page-specific hierarchy documented in the master specification.
