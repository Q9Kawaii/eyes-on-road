import type { DbLivePicture } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { isPictureStale, pictureCaption } from '../data/livePictures';

/**
 * The latest still of one driver. Pictures older than 15 seconds are dimmed and marked stale. The small form
 * sits on a card; the large form on the driver's live page.
 */
export class PictureView {
  readonly element: HTMLElement;
  private readonly image = el('img', { className: 'lp-img', attrs: { alt: 'Latest picture of the driver, low quality', width: '160', height: '120', decoding: 'async' } });
  private readonly caption = el('figcaption', { className: 'lp-caption' });
  private readonly empty: HTMLElement | null;
  private shown = '';

  constructor(private readonly size: 'small' | 'large', emptyText?: string) {
    this.empty = emptyText ? el('p', { className: 'lp-empty fine-print', text: emptyText }) : null;
    this.element = el('figure', { className: `lp lp-${size}`, attrs: { hidden: '' } }, this.image, this.caption);
  }

  /** The element to place on the page: the figure, followed by the empty note on the large form. */
  get nodes(): Node[] {
    return this.empty ? [this.element, this.empty] : [this.element];
  }

  update(picture: DbLivePicture | undefined, now: number): void {
    if (!picture) {
      this.element.hidden = true;
      if (this.empty) this.empty.hidden = false;
      this.shown = '';
      return;
    }
    if (this.empty) this.empty.hidden = true;
    this.element.hidden = false;
    if (picture.image !== this.shown) {
      this.shown = picture.image;
      this.image.src = picture.image;
    }
    const stale = isPictureStale(picture.taken_at, now);
    this.element.dataset.stale = String(stale);
    const text = `${this.size === 'small' ? '' : 'Picture '}${pictureCaption(picture.taken_at, now)}${stale ? ', stale' : ''}`;
    if (this.caption.textContent !== text) this.caption.textContent = text;
  }
}
