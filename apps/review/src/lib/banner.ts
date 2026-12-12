// Shows the MAINTENANCE_BANNER kill switch's text at the top of every page. Dismissal lasts for the tab.

const KEY = 'dh_banner_dismissed';

export async function showMaintenanceBanner(): Promise<void> {
  const r = await fetch('/api/flags', { headers: { Accept: 'application/json' } }).catch(() => undefined);
  if (!r?.ok) return;
  const { banner } = (await r.json().catch(() => ({}))) as { banner?: string | null };
  if (!banner || sessionStorage.getItem(KEY) === banner) return;
  const bar = document.createElement('div');
  bar.setAttribute('role', 'status');
  bar.className = 'fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 border-b border-line bg-raised px-4 py-2 text-body-sm text-ink shadow-sm shadow-edge';
  const text = document.createElement('span');
  text.textContent = banner;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Dismiss';
  close.className = 'rounded-control px-2 text-ink-muted underline hover:text-ink';
  close.addEventListener('click', () => { sessionStorage.setItem(KEY, banner); bar.remove(); });
  bar.append(text, close);
  document.body.prepend(bar);
}
