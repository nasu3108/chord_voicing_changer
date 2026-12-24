import { LICENSES } from './licenses';

export function Help() {
  return (
    <footer>
      <details className="panel">
        <summary>使い方</summary>
        <ol>
          <li>コードの MIDI を読み込みます。トラックが複数あれば、コードの入ったものを選びます。</li>
          <li>コードの一覧で、コード名を確かめます。違っていれば選んで、「コード名と区間を直す」で直します。</li>
          <li>エレキかアコギを選びます。コードごとに、ほかの押さえ方にも変えられます。</li>
          <li>パワーコードやオクターブ奏法にしたいところは、一覧で範囲を選んでから「奏法」を押します。</li>
          <li>元の MIDI と変換後を聴き比べ、.mid を保存します。</li>
          <li>Session Guitarist のトラックに置き、Voicing を「As played」にして鳴らします。</li>
        </ol>
        <h3>言葉の説明</h3>
        <dl>
          <dt>押さえ方の数字(x32010 など)</dt><dd>6 弦(低い弦)から 1 弦の順のフレット番号です。x は鳴らさない弦、0 は開放弦です。</dd>
          <dt>音名(C3 など)</dt><dd>Kontakt と同じ書き方で、中央のドが C3(MIDI ノート 60)です。</dd>
          <dt>セーハ</dt><dd>1 本の指で複数の弦を同時に押さえることです。図では太い線で示します。</dd>
          <dt>パワーコード</dt><dd>ルートと 5 度だけの、明るさや暗さのない和音です。</dd>
          <dt>オクターブ奏法</dt><dd>同じ音を 1 オクターブ離して 2 つ鳴らす弾き方です。</dd>
        </dl>
        <h3>低い音が出ないとき</h3>
        <p>Session Guitarist の低い鍵盤(36〜47)は、パターンの切り替えに使われます。そのため、この高さの音は出力しません。音源で鳴る音が送った高さより 1 オクターブ低い場合は、「出力の高さ」を「1 オクターブ上げる」にすると、低い弦を使う形もすべて使えます。</p>
        <p className="muted small">試聴の音は、このページの中で合成した仮の音です。Session Guitarist の音とは違います。作業内容は、このブラウザの中に自動で保存されます。</p>
      </details>
      <details className="panel">
        <summary>使っているライブラリとライセンス</summary>
        {LICENSES.map((l) => <section key={l.name}><h3>{l.name}</h3><pre>{l.text}</pre></section>)}
      </details>
    </footer>
  );
}
