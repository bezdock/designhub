// Small DOM helpers for the static tool pages. No inline styles in the HTML: colors are set through the CSSOM,
// which the page's content security policy allows.
export function $<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
}

export function setColor(el: HTMLElement, fg: string, bg: string) {
  el.style.setProperty('color', fg);
  el.style.setProperty('background-color', bg);
}
