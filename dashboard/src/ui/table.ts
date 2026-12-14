import { button, el, replace } from '../../../src/ui/dom';
import { sortRows, type SortDirection, type SortValue } from './sort';

export interface Column<T> {
  key: string;
  label: string;
  numeric?: boolean;
  /** Value used for ordering. */
  sortValue: (row: T) => SortValue;
  /** Cell content. Defaults to the sort value as text. */
  render?: (row: T) => Node | string;
}

export interface SortableTable<T> {
  element: HTMLElement;
  setRows(rows: readonly T[]): void;
}

export interface TableOptions<T> {
  caption: string;
  columns: readonly Column<T>[];
  initialSort: { key: string; direction: SortDirection };
  emptyText: string;
  rowClass?: (row: T) => string;
}

/** Table whose column headers sort the rows. Cells are built from text nodes only. */
export function sortableTable<T>(options: TableOptions<T>): SortableTable<T> {
  let rows: readonly T[] = [];
  let sort = { ...options.initialSort };

  const head = el('tr');
  const body = el('tbody');
  const emptyRow = el('p', { className: 'state', text: options.emptyText, attrs: { role: 'status' } });
  const table = el('table', { className: 'table' }, el('caption', { className: 'visually-hidden', text: options.caption }), el('thead', {}, head), body);
  const element = el('div', {}, el('div', { className: 'table-wrap' }, table), emptyRow);

  const draw = () => {
    replace(
      head,
      ...options.columns.map((column) => {
        const active = sort.key === column.key;
        return el(
          'th',
          { className: column.numeric ? 'num' : '', attrs: { scope: 'col', ...(active ? { 'aria-sort': sort.direction } : {}) } },
          button(column.label, () => {
            sort = { key: column.key, direction: active && sort.direction === 'ascending' ? 'descending' : 'ascending' };
            draw();
          }),
        );
      }),
    );
    const column = options.columns.find((c) => c.key === sort.key) ?? options.columns[0];
    const ordered = column ? sortRows(rows, column.sortValue, sort.direction) : [...rows];
    replace(
      body,
      ...ordered.map((row) =>
        el(
          'tr',
          { className: options.rowClass?.(row) ?? '' },
          ...options.columns.map((c) => {
            const content = c.render ? c.render(row) : (c.sortValue(row) ?? '');
            return el('td', { className: c.numeric ? 'num' : '' }, typeof content === 'number' ? String(content) : content);
          }),
        ),
      ),
    );
    emptyRow.hidden = rows.length > 0;
    table.hidden = rows.length === 0;
  };

  draw();
  return {
    element,
    setRows(next) {
      rows = next;
      draw();
    },
  };
}
