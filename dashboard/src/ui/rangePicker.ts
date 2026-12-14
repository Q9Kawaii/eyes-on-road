import { el } from '../../../src/ui/dom';
import { RANGE_OPTIONS, type RangeDays } from '../data/fleetData';

/** Segmented control for the reporting range. */
export function rangePicker(current: RangeDays, onChange: (days: RangeDays) => void): HTMLElement {
  const group = el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Reporting range' } });
  for (const days of RANGE_OPTIONS) {
    group.append(
      el('button', {
        text: `${days} days`,
        attrs: { type: 'button', 'aria-pressed': String(days === current) },
        on: { click: () => onChange(days) },
      }),
    );
  }
  return group;
}
