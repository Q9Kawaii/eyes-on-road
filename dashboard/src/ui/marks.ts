import type { MarkShape } from '../analytics/eventCategories';
import { svg } from './svg';

/** Path of a small mark centred on (cx, cy) with half size r. */
export function markPath(shape: MarkShape, cx: number, cy: number, r: number): string {
  switch (shape) {
    case 'circle':
      return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
    case 'diamond':
      return `M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}z`;
    case 'square':
      return `M${cx - r * 0.85} ${cy - r * 0.85}h${r * 1.7}v${r * 1.7}h${-r * 1.7}z`;
    case 'triangle':
      return `M${cx} ${cy - r}L${cx + r} ${cy + r * 0.85}L${cx - r} ${cy + r * 0.85}z`;
    case 'cross': {
      const t = r * 0.38;
      return `M${cx - t} ${cy - r}h${2 * t}v${r - t}h${r - t}v${2 * t}h${-(r - t)}v${r - t}h${-2 * t}v${-(r - t)}h${-(r - t)}v${-2 * t}h${r - t}z`;
    }
  }
}

/** Small inline mark for chips and legends. Decorative: the text next to it names the category. */
export function markIcon(shape: MarkShape, size = 12): SVGSVGElement {
  const half = size / 2;
  return svg('svg', { class: 'mark', width: size, height: size, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true', focusable: 'false' }, svg('path', { d: markPath(shape, half, half, half - 1) }));
}
