type Child = Node | string | null | undefined | false;

type Handlers = {
  [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void;
};

export interface ElOptions {
  className?: string;
  /** Text content. Always assigned through textContent, never parsed as markup. */
  text?: string;
  attrs?: Record<string, string>;
  on?: Handlers;
}

/** Creates an element. Dynamic strings only ever reach the DOM as text nodes or attribute values. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElOptions = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  for (const [name, value] of Object.entries(options.attrs ?? {})) node.setAttribute(name, value);
  for (const [type, handler] of Object.entries(options.on ?? {})) {
    node.addEventListener(type, handler as EventListener);
  }
  append(node, children);
  return node;
}

export function append(parent: ParentNode, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  return el('button', { className, text: label, attrs: { type: 'button' }, on: { click: onClick } });
}

/** Labelled form control. The label is associated through nesting. */
export function field(label: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  return el(
    'label',
    { className: 'field' },
    el('span', { className: 'field-label', text: label }),
    control,
    hint ? el('span', { className: 'field-hint', text: hint }) : null,
  );
}

export function input(options: {
  type?: string;
  name: string;
  autocomplete?: string;
  required?: boolean;
  value?: string;
  maxLength?: number;
}): HTMLInputElement {
  const attrs: Record<string, string> = { name: options.name, type: options.type ?? 'text' };
  if (options.autocomplete) attrs.autocomplete = options.autocomplete;
  if (options.required) attrs.required = '';
  if (options.maxLength) attrs.maxlength = String(options.maxLength);
  const node = el('input', { attrs });
  if (options.value) node.value = options.value;
  return node;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pair = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pair(m)}:${pair(s)}` : `${pair(m)}:${pair(s)}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const EVENT_LABELS: Record<string, string> = {
  EYES_CLOSED: 'Eyes closed',
  MICROSLEEP: 'Microsleep',
  FATIGUE: 'Fatigue',
  YAWN: 'Yawn',
  HEAD_NOD: 'Head nod',
  LOOK_AWAY: 'Looking away',
  PHONE_USE: 'Phone use',
  NO_FACE: 'Face not visible',
  CAMERA_BLOCKED: 'Camera blocked',
  LOW_LIGHT: 'Low light',
  TAMPER_APP_HIDDEN: 'App in background',
  CAMERA_LOST: 'Camera lost',
  DEVICE_REMOVED: 'Phone removed from stand',
  LOOKING_AT_PHONE: 'Looking at phone',
  OFFLINE: 'No connection',
  PHONE_CALL: 'Possible phone call',
  APP_CLOSED: 'App closed during trip',
  MONITORING_PAUSED: 'Monitoring paused',
  APP_UNFOCUSED: 'App out of focus',
};

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] ?? type;
}

export function formatDurationShort(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

/** Replaces all children of a node, skipping empty values. */
export function replace(parent: ParentNode & Node, ...children: Child[]): void {
  clear(parent);
  append(parent, children);
}
