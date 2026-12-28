// Copying a link: to the clipboard, or where the browser won't allow it, into a field to copy by hand.

/** The clipboard, when the browser lets the page write to it. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Where the clipboard can't be written: the address under the bar, selected, to copy by hand. */
export function showLink(app: HTMLElement, link: string, top: number) {
  document.getElementById('share')?.remove();
  const box = document.createElement('div');
  box.id = 'share';
  box.style.top = `${top}px`;
  const field = document.createElement('input');
  field.readOnly = true;
  field.value = link;
  field.setAttribute('aria-label', 'Link to this page');
  box.append(field);
  app.append(box);
  field.focus();
  field.select();
  const close = () => box.isConnected && box.remove();
  field.addEventListener('blur', close);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') close();
  });
}
