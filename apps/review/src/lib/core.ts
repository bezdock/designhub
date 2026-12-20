/** The DesignHub core (Rust, compiled to WebAssembly): renders, checks and diffs screens in the browser. */

type Exports = {
  memory: WebAssembly.Memory;
  dh_alloc(len: number): number;
  dh_call(ptr: number, len: number): void;
  dh_out_ptr(): number;
  dh_out_len(): number;
};

let ready: Promise<Exports> | undefined;

function load(): Promise<Exports> {
  ready ??= fetch('/designhub-core.wasm')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`designhub-core.wasm: ${r.status}`))))
    .then((b) => WebAssembly.instantiate(b, {}))
    .then((m) => m.instance.exports as unknown as Exports);
  return ready;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function core<T>(req: Record<string, unknown>): Promise<T> {
  const x = await load();
  const b = enc.encode(JSON.stringify(req));
  const p = x.dh_alloc(b.length);
  new Uint8Array(x.memory.buffer, p, b.length).set(b);
  x.dh_call(p, b.length);
  const out = JSON.parse(dec.decode(new Uint8Array(x.memory.buffer, x.dh_out_ptr(), x.dh_out_len()))) as T & { error?: string };
  if (out && typeof out === 'object' && 'error' in out && out.error) throw new Error(out.error);
  return out;
}

export type ScreenInfo = { id: string; kind: 'screen' | 'pattern'; status: string; states: string[]; platforms: string[]; variant_of?: string; title?: string; goal?: string; entry?: boolean };
export type CheckLine = { file: string; line: number; rule: string; msg: string; warn: boolean };

/** design/ files only: the core needs nothing else. */
export const designFiles = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith('design/')));
