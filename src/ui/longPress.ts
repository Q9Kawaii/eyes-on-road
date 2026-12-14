export const DEFAULT_HOLD_MS = 1500;

/**
 * Makes an element trigger only after it has been held, so a stray tap cannot
 * end a trip. Works with pointer input and with the keyboard (hold Space or Enter).
 * While held the element has the "holding" class for progress styling.
 */
export function onLongPress(target: HTMLElement, onTrigger: () => void, holdMs: number = DEFAULT_HOLD_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    target.classList.remove('holding');
  };
  const begin = () => {
    if (timer) return;
    target.classList.add('holding');
    target.style.setProperty('--hold-ms', `${holdMs}ms`);
    timer = setTimeout(() => {
      cancel();
      onTrigger();
    }, holdMs);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      begin();
    }
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === ' ' || event.key === 'Enter') cancel();
  };
  const onContextMenu = (event: Event) => event.preventDefault();

  target.addEventListener('pointerdown', begin);
  target.addEventListener('pointerup', cancel);
  target.addEventListener('pointerleave', cancel);
  target.addEventListener('pointercancel', cancel);
  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', cancel);
  target.addEventListener('contextmenu', onContextMenu);

  return () => {
    cancel();
    target.removeEventListener('pointerdown', begin);
    target.removeEventListener('pointerup', cancel);
    target.removeEventListener('pointerleave', cancel);
    target.removeEventListener('pointercancel', cancel);
    target.removeEventListener('keydown', onKeyDown);
    target.removeEventListener('keyup', onKeyUp);
    target.removeEventListener('blur', cancel);
    target.removeEventListener('contextmenu', onContextMenu);
  };
}
