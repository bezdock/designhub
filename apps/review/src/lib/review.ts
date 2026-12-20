// Turning a reviewer's queued decisions into one commit. Shared by the server (real repos) and demo mode.
import { addComment, applyChanges, applyDecision, type Changes, decisionChanges, GENERATOR_VERSION, parseDesign, type ReviewItem, resolveComment, reviewItems, validateDesign } from '@designhub/format/core';
import type { Snapshot, Target } from './source';

/**
 * approve/reject: a review item by id. comment: a new comment (id is a client key, `on` the anchor, note the text).
 * resolve: close comment `id` (c-0001). answer: pick option `note` (0-based) of open question `id` (q-002).
 * Comments and answers let teammates and agents talk about a design in the repo itself.
 */
export interface DecisionInput { id: string; action: 'approve' | 'reject' | 'comment' | 'resolve' | 'answer'; note?: string; on?: string }

/** Mark an open design/questions/<id>.md answered with option `pick`, as the agent's question file expects. */
export function answerQuestion(files: Record<string, string>, id: string, pick: number): Record<string, string> {
  if (!/^q-\d+$/.test(id)) throw new Error(`${id} is not a question id`);
  const p = `design/questions/${id}.md`;
  const src = files[p];
  if (src === undefined) throw new Error(`${id} is no longer in this branch; reload`);
  if (!/^status:[ \t]*open[ \t]*$/m.test(src)) throw new Error(`${id} is already answered`);
  const options = src.replace(/^---[\s\S]*?---\n/, '').split('\n').filter((l) => l.startsWith('- ')).length;
  if (!Number.isInteger(pick) || pick < 0 || pick >= options) throw new Error(`${id} has no option ${pick}`);
  return { ...files, [p]: src.replace(/^status:.*$/m, 'status: answered').replace(/^answer:.*$/m, `answer: ${pick}`) };
}

export interface SubmitResult {
  sha: string;
  /** set when the decisions opened a new PR (decisions on the default branch) */
  target?: Target;
  /** the approval check run's conclusion, or why there is none */
  check?: string;
}

export class ReviewError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface PreparedReview {
  changes: Changes;
  message: string;
  approved: ReviewItem[];
  rejected: ReviewItem[];
  /** design/ files after the decisions */
  files: Record<string, string>;
}

const MAX_DECISIONS = 200;

/** Validate decisions against the snapshot they were made on, apply them, and build the commit. */
export function prepareReview(head: Snapshot, decisions: DecisionInput[], login: string, date: string): PreparedReview {
  if (!Array.isArray(decisions) || !decisions.length) throw new ReviewError(400, 'no decisions to submit');
  if (decisions.length > MAX_DECISIONS) throw new ReviewError(400, `at most ${MAX_DECISIONS} decisions per review`);
  const design = parseDesign(head.files, { exists: (p) => head.paths.has(p) });
  // the outputs we would write must match what this repo's pinned CI action expects
  const gen = (design.manifestRaw as { gen?: unknown } | undefined)?.gen;
  if (gen !== GENERATOR_VERSION) {
    throw new ReviewError(409, `this repo's design/ was built by DesignHub generator ${gen === undefined ? '0' : `v${String(gen)}`}, the review app is v${GENERATOR_VERSION}. Update the plugin and check action to the current release and rebuild before reviewing`);
  }
  const items = new Map(reviewItems(design).map((i) => [i.id, i]));
  const violations = validateDesign(design, { drift: false }).filter((v) => v.severity === 'error');
  const seen = new Set<string>();
  // a screen and its variants are alternatives: approve at most one of them per review
  const picks = new Map<string, string>();
  let files = head.files;
  const approved: ReviewItem[] = [];
  const rejected: ReviewItem[] = [];
  const commented: string[] = [];
  const resolved: string[] = [];
  const answered: string[] = [];
  for (const d of decisions) {
    if (d.action === 'answer') {
      if (seen.has(d.id)) throw new ReviewError(400, `${d.id} decided twice`);
      seen.add(d.id);
      try { files = answerQuestion(files, d.id, Number(d.note)); } catch (e) { throw new ReviewError(400, (e as Error).message); }
      answered.push(d.id);
      continue;
    }
    if (d.action === 'comment' || d.action === 'resolve') {
      if (seen.has(d.id)) throw new ReviewError(400, `${d.id} decided twice`);
      seen.add(d.id);
      try {
        if (d.action === 'comment') {
          const r = addComment(files, String(d.on ?? ''), String(d.note ?? '').slice(0, 4000), login, date);
          files = r.files;
          commented.push(`${r.id} on ${String(d.on).trim()}`);
        } else {
          files = resolveComment(files, d.id, login);
          resolved.push(d.id);
        }
      } catch (e) {
        throw new ReviewError(400, (e as Error).message);
      }
      continue;
    }
    const it = items.get(d.id);
    if (!it) throw new ReviewError(409, `${d.id} is no longer in this branch; reload`);
    if (it.status !== 'in_review') throw new ReviewError(409, `${it.token ?? it.name} is ${it.status}, not in review; reload`);
    if (seen.has(d.id)) throw new ReviewError(400, `${d.id} decided twice`);
    seen.add(d.id);
    if (d.action === 'approve') {
      const bad = violations.filter((v) => v.path === it.path && (!it.token || v.msg.includes(it.token)));
      if (bad.length) throw new ReviewError(422, `${it.token ?? it.name} has ${bad.length} blocking problem${bad.length === 1 ? '' : 's'}; reject it instead`);
      if (it.kind === 'screen') {
        const base = it.variantOf ?? it.name;
        if (picks.has(base)) throw new ReviewError(400, `${picks.get(base)!} and ${it.name} are alternatives; approve one of them`);
        picks.set(base, it.name);
      }
      files = applyDecision(files, it, { action: 'approve' }, login, date);
      approved.push(it);
    } else if (d.action === 'reject') {
      const note = String(d.note ?? '').trim();
      if (!note) throw new ReviewError(400, `rejecting ${it.token ?? it.name} needs a note`);
      files = applyDecision(files, it, { action: 'reject', note: note.slice(0, 4000) }, login, date);
      rejected.push(it);
    } else throw new ReviewError(400, 'action must be approve or reject');
  }
  const changes = decisionChanges(head.files, files);
  const label = (i: ReviewItem) => `${i.kind} ${i.token ?? i.name}`;
  const counts = [approved.length ? `approve ${approved.length}` : '', rejected.length ? `reject ${rejected.length}` : '', commented.length ? `comment ${commented.length}` : '', resolved.length ? `resolve ${resolved.length}` : '', answered.length ? `answer ${answered.length}` : ''].filter(Boolean).join(', ');
  const message = [
    `design: review, ${counts}`,
    '',
    ...approved.map((i) => `Approved: ${label(i)}`),
    ...rejected.map((i) => `Rejected: ${label(i)}`),
    ...commented.map((c) => `Commented: ${c}`),
    ...resolved.map((c) => `Resolved: ${c}`),
    ...answered.map((q) => `Answered: ${q}`),
    '',
    `Reviewed in DesignHub by @${login}.`,
  ].join('\n');
  return { changes, message, approved, rejected, files: applyChanges(head.files, changes) };
}
