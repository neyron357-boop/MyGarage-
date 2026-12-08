/**
 * The window's title (v1.58.2, the WhatsApp audit М2): the screen names it; a PC puts the number of unread WhatsApp messages
 * before it — «(3) Доска — MyGarage», as WhatsApp Web's own tab.
 */
let base = '';
let count = 0;

function apply() {
  const next = count > 0 ? `(${count > 99 ? '99+' : count}) ${base}` : base;
  if (next && document.title !== next) document.title = next;
}

/** The screen's own title. */
export function setWindowTitle(title: string) {
  base = title;
  apply();
}

/** The unread before it (0 — none). */
export function setTitleCount(n: number) {
  if (!base) base = document.title.replace(/^\(\d+\+?\) /, '');
  count = Math.max(0, n);
  apply();
}
