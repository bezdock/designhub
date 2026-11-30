// Renders the landing to HTML and writes it into dist/index.html. Runs after `vite build`.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

const dir = resolve(import.meta.dirname, '..');
const out = resolve(dir, 'dist-ssr');
await build({ root: dir, logLevel: 'warn', build: { ssr: 'src/prerender.tsx', outDir: out, emptyOutDir: true, sourcemap: false } });
const { render, renderShell, renderSignIn } = await import(resolve(out, 'prerender.js'));
const html = render();
const shell = renderShell();
const signin = renderSignIn();
rmSync(out, { recursive: true, force: true });

const file = resolve(dir, 'dist/index.html');
const page = readFileSync(file, 'utf8');
const marker = '<div id="root"></div>';
if (!page.includes(marker)) throw new Error('prerender: #root not found in dist/index.html');
// Same rule as src/lib/route.ts: other routes swap the landing markup for the app frame (or nothing, on /setup and the sign-in page, which are not the inbox) before first paint.
const guard = `<script>(function(){var q=new URLSearchParams(location.search),h=new URLSearchParams(location.hash.slice(1)),t=null;try{t=sessionStorage.getItem('dh.token')||localStorage.getItem('dh.token')}catch(e){}if(!(location.pathname==='/'&&!q.has('demo')&&!q.has('signin')&&!h.has('token')&&!h.has('auth_error')&&!t)){var r=document.getElementById('root');var si=(q.has('signin')||h.has('auth_error'))&&!t&&!h.has('token');r.innerHTML=location.pathname==='/setup'||(si&&h.has('auth_error'))?'':document.getElementById(si?'dh-signin':'dh-shell').innerHTML}})()</script>`;
// Fetch the landing's chunks in parallel with the entry instead of after it.
const manifest = JSON.parse(readFileSync(resolve(dir, 'dist/.vite/manifest.json'), 'utf8'));
const seen = new Set();
const walk = (key) => { const c = manifest[key]; if (!c || seen.has(c.file)) return; seen.add(c.file); (c.imports ?? []).forEach(walk); };
walk('src/views/Landing.tsx');
const entry = Object.values(manifest).find((c) => c.isEntry)?.file;
const preload = [...seen].filter((f) => f !== entry).map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`).join('');
rmSync(resolve(dir, 'dist/.vite'), { recursive: true, force: true });
// Inline the stylesheet: one fewer round trip before first paint (it is ~13 KB compressed).
const cssLink = /<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/.exec(page);
const styled = cssLink ? page.replace(cssLink[0], () => `<style>${readFileSync(resolve(dir, 'dist', cssLink[1]), 'utf8')}</style>`) : page;
writeFileSync(file, styled.replace('</head>', `${preload}</head>`).replace(marker, `<div id="root">${html}</div><template id="dh-shell">${shell}</template><template id="dh-signin">${signin}</template>${guard}`));
console.log(`prerendered landing: ${(html.length / 1024).toFixed(0)} KB of HTML`);
