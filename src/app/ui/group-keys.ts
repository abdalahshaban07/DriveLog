/** Arrow-key support for ARIA radio groups and tablists (WCAG/APG keyboard model). */
export function groupKeys(event: KeyboardEvent): void {
  const map: Record<string, number> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
  };
  if (!(event.key in map) && event.key !== 'Home' && event.key !== 'End') {
    return;
  }
  const root = event.currentTarget as HTMLElement | null;
  if (!root) {
    return;
  }
  const items = Array.from(
    root.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"]'),
  ).filter((el) => !(el as HTMLButtonElement).disabled);
  if (items.length === 0) {
    return;
  }
  const current = items.indexOf(document.activeElement as HTMLElement);
  if (current < 0) {
    return;
  }
  event.preventDefault();
  let next: number;
  if (event.key === 'Home') {
    next = 0;
  } else if (event.key === 'End') {
    next = items.length - 1;
  } else {
    next = (current + map[event.key]! + items.length) % items.length;
  }
  items[next]!.focus();
  items[next]!.click();
}
