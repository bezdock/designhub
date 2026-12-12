// The MAINTENANCE_BANNER kill switch is rendered into the HTML by the edge middleware (no extra request).
// Here it only gets a Dismiss button; dismissal lasts for the tab.

const KEY = 'dh_banner_dismissed';

export function wireMaintenanceBanner(): void {
  const bar = document.getElementById('dh-banner');
  if (!bar) return;
  const text = bar.textContent ?? '';
  if (sessionStorage.getItem(KEY) === text) { bar.remove(); return; }
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Dismiss';
  close.style.cssText = 'margin-left:12px;background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit';
  close.addEventListener('click', () => { sessionStorage.setItem(KEY, text); bar.remove(); });
  bar.append(close);
}
