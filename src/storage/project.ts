import type { Project } from '../ui/state';
import { QUALITIES } from '../core/chord/qualities';

const KEY = 'chord-voicing-changer';
/** 保存する中身の形を変えたら上げる。古い版は読み込まない */
const VERSION = 1;

export function encode(project: Project): string {
  return JSON.stringify({ version: VERSION, project });
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** 保存内容が壊れていないかを確かめる。問題があれば null */
export function decode(text: string): Project | null {
  try {
    const data = JSON.parse(text);
    const p = data.project as Project;
    if (data.version !== VERSION || !(isNum(p.song.ppq) && p.song.ppq > 0)) return null;
    const ids = new Set(QUALITIES.map((q) => q.id));
    const ok = [p.song.tempos, p.song.timeSigs, p.song.keySigs, p.trackIds, p.styleRanges].every(Array.isArray)
      && p.song.tracks.every((t) => t.notes.every((n) => isNum(n.midi) && isNum(n.start) && isNum(n.end) && isNum(n.velocity)))
      && p.segments.every((s) => isNum(s.start) && s.end > s.start && Array.isArray(s.sourceNotes)
        && s.candidates.every((c) => ids.has(c.quality)) && (s.chosen === null || ids.has(s.chosen.quality)))
      && p.voicing.config.openNotes.every(isNum) && isNum(p.voicing.profile.low) && isNum(p.output.gap)
      && isNum(p.analysis.registerJump) && typeof p.pins === 'object';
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
