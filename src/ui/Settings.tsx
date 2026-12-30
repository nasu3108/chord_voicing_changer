import type { ReactNode } from 'react';
import type { OutputSettings } from '../core/convert';
import type { PlanItem } from '../core/engine';
import { isBlank, type GuitarStyle, type Preference, type VoicingSettings } from '../core/types';
import { PREFERENCES } from '../core/voicing/weights';
import type { Action, Project } from './state';

type Dispatch = (a: Action) => void;

export function Choice<T extends string | number>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, text]) => <option key={String(v)} value={String(v)}>{text}</option>)}
      </select>
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T | null; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      <span className="segmented-label">{label}</span>
      <span className="segmented-buttons">
        {options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
      </span>
    </div>
  );
}

export function VoicingBar({ settings, dispatch }: { settings: VoicingSettings; dispatch: Dispatch }) {
  return (
    <div className="bar-row">
      <Segmented<GuitarStyle> label="ギターの種類" value={settings.guitar} options={[['electric', 'エレキ'], ['acoustic', 'アコギ']]} onChange={(guitar) => dispatch({ type: 'voicing', patch: { guitar } })} />
      <Choice<Preference> label="おすすめの選び方" value={settings.preference} options={Object.entries(PREFERENCES).map(([k, p]) => [k as Preference, p.label])} onChange={(preference) => dispatch({ type: 'voicing', patch: { preference } })} />
      <Choice label="出力の高さ" value={settings.profile.octaveShift} options={[[0, 'そのまま'], [12, '1 オクターブ上げる'], [-12, '1 オクターブ下げる']]} onChange={(octaveShift) => dispatch({ type: 'profile', patch: { octaveShift } })} />
      <Choice label="低すぎる音" value={settings.profile.lowNotePolicy} options={[['keepRoot', '範囲に収まる形を選ぶ'], ['dropLow', '形を保って低音を省く']]} onChange={(lowNotePolicy) => dispatch({ type: 'profile', patch: { lowNotePolicy } })} />
    </div>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset><legend>{title}</legend><div className="fields">{children}</div></fieldset>
);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export function MoreSettings({ project, dispatch }: { project: Project; dispatch: Dispatch }) {
  const { voicing, analysis } = project;
  return (
    <details className="panel more">
      <summary>細かい設定</summary>
      <Group title="押さえ方">
        <Choice label="高い位置へ移る早さ" value={voicing.registerOffset} options={[[-5, 'なるべく低い位置で'], [-2, '少し遅め'], [0, '標準'], [2, '少し早め'], [5, '早めに高い位置へ']]} onChange={(registerOffset) => dispatch({ type: 'voicing', patch: { registerOffset } })} />
        <Choice label="同時に鳴らす音の上限" value={voicing.profile.maxNotes} options={[6, 5, 4, 3].map((n) => [n, `${n} 音`])} onChange={(maxNotes) => dispatch({ type: 'profile', patch: { maxNotes } })} />
        <Choice label="パワーコードの音" value={voicing.powerNotes} options={[[3, 'ルート + 5 度 + 上のルート'], [2, 'ルート + 5 度だけ']]} onChange={(powerNotes) => dispatch({ type: 'voicing', patch: { powerNotes } })} />
        <Choice label="オクターブ奏法で弾く音" value={voicing.octaveTarget} options={[['root', 'ルート'], ['top', '元の和音の最高音']]} onChange={(octaveTarget) => dispatch({ type: 'voicing', patch: { octaveTarget } })} />
        <Choice label="演奏範囲の下限" value={voicing.profile.low} options={range(48, 60).map((n) => [n, `${n}`])} onChange={(low) => dispatch({ type: 'profile', patch: { low } })} hint="Electric Vintage と Electric Mint は 48" />
        <Choice label="演奏範囲の上限" value={voicing.profile.high} options={range(76, 108).map((n) => [n, `${n}`])} onChange={(high) => dispatch({ type: 'profile', patch: { high } })} hint="Electric Vintage と Electric Mint は 94" />
      </Group>
      <Group title="コードの解析">
        <Choice label="同時とみなすずれ" value={analysis.onsetToleranceBeats} options={[[1 / 16, '1/16 拍まで'], [1 / 8, '1/8 拍まで(標準)'], [1 / 4, '1/4 拍まで']]} onChange={(onsetToleranceBeats) => dispatch({ type: 'analysis', patch: { onsetToleranceBeats } })} />
        <Choice label="まとめる短さ" value={analysis.minLengthBeats} options={[[1 / 4, '1/4 拍より短い区間(標準)'], [1 / 2, '半拍より短い区間'], [1, '1 拍より短い区間']]} onChange={(minLengthBeats) => dispatch({ type: 'analysis', patch: { minLengthBeats } })} />
        <Choice label="同じコードを分ける高さの差" value={analysis.registerJump} options={[[3, '3 半音'], [5, '5 半音(標準)'], [8, '8 半音'], [99, '分けない']]} onChange={(registerJump) => dispatch({ type: 'analysis', patch: { registerJump } })} />
        <Choice label="シャープとフラット" value={project.spelling} options={[['auto', '調に合わせる'], ['sharp', '# で書く'], ['flat', 'b で書く']]} onChange={(value) => dispatch({ type: 'spelling', value })} />
        <button type="button" onClick={() => { if (window.confirm('コード名や区間の手直しと、押さえ方の固定をすべて消して、解析し直します(空白とストラムは残ります)。よろしいですか?')) dispatch({ type: 'resetAnalysis' }); }}>手直しを消して解析し直す</button>
      </Group>
    </details>
  );
}

export function SavePanel({ project, plan, dispatch, onSave, busy }: {
  project: Project; plan: PlanItem[]; dispatch: Dispatch; onSave: () => void; busy: boolean;
}) {
  const o = project.output;
  const set = (patch: Partial<OutputSettings>) => dispatch({ type: 'output', patch });
  const blanks = new Set(project.segments.filter(isBlank).map((s) => s.id));
  const silent = plan.filter((p) => !p.voicing && !blanks.has(p.id)).length;
  const dropped = plan.filter((p) => p.voicing?.dropped.length).length;
  const bass = plan.filter((p) => p.voicing?.bassChanged).length;
  return (
    <section className="panel save" aria-label="保存">
      <h2>コードの MIDI を保存</h2>
      <div className="fields">
        <Choice label="次のコードとのすき間" value={o.gap} options={[[10, 'ごくわずか'], [30, '1/16 拍'], [60, '1/8 拍'], [120, '1/4 拍'], [240, '半拍'], [480, '1 拍']]} onChange={(gap) => set({ gap })} />
        <Choice label="拍より前に出す" value={o.lead} options={[[0, '出さない'], [20, '1/24 拍'], [40, '1/12 拍'], [60, '1/8 拍']]} onChange={(lead) => set({ lead })} hint="少し前に出すと、つなぎが自然になります(NI のマニュアル)" />
        <Choice label="始まりをそろえる" value={o.align} options={[[0, 'そろえない'], [1, '拍に'], [0.5, '半拍に'], [0.25, '1/4 拍に']]} onChange={(align) => set({ align })} />
        <Choice label="休み" value={o.keepRests ? 1 : 0} options={[[0, '次のコードまで伸ばす'], [1, '元のとおり残す']]} onChange={(v) => set({ keepRests: v === 1 })} />
        <Choice label="強さ" value={o.velocity} options={[['source', '元の和音の平均'], [60, '弱め(60)'], [80, 'ふつう(80)'], [100, '強め(100)']]} onChange={(velocity) => set({ velocity })} />
        <Choice label="強さの上限" value={o.velocityCap} options={[[110, '110(スライドを防ぐ)'], [127, '上限なし']]} onChange={(velocityCap) => set({ velocityCap })} />
      </div>
      <div className="save-row">
        <button type="button" className="primary" onClick={onSave} disabled={busy || plan.every((p) => !p.voicing)}>コードの .mid を保存</button>
        <div>
          <p><b>Session Guitarist 側の準備:</b> パターンのスロットの Voicing を「As played」にし、奇数番目の小節から置いてください。</p>
          {silent > 0 && <p className="warn">⚠ {silent} 個のコードは形が決まっていないので、無音になります。</p>}
          {dropped > 0 && <p className="warn">⚠ {dropped} 個のコードで、範囲外の低い音を省いています。</p>}
          {bass > 0 && <p className="warn">⚠ {bass} 個のコードで、最低音がコード名のベース音と変わります。</p>}
        </div>
      </div>
    </section>
  );
}
