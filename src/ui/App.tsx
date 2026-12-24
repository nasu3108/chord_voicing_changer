import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type DragEvent } from 'react';
import { Player, type Side } from '../audio/player';
import { formatChord } from '../core/chord/qualities';
import { selectedNotes } from '../core/chord/segment';
import { toOutputNotes } from '../core/convert';
import type { PlanItem } from '../core/engine';
import { MidiReadError, readMidi } from '../core/midi/read';
import { writeSong } from '../core/midi/write';
import { autoSpelling } from '../core/noteName';
import { outputTrackName } from '../core/reimport';
import { SAMPLES, sampleSong } from '../core/samples';
import { styleAt } from '../core/style/ranges';
import { ticksToSeconds } from '../core/timeline';
import type { GuitarStyle, Technique } from '../core/types';
import { outputShift } from '../core/voicing/range';
import { load, save } from '../storage/project';
import { PlanClient } from '../worker/planClient';
import { Detail } from './Detail';
import { Help } from './Help';
import { MoreSettings, SavePanel, Segmented, VoicingBar } from './Settings';
import { INITIAL, reducer, selectionSpan, sourceMatches, type State } from './state';
import { Strip } from './Strip';

const EMPTY = new Map<string, PlanItem>();

function init(): State {
  const { project, broken } = load();
  return { ...INITIAL, project, notice: broken ? '前回の作業内容が読み込めなかったので、最初から始めます。' : project ? '前回の続きを開きました。' : null };
}

