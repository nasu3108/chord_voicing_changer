import { DEFAULT_STRUM_OUTPUT, PATTERN_STEPS, STRUM_SYMBOLS } from '../core/strum';
import type { Project } from '../ui/state';
import type { Pin, PlanItem } from '../core/engine';
import { QUALITIES } from '../core/chord/qualities';
import { formatFrets } from '../core/voicing/basicShapes';

const KEY = 'chord-voicing-changer';
/** 保存する中身の形を変えたら上げ、upgrade で古い版を今の形に直す。作業ファイルとして長く残るので、古い版も必ず読めるようにする */
const VERSION = 2;
const APP = 'chord-voicing-changer';

export function encode(project: Project): string {
  return JSON.stringify({ app: APP, version: VERSION, project });
}

/** 版 1(ストラムがなかったころ)からの移行 */
function upgrade(version: number, p: Project): Project {
  return version < 2 ? { ...p, strums: [], strumRanges: [], strumOutput: DEFAULT_STRUM_OUTPUT } : { ...p, strumOutput: { ...DEFAULT_STRUM_OUTPUT, ...p.strumOutput } };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** 保存内容が壊れていないかを確かめる。問題があれば null */
export function decode(text: string): Project | null {
  try {
    const data = JSON.parse(text);
    if (!(data.version >= 1 && data.version <= VERSION)) return null;
    const p = upgrade(data.version, data.project as Project);
    if (!(isNum(p.song.ppq) && p.song.ppq > 0)) return null;
    const ids = new Set(QUALITIES.map((q) => q.id));
    const ok = [p.song.tempos, p.song.timeSigs, p.song.keySigs, p.trackIds, p.styleRanges, p.strums, p.strumRanges].every(Array.isArray)
      && typeof p.song.name === 'string'
      && p.song.tracks.every((t) => t.notes.every((n) => isNum(n.midi) && isNum(n.start) && isNum(n.end) && isNum(n.velocity)))
      && p.segments.every((s) => isNum(s.start) && s.end > s.start && Array.isArray(s.sourceNotes)
        && s.candidates.every((c) => ids.has(c.quality)) && (s.chosen === null || ids.has(s.chosen.quality)))
      && p.voicing.config.openNotes.every(isNum) && isNum(p.voicing.profile.low) && isNum(p.output.gap)
      && isNum(p.analysis.registerJump) && !!p.pins && typeof p.pins === 'object'
      && Object.values(p.pins).every((x) => typeof x.frets === 'string')
      && [...p.styleRanges, ...p.strumRanges].every((r) => isNum(r.start) && isNum(r.end))
      && p.strums.every((x) => typeof x.id === 'string' && typeof x.name === 'string' && x.steps.length === PATTERN_STEPS && x.steps.every((t) => STRUM_SYMBOLS.includes(t.symbol)))
      && p.strumRanges.every((x) => isNum(x.anchor) && p.strums.some((y) => y.id === x.patternId));
    return ok ? p : null;
  } catch {
    return null;
  }
}

export function save(project: Project | null): boolean {
  try {
    if (project) localStorage.setItem(KEY, encode(project));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function load(): { project: Project | null; broken: boolean } {
  let text: string | null = null;
  try { text = localStorage.getItem(KEY); } catch { return { project: null, broken: false }; }
  if (!text) return { project: null, broken: false };
  const project = decode(text);
  if (!project) save(null);
  return { project, broken: !project };
}

// ---- 作業ファイル ----

export const WORK_EXTENSION = '.voicing.json';

/** 今使っている押さえ方も一緒に書く。あとでおすすめの選び方が変わっても、当時の形で開けるようにするため */
export function encodeWork(project: Project, items: PlanItem[]): string {
  const used = Object.fromEntries(items.flatMap((x) => (x.voicing ? [[x.id, { frets: formatFrets(x.voicing.frets), technique: x.technique }]] : [])));
  return JSON.stringify({ app: APP, version: VERSION, savedAt: new Date().toISOString(), used, project });
}

export class WorkFileError extends Error {}

/** 作業ファイルを開く。plan には、おすすめを計算する関数を渡す */
export function openWork(text: string, plan: (p: Project) => PlanItem[]): { project: Project; repinned: number } {
  let data: { app?: unknown; version?: unknown; used?: Record<string, Pin> } | null = null;
  try { data = JSON.parse(text); } catch { /* 下でまとめて知らせる */ }
  if (!data || data.app !== APP) throw new WorkFileError('このツールの作業ファイルではないようです。');
  if (typeof data.version === 'number' && data.version > VERSION) throw new WorkFileError('新しい版のツールで保存した作業ファイルです。ツールを新しいものにしてから開いてください。');
  const project = decode(text);
  if (!project) throw new WorkFileError('作業ファイルの中身が壊れています。');
  const pins = { ...project.pins };
  let repinned = 0;
  for (const x of plan(project)) {
    const used = data.used?.[x.id];
    if (!used || typeof used.frets !== 'string' || used.technique !== x.technique || (x.voicing && formatFrets(x.voicing.frets) === used.frets)) continue;
    pins[x.id] = { frets: used.frets, technique: used.technique, fromSource: true };
    repinned++;
  }
  return { project: { ...project, pins }, repinned };
}
