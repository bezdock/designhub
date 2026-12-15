// designhub render with --check or --png: renders through designhub-native, then loads the page in Chromium.
import { backdropContrast, hideText, pageChecks, settleAnimations, type Backdrop, type Finding } from './checks.js';
import { runNative } from './native.js';

export const RENDER_HELP = `Render a screen to HTML, check it in a browser, or take a screenshot.

Usage: designhub render <screen> [options]

  --state <s>        One state (default: every state when checking, else default)
  --platform <p>     web, ios or android (default: each platform the screen declares when checking)
  --theme <t>        light or dark (default light)
  --proto            A clickable prototype of every screen reachable from this one
  --out <file>       Write HTML here instead of stdout
  --check            Run layout and accessibility checks: overflow, clipped text, target size, overlap,
                     contrast, one primary action, heading order, line length, accessible names
  --png <file>       Screenshot (needs Playwright)
  --width <px>       Viewport width for --png (default 390)

Checks print one line per finding and exit 1 when there are any. They need Playwright: npm i -D playwright
`;

type Opts = { id: string; state?: string; platform?: string; theme?: string; png?: string; width: number; check: boolean; pass: string[] };

export function parseRenderArgs(args: string[]): Opts {
  const o: Opts = { id: '', width: 390, check: false, pass: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const val = () => {
      const v = args[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--check') o.check = true;
    else if (a === '--png') o.png = val();
    else if (a === '--width') o.width = Number(val());
    else if (a === '--state') o.state = val();
    else if (a === '--platform') o.platform = val();
    else if (a === '--theme') o.theme = val();
    else if (a.startsWith('--')) o.pass.push(a, ...(['--out', '--root', '--player'].includes(a) ? [val()] : []));
    else if (!o.id) o.id = a;
    else throw new Error(`unexpected ${a}`);
  }
  if (!o.id) throw new Error('render needs a screen id');
  if (!Number.isFinite(o.width) || o.width < 200) throw new Error('--width must be a number of pixels');
  return o;
}

/** States and platforms of a screen, from `designhub-native screens`. */
export function screenInfo(listing: string, id: string): { states: string[]; platforms: string[] } | undefined {
  for (const line of listing.split('\n')) {
    const m = /^(?:screen|pattern) (\S+) \[\S+\] states=(\S+) platform=(\S+)/.exec(line);
    if (m && m[1] === id) return { states: m[2]!.split(','), platforms: m[3]!.split(',') };
  }
  return undefined;
}

const WIDTHS: Record<string, number[]> = { web: [390, 1280], ios: [390], android: [412] };

function html(o: Opts, state: string, platform: string): string {
  const args = ['render', o.id, '--state', state, '--platform', platform, '--theme', o.theme ?? 'light', ...o.pass.filter((p) => p !== '--out')];
  const r = runNative(args, { capture: true });
  if (r.status !== 0) throw new Error(r.stderr.trim() || `render ${o.id} failed`);
  return r.stdout;
}

type Page = {
  setContent(html: string, o: { waitUntil: 'load' }): Promise<void>;
  screenshot(o: { path?: string; fullPage?: boolean; clip?: Backdrop['rect'] }): Promise<Buffer>;
  evaluate<T, A = undefined>(fn: (a: A) => T | Promise<T>, arg?: A): Promise<T>;
  close(): Promise<void>;
};
type Browser = { newPage(o: { viewport: { width: number; height: number }; deviceScaleFactor?: number }): Promise<Page>; close(): Promise<void> };

async function browser(): Promise<Browser> {
  try {
    // the project's own Playwright first, then any the CLI can see
    const { createRequire } = await import('node:module');
    const { join } = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    let spec = 'playwright';
    try { spec = pathToFileURL(createRequire(join(process.cwd(), 'noop.js')).resolve('playwright')).href; } catch { /* fall back to a bare import */ }
    type PW = { chromium?: { launch(): Promise<Browser> } };
    const mod = (await import(spec)) as PW & { default?: PW };
    const chromium = mod.chromium ?? mod.default?.chromium;
    if (!chromium) throw new Error('playwright has no chromium export');
    return await chromium.launch();
  } catch (e) {
    throw new Error(`render --check and --png need Playwright with Chromium: npm i -D playwright && npx playwright install chromium (${(e as Error).message.split('\n')[0]})`);
  }
}

export async function render(args: string[]): Promise<number> {
  const o = parseRenderArgs(args);
  if (!o.check && !o.png) {
    const r = runNative(['render', ...args]);
    return r.status ?? 1;
  }
  const list = runNative(['screens', ...o.pass.filter((p, i, a) => p === '--root' || a[i - 1] === '--root')], { capture: true });
  const info = screenInfo(list.stdout, o.id);
  if (!info) throw new Error(`no screen ${o.id}`);
  const b = await browser();
  let findings = 0;
  try {
    if (o.png) {
      const platform = o.platform ?? info.platforms[0] ?? 'web';
      const page = await b.newPage({ viewport: { width: o.width, height: platform === 'web' ? 900 : 844 }, deviceScaleFactor: 2 });
      await page.setContent(html(o, o.state ?? 'default', platform), { waitUntil: 'load' });
      await page.evaluate(settleAnimations);
      await page.screenshot({ path: o.png, fullPage: true });
      process.stdout.write(`${o.png}\n`);
    }
    if (o.check) {
      const states = o.state ? [o.state] : info.states;
      const platforms = o.platform ? [o.platform] : info.platforms;
      for (const platform of platforms) {
        for (const state of states) {
          const doc = html(o, state, platform);
          for (const width of WIDTHS[platform] ?? [390]) {
            const page = await b.newPage({ viewport: { width, height: 844 } });
            await page.setContent(doc, { waitUntil: 'load' });
            await page.evaluate(settleAnimations);
            const { findings: fs, backdrops } = await page.evaluate(pageChecks);
            fs.push(...(await overImagery(page, backdrops)));
            await page.close();
            for (const f of fs) process.stdout.write(`${o.id}(${state}) ${platform}@${width} ${f.rule} ${f.node || '-'} ${f.msg}\n`);
            findings += fs.length;
          }
        }
      }
      process.stdout.write(`${findings ? `${findings} findings` : 'ok'}: ${o.id}, ${states.length} states, ${platforms.join(',')}\n`);
    }
  } finally {
    await b.close();
  }
  return findings ? 1 : 0;
}

/** Contrast of text over imagery, gradients and glass, measured from the pixels behind it. */
async function overImagery(page: Page, backdrops: Backdrop[]): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const b of backdrops) {
    if (b.rect.width < 1 || b.rect.height < 1) continue;
    await page.evaluate(hideText, [b.i, true] as [number, boolean]);
    const png = await page.screenshot({ clip: b.rect, fullPage: true });
    await page.evaluate(hideText, [b.i, false] as [number, boolean]);
    const ratio = await page.evaluate(backdropContrast, [png.toString('base64'), b.fg] as [string, number[]]);
    if (ratio < b.need) out.push({ rule: 'contrast', node: b.node, msg: `${ratio.toFixed(2)}:1 over imagery, needs ${b.need}:1` });
  }
  return out;
}