export function App() {
  const [state, dispatch] = useReducer(reducer, null, init);
  const { project, selection } = state;
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [plan, setPlan] = useState<Map<string, PlanItem>>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [rangeMode, setRangeMode] = useState(false);
  const [side, setSide] = useState<Side>('guitar');
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState<'all' | 'around' | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const player = useRef<Player>(null!);
  player.current ??= new Player();
  const client = useRef<PlanClient | null>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const layout = useRef<(tick: number) => number>(() => 0);
  const clock = useRef<HTMLSpanElement>(null);

  // ---- おすすめの計算 ----
  useEffect(() => {
    client.current = new PlanClient();
    return () => { client.current?.dispose(); client.current = null; };
  }, []);
  const { segments, styleRanges, pins, voicing } = project ?? {};
  useEffect(() => {
    if (!segments || !styleRanges || !pins || !voicing) { setPlan(EMPTY); return; }
    setBusy(true);
    client.current?.request({ segments, styleRanges, pins, settings: voicing }, (items) => {
      setPlan(new Map(items.map((x) => [x.id, x])));
      setBusy(false);
    });
  }, [segments, styleRanges, pins, voicing]);

  // ---- 自動保存 ----
  useEffect(() => {
    const t = window.setTimeout(() => setSaveFailed(!save(project)), 300);
    return () => window.clearTimeout(t);
  }, [project]);

  // ---- 試聴 ----
  const guitarNotes = useMemo(() => {
    if (!project) return [];
    const shift = outputShift(project.voicing.profile);
    const list = project.segments.map((s) => plan.get(s.id)?.voicing ?? null);
    // 前に出す設定は音源のためのものなので、試聴では拍どおりに鳴らす
    return toOutputNotes(project.song, project.segments, list, project.voicing.profile, { ...project.output, lead: 0 })
      .map((n) => ({ ...n, midi: n.midi - shift }));
  }, [project, plan]);
  const sourceNotes = useMemo(() => (project ? selectedNotes(project.song, project.trackIds) : []), [project?.song, project?.trackIds]);

  const stop = useCallback(() => { player.current.stop(); setPlaying(null); }, []);
  useEffect(() => { player.current.onEnd = () => setPlaying(null); }, []);
  useEffect(() => { player.current.setSide(side); }, [side]);
  useEffect(() => () => player.current.stop(), []);

  const span = useMemo(() => {
    if (!project?.segments.length) return { from: 0, to: 0 };
    const list = project.segments;
    return {
      all: { from: list[0].start, to: list.at(-1)!.end },
      around: { from: list[Math.max(0, selection.from - 1)].start, to: list[Math.min(list.length - 1, selection.to + 1)].end },
    };
  }, [project?.segments, selection]);
  const start = (mode: 'all' | 'around', from?: number, rate = speed) => {
    if (!project || !('all' in span)) return;
    const s = span[mode]!;
    player.current.setSide(side);
    player.current.play({ song: project.song, source: sourceNotes, guitar: guitarNotes, from: from ?? s.from, to: s.to, speed: rate });
    setPlaying(mode);
  };
  // 再生中に押さえ方や速さを変えたら、同じ位置から続ける
  const live = useRef({ guitarNotes, speed });
  useEffect(() => {
    const changed = live.current.guitarNotes !== guitarNotes || live.current.speed !== speed;
    live.current = { guitarNotes, speed };
    const at = player.current.position();
    if (changed && playing && at !== null) start(playing, at);
  });
  useEffect(() => {
    if (!playing || !project) { if (playhead.current) playhead.current.hidden = true; return; }
    let raf = 0;
    const draw = () => {
      const at = player.current.position();
      const el = playhead.current;
      if (at !== null && el) {
        const x = layout.current(at);
        el.hidden = false;
        el.style.transform = `translateX(${x}px)`;
        const box = el.closest('.strip');
        if (box && (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth - 40)) box.scrollLeft = x - 40;
        const sec = Math.floor(ticksToSeconds(project.song, at) / speed);
        if (clock.current) clock.current.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [playing, project, speed]);

  const audition = (notes: number[]) => { setPlaying(null); player.current.audition(notes); };

  // ---- ファイル ----
  const open = async (file: File | undefined) => {
    if (!file) return;
    stop();
    setError(null);
    try {
      dispatch({ type: 'load', song: readMidi(await file.arrayBuffer(), file.name) });
    } catch (e) {
      setError(e instanceof MidiReadError ? `「${file.name}」を読み込めませんでした。${e.message}` : `「${file.name}」を読み込めませんでした。ファイルが壊れている可能性があります。`);
    }
  };
  const openSample = (id: string) => {
    stop();
    setError(null);
    dispatch({ type: 'load', song: sampleSong(SAMPLES.find((s) => s.id === id)!) });
  };
  const saveMidi = () => {
    if (!project) return;
    const list = project.segments.map((s) => plan.get(s.id)?.voicing ?? null);
    const notes = toOutputNotes(project.song, project.segments, list, project.voicing.profile, project.output);
    const url = URL.createObjectURL(new Blob([writeSong(project.song, notes, outputTrackName(outputShift(project.voicing.profile))) as Uint8Array<ArrayBuffer>], { type: 'audio/midi' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.song.name.replace(/[\\/:*?"<>|]/g, '_').replace(/_guitar$/, '')}_guitar.mid`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const drop = {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (e: DragEvent) => { e.preventDefault(); setDragging(false); void open(e.dataTransfer.files[0]); },
  };
  const picker = (label: string, primary = false) => (
    <label className={`file${primary ? ' primary' : ''}`}>{label}
      <input type="file" accept=".mid,.midi,audio/midi" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );
  const samples = (
    <select aria-label="サンプルの進行を開く" value="" onChange={(e) => openSample(e.target.value)}>
      <option value="" disabled>サンプルを開く…</option>
      {SAMPLES.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
    </select>
  );

  const matches = useMemo(() => (segments && styleRanges && pins && voicing ? sourceMatches({ segments, styleRanges, pins, voicing }).length : 0), [segments, styleRanges, pins, voicing]);
  const spelling = useMemo(() => (!project || project.spelling === 'auto' ? autoSpelling(project?.song.keySigs ?? [], sourceNotes) : project.spelling), [project?.spelling, project?.song, sourceNotes]);

  if (!project) {
    return (
      <main className={`app empty${dragging ? ' dragging' : ''}`} {...drop}>
        <h1>コード → ギターボイシング変換</h1>
        <p className="lead">鍵盤で打ち込んだコードの MIDI を、ギターで実際に押さえられる音の並びに直します。</p>
        {error && <p className="callout error" role="alert">{error}</p>}
        {state.notice && <p className="callout" role="status">{state.notice}</p>}
        <div className="dropzone">
          <p>MIDI ファイル(.mid)をここに落とすか、選んでください</p>
          {picker('ファイルを選ぶ', true)}
          <p className="muted small">和音を同時に鳴らした MIDI が対象です。ファイルは外部に送らず、このブラウザの中だけで処理します。</p>
        </div>
        <h2>サンプルで試す</h2>
        <ul className="samples">
          {SAMPLES.map((s) => (
            <li key={s.id}><button type="button" onClick={() => openSample(s.id)}><b>{s.title}</b><span>{s.note}</span></button></li>
          ))}
        </ul>
        <Help />
      </main>
    );
  }

  const items = project.segments.flatMap((s) => plan.get(s.id) ?? []);
  const { start: selStart, end: selEnd } = selectionSpan(project, selection);
  const inSelection = project.segments.slice(selection.from, selection.to + 1);
  const same = <T,>(f: (tick: number) => T): T | null => {
    const values = inSelection.map((s) => f(s.start));
    return values.length && values.every((v) => v === values[0]) ? values[0] : null;
  };
  const technique = same<Technique>((t) => styleAt(project.styleRanges, t)?.technique ?? 'chord');
  const guitar = same<GuitarStyle | 'song'>((t) => styleAt(project.styleRanges, t)?.guitar ?? 'song');
  const pinCount = Object.keys(project.pins).length;
  const count = selection.to - selection.from + 1;
  const bpm = 60e6 / (project.song.tempos[0]?.usPerBeat ?? 500000);

  return (
    <main className={`app${dragging ? ' dragging' : ''}`} {...drop}>
      <header className="top">
        <h1>コード → ギターボイシング変換</h1>
        <span className="song-name">{project.song.name}</span>
        <span className="top-actions">
          <button type="button" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })}>元に戻す</button>
          <button type="button" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })}>やり直す</button>
          {picker('別のファイル')}
          {samples}
          <button type="button" onClick={() => { if (window.confirm('この曲を閉じます。保存していない作業内容は消えます。よろしいですか?')) { stop(); dispatch({ type: 'close' }); } }}>閉じる</button>
        </span>
      </header>
      {error && <p className="callout error" role="alert">{error}</p>}
      {saveFailed && <p className="callout" role="alert">⚠ 作業内容をブラウザに保存できませんでした。ページを閉じると、手直しの内容は消えます。</p>}
      {state.notice && <p className="callout" role="status">{state.notice} <button type="button" className="link" onClick={() => dispatch({ type: 'notice', text: null })}>閉じる</button></p>}

      <section className="panel" aria-label="設定">
        {project.song.tracks.length > 1 && (
          <div className="tracks" role="group" aria-label="解析に使うトラック">
            <span>使うトラック</span>
            {project.song.tracks.map((t) => (
              <label key={t.id}>
                <input type="checkbox" checked={project.trackIds.includes(t.id)} onChange={(e) => dispatch({ type: 'tracks', ids: e.target.checked ? [...project.trackIds, t.id] : project.trackIds.filter((x) => x !== t.id) })} />
                {t.name}(ch {t.channel + 1}{t.isDrum ? '・ドラム' : ''}、{t.notes.length} 音)
              </label>
            ))}
          </div>
        )}
        <VoicingBar settings={project.voicing} dispatch={dispatch} />
        {(matches > 0 || pinCount > 0) && (
          <div className="pin-row small">
            {matches > 0 && <span>元の音の並びのまま押さえられるコード: {matches} 個 <button type="button" onClick={() => dispatch({ type: 'pinSource' })}>元の形のまま使う</button></span>}
            {pinCount > 0 && <span>形を固定したコード: {pinCount} 個 <button type="button" onClick={() => dispatch({ type: 'unpinAll' })}>固定をすべて外す</button></span>}
          </div>
        )}
      </section>

      {!project.segments.length ? <p className="callout">このトラックにはコードがありません。使うトラックを選び直してください。</p> : (
        <>
          <section className="panel strip-panel" aria-label="コードの一覧と試聴">
            <div className="transport">
              {playing
                ? <button type="button" className="primary" onClick={stop}>■ 止める</button>
                : <button type="button" className="primary" onClick={() => start('all')} disabled={busy}>▶ 全体を再生</button>}
              <button type="button" onClick={() => start('around')} disabled={busy}>▶ 選んだコードの前後</button>
              <Segmented<Side> label="聴く音" value={side} options={[['source', '元の MIDI'], ['guitar', '変換後']]} onChange={setSide} />
              <label className="field inline"><span>BPM</span>
                <input type="number" min={20} max={300} value={Math.round(bpm * speed)} onChange={(e) => { const v = Number(e.target.value); if (v >= 20 && v <= 300) setSpeed(v / bpm); }} />
              </label>
              <label className="field inline speed"><span>速さ {Math.round(speed * 100)}%</span>
                <input type="range" min={0.5} max={1.5} step={0.05} value={Math.min(1.5, Math.max(0.5, speed))} onChange={(e) => setSpeed(Number(e.target.value))} />
              </label>
              <span className="clock" ref={clock} aria-hidden="true">0:00</span>
            </div>
            <Strip project={project} plan={plan} selection={selection} spelling={spelling} rangeMode={rangeMode} setRangeMode={setRangeMode} playhead={playhead} layout={layout} dispatch={dispatch} />
            <p className="legend muted small">
              <span><i className="key source" />元の最高音</span><span><i className="key guitar" />ギターの最高音</span>
              <span className="legend-note">試聴の速さは、保存する MIDI には影響しません</span>
            </p>
            <div className="style-bar">
              <p className="style-target">
                <b>{count > 1 ? `${count} 個のコード(${formatChord(inSelection[0].chosen, spelling)} 〜 ${formatChord(inSelection.at(-1)!.chosen, spelling)})` : `${formatChord(inSelection[0]?.chosen ?? null, spelling)} だけ`}</b>
                <button type="button" aria-pressed={rangeMode} onClick={() => setRangeMode(!rangeMode)}>{rangeMode ? '始まりと終わりを順に押す…' : '範囲を選ぶ'}</button>
                <button type="button" onClick={() => dispatch({ type: 'select', from: 0, to: project.segments.length - 1 })}>全部選ぶ</button>
              </p>
              <Segmented<Technique> label="奏法" value={technique} options={[['chord', '通常'], ['power', 'パワーコード'], ['octave', 'オクターブ奏法']]} onChange={(t) => { if (selEnd > selStart) dispatch({ type: 'style', patch: { technique: t } }); }} />
              <Segmented<GuitarStyle | 'song'> label="この範囲の形" value={guitar} options={[['song', '曲全体と同じ'], ['electric', 'エレキ'], ['acoustic', 'アコギ']]} onChange={(g) => dispatch({ type: 'style', patch: { guitar: g === 'song' ? undefined : g } })} />
            </div>
            <p className="muted small hint">範囲は、一覧をドラッグするか、Shift を押しながらクリックしても選べます。上の帯の端をつまむと、範囲を伸び縮みできます。</p>
          </section>
          <Detail project={project} index={selection.from} plan={plan} spelling={spelling} dispatch={dispatch} audition={audition} />
          <SavePanel project={project} plan={items} dispatch={dispatch} onSave={saveMidi} busy={busy} />
        </>
      )}
      <MoreSettings project={project} dispatch={dispatch} />
      <Help />
    </main>
  );
}
