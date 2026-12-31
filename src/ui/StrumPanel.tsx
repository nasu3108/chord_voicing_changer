import { useState, type RefObject } from 'react';
import {
  EMPTY_STEPS, STEPS_PER_BAR, STRUM_PRESETS, naturalDir, strumAt, type StrumOutput, type StrumPattern, type StrumStep,
} from '../core/strum';
import { Choice } from './Settings';
import type { Action, Project, State } from './state';
import { StrumGrid } from './StrumGrid';

interface Props {
  project: Project;
  selection: State['selection'];
  /** 選んでいるコードの説明 */
  target: string;
  gridRoot: RefObject<HTMLDivElement | null>;
  dispatch: (a: Action) => void;
  onPlace: (step: StrumStep) => void;
  onListen: () => void;
  onSave: () => void;
  busy: boolean;
}
const LEGEND: [string, string, string, string][] = [
  ['S', 'S', 'ストラム', '弦を鳴らす'], ['M', 'M', 'ミュート', '「チャッ」と短く鳴らす'], ['=', 'S', 'のばす', '前の音を伸ばす'], ['-', '-', '無音', '音を止める'],
];
const newId = () => `strum-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function StrumPanel({ project, selection, target, gridRoot, dispatch, onPlace, onListen, onSave, busy }: Props) {
  const { strums, strumRanges, segments, song } = project;
  const [sound, setSound] = useState(true);
  const used = segments.slice(selection.from, selection.to + 1).map((s) => strumAt(strumRanges, s.start)?.patternId ?? null);
  const mixed = used.some((x) => x !== used[0]);
  const current = mixed ? null : strums.find((x) => x.id === used[0]) ?? null;
  const freeName = () => {
    for (let i = 0; ; i++) {
      const name = `ストラム ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`;
      if (!strums.some((x) => x.name === name)) return name;
    }
  };
  const add = (steps: StrumStep[], name = freeName()) => dispatch({ type: 'addStrum', pattern: { id: newId(), name, steps } });
  const edit = (p: StrumPattern, steps: StrumStep[]) => dispatch({ type: 'editStrum', id: p.id, patch: { steps } });
  const redirect = (p: StrumPattern, f: (i: number) => 'down' | 'up') => edit(p, p.steps.map((s, i) => ({ ...s, dir: f(i) })));
  const places = current ? strumRanges.filter((r) => r.patternId === current.id).length : 0;
  const o = project.strumOutput;
  const set = (patch: Partial<StrumOutput>) => dispatch({ type: 'strumOutput', patch });
  const oddMeter = song.timeSigs.some((t) => t.numerator / t.denominator !== 1);

  return (
    <section className="panel strum" aria-label="ストラム">
      <h2>ストラム(コードの刻み方)</h2>
      <div className="strum-pick" role="group" aria-label="この範囲のストラム">
        <b>{target}</b>
        <button type="button" aria-pressed={!mixed && !current} onClick={() => dispatch({ type: 'strum', patternId: null })}>決めない</button>
        {strums.map((x) => <button type="button" key={x.id} aria-pressed={current?.id === x.id} onClick={() => dispatch({ type: 'strum', patternId: x.id })}>{x.name}</button>)}
        <select aria-label="新しいストラムを作る" value="" onChange={(e) => add(e.target.value === 'empty' ? EMPTY_STEPS() : STRUM_PRESETS[Number(e.target.value)].steps)}>
          <option value="" disabled>+ 新しく作る…</option>
          {STRUM_PRESETS.map((x, i) => <option key={x.name} value={i}>{x.name}から</option>)}
          <option value="empty">何もないところから</option>
        </select>
      </div>
      {!current ? (
        <p className="muted">{mixed ? '選んだ範囲に、違うストラムが混ざっています。1 つ選ぶと、範囲全体をそのストラムにします。' : 'コードの一覧で範囲を選び、「+ 新しく作る…」で刻み方を決めます。作ったストラムは、ほかの範囲でも使えます。'}</p>
      ) : (
        <>
          <div className="strum-head">
            <label className="field inline"><span>名前</span>
              <input key={current.id + current.name} defaultValue={current.name} maxLength={30} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== current.name) dispatch({ type: 'editStrum', id: current.id, patch: { name } }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </label>
            <button type="button" onClick={onListen} disabled={busy}>▶ 選んだコードの前後で聴く</button>
            <button type="button" onClick={() => add(current.steps)}>複製して、この範囲だけ変える</button>
            <button type="button" onClick={() => { if (places < 2 || window.confirm(`「${current.name}」は ${places} か所で使っています。すべての範囲から消えます。よろしいですか?`)) dispatch({ type: 'deleteStrum', id: current.id }); }}>このストラムを消す</button>
          </div>
          {places > 1 && <p className="small">「{current.name}」は {places} か所で使っています。ここで直すと、すべての場所が変わります。</p>}
          <p className="muted small">マスを押すたびに記号が変わります。音を伸ばすには、鳴らすマスから右へなぞります。上の「·」でアクセント、下の矢印でダウンとアップを切り替えます。2 小節の刻みを、範囲の中でくり返します。</p>
          <ul className="strum-legend small">
            {LEGEND.map(([s, tone, name, text]) => <li key={s}><span className="cell mini" data-symbol={s} data-tone={tone}>{s === 'S' || s === 'M' ? s : ''}</span><b>{name}</b><span className="muted">{text}</span></li>)}
            <li><b className="legend-accent">&gt;</b><b>アクセント</b><span className="muted">強く弾く</span></li>
            <li><b>↓ ダウン</b><span className="muted">低い弦から</span></li>
            <li><b>↑ アップ</b><span className="muted">高い弦から</span></li>
          </ul>
          <StrumGrid key={current.id} steps={current.steps} root={gridRoot} onChange={(steps) => edit(current, steps)} onPlace={(s) => { if (sound) onPlace(s); }} />
          {oddMeter && <p className="muted small">4 拍子でない小節では、小節の長さぶんのマスだけを先頭から使います(3/4 拍子なら 12 マス)。</p>}
          <div className="strum-tools">
            <button type="button" onClick={() => edit(current, [...current.steps.slice(0, STEPS_PER_BAR), ...current.steps.slice(0, STEPS_PER_BAR)])}>1 小節目を 2 小節目にコピー</button>
            <button type="button" onClick={() => redirect(current, (i) => naturalDir(i, 8))}>向きを 8 分で交互に</button>
            <button type="button" onClick={() => redirect(current, (i) => naturalDir(i, 16))}>向きを 16 分で交互に</button>
            <button type="button" onClick={() => redirect(current, () => 'down')}>すべてダウン</button>
            <button type="button" onClick={() => edit(current, EMPTY_STEPS())}>全部消す</button>
            <label><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> 置いた音をその場で鳴らす</label>
          </div>
        </>
      )}
      {strumRanges.length > 0 && (
        <fieldset>
          <legend>ストラムの MIDI の設定</legend>
          <div className="fields">
            <Choice label="弦ごとのずれ" value={o.spreadMs} options={[[5, '速い(5 ミリ秒)'], [10, 'ふつう(10 ミリ秒)'], [16, 'ゆっくり(16 ミリ秒)'], [28, 'ジャラーン(28 ミリ秒)']]} onChange={(spreadMs) => set({ spreadMs })} hint="隣の弦が鳴るまでの時間" />
            <Choice label="アップで弾く弦" value={o.upStrings} options={[[6, '全部'], [4, '高い方から 4 本'], [3, '高い方から 3 本'], [2, '高い方から 2 本']]} onChange={(upStrings) => set({ upStrings })} />
            <Choice label="強さ" value={o.velocity} options={[['source', '元の和音の平均'], [60, '弱め(60)'], [80, 'ふつう(80)'], [95, '強め(95)']]} onChange={(velocity) => set({ velocity })} />
            <Choice label="アクセントで足す強さ" value={o.accent} options={[[12, '少し(+12)'], [22, 'ふつう(+22)'], [35, '大きく(+35)']]} onChange={(accent) => set({ accent })} />
            <Choice label="ストラムを決めていないコード" value={o.unset} options={[['hold', '1 回弾いて伸ばす'], ['silent', '鳴らさない']]} onChange={(unset) => set({ unset })} />
            <Choice label="コードの変わり目の直前に弾いて伸ばす音" value={o.anticipate ? 1 : 0} options={[[1, '次のコードで弾く(食う)'], [0, '今のコードで弾いて止める']]} onChange={(v) => set({ anticipate: v === 1 })} />
            <Choice label="奏法の切り替えキー" value={o.muteKey === null ? 0 : 1} options={[[1, '出す(C1 = Open、C#1 = Muted)'], [0, '出さない']]} onChange={(v) => set(v ? { openKey: 36, muteKey: 37 } : { openKey: null, muteKey: null })} hint="Electric Vintage と Electric Mint の Melody 用の音源のキー" />
          </div>
          <div className="save-row">
            <button type="button" className="primary" onClick={onSave} disabled={busy}>ストラムの .mid を保存</button>
            <div><p><b>Session Guitarist 側の準備:</b> パターン用ではなく Melody 用の音源(Melody instrument)を開き、「Poly」にしてください。いつもの「コードの .mid」とは別のファイルになります。</p></div>
          </div>
        </fieldset>
      )}
    </section>
  );
}
