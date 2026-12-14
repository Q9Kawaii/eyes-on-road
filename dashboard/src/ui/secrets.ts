import { button, el } from '../../../src/ui/dom';

/** Copies text and reports the outcome in a status element. */
export function copyText(text: string, status: HTMLElement): void {
  if (!navigator.clipboard) {
    status.textContent = 'Copying is not available here. Select the text and copy it.';
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => {
      status.textContent = 'Copied to the clipboard.';
    },
    () => {
      status.textContent = 'Copying was blocked. Select the text and copy it.';
    },
  );
}

/** A code with a copy button. */
export function copyableValue(label: string, value: string): HTMLElement {
  const status = el('span', { className: 'fine-print', attrs: { role: 'status' } });
  return el(
    'div',
    { className: 'invite' },
    el('code', { className: 'invite-code', text: value, attrs: { 'aria-label': `${label} ${value.split('').join(' ')}` } }),
    button(`Copy ${label.toLowerCase()}`, () => copyText(value, status), 'button-secondary'),
    status,
  );
}

/**
 * Panel that shows credentials once, right after they were created. The values
 * are not stored anywhere and disappear when the page changes or the panel is closed.
 */
export function credentialsPanel(title: string, rows: { label: string; value: string }[], note: string, onClose: () => void): HTMLElement {
  return el(
    'section',
    { className: 'panel', attrs: { role: 'region', 'aria-label': title } },
    el('h2', { text: title }),
    ...rows.map((row) => el('div', {}, el('p', { className: 'fine-print', text: row.label }), copyableValue(row.label, row.value))),
    el('p', { className: 'fine-print', text: note }),
    button('Done', onClose, 'button-secondary'),
  );
}
