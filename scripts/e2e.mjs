// 1 ファイル版を file:// で開き、読み込みから保存までを通す。先に npm run build:single が必要
// Playwright が使える環境で実行する(ない場合は npm i -D playwright)
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import midi from 'midi-file';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = resolve('test-results');
mkdirSync(out, { recursive: true });
const url = pathToFileURL(resolve('dist-single/index.html')).href;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function open(options) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('request', (r) => { if (/^https?:/.test(r.url())) problems.push(`外部への通信: ${r.url()}`); });
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  return { page, problems, context };
}
const names = (page) => page.locator('.chip-name').allTextContents();
const frets = (page) => page.locator('.chip-frets').allTextContents();
const button = (page, group, name) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const settled = (page) => page.waitForFunction(() => ![...document.querySelectorAll('.chip-frets')].some((x) => x.textContent === '―'));
function readSaved(path) {
  const data = midi.parseMidi(readFileSync(path));
  let tick = 0;
  const groups = new Map();
  for (const e of data.tracks[1]) {
    tick += e.deltaTime;
    if (e.type === 'noteOn') groups.set(tick, [...(groups.get(tick) ?? []), e.noteNumber]);
  }
  return { data, chords: [...groups.values()] };
}
async function saveFile(page, name) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'コードの .mid を保存' }).click()]);
  await d.saveAs(`${out}/${name}.mid`);
  return readSaved(`${out}/${name}.mid`);
}

async function desktop() {
  const { page, problems, context } = await open({ viewport: { width: 1280, height: 900 } });
  await page.screenshot({ path: `${out}/0-start.png` });
  // 壊れたファイル → 理由を表示
  await page.locator('input[type=file]').last().setInputFiles({ name: 'broken.mid', mimeType: 'audio/midi', buffer: Buffer.from('not midi') });
  await page.getByText('MIDI ファイル(.mid)ではないようです').waitFor();
  // 読み込み
  await page.locator('input[type=file]').last().setInputFiles('samples/rock.mid');
  await settled(page);
  assert.deepEqual(await names(page), ['E', 'G', 'A', 'C', 'D', 'Em', 'C', 'D', 'E']);
  await page.screenshot({ path: `${out}/1-loaded.png`, fullPage: true });
  const electric = await frets(page);
  await button(page, 'ギターの種類', 'アコギ').click();
  await page.waitForFunction((before) => [...document.querySelectorAll('.chip-frets')].map((x) => x.textContent).join() !== before.join(), electric);
  await button(page, 'ギターの種類', 'エレキ').click();

  // ドラッグで 2〜4 番目を選び、パワーコードにする
  const chip = (i) => page.locator(`[data-chip="${i}"]`);
  await chip(1).hover();
  await page.mouse.down();
  await chip(3).hover();
  await page.mouse.up();
  assert.equal(await page.locator('.chip.selected').count(), 3);
  await button(page, '奏法', 'パワーコード').click();
  await page.locator('.band.power').waitFor();
  await page.waitForFunction(() => [1, 2, 3].every((i) => /x$/.test(document.querySelectorAll('.chip-frets')[i].textContent)));
  // 帯の終わりを 1 つ右へドラッグ、次にキーで戻す
  const end = page.locator('.band .handle.end');
  const box = await end.boundingBox();
  const target = await chip(4).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, box.y + 5, { steps: 5 });
  await page.mouse.up();
  let saved = await (async () => { await page.waitForTimeout(200); return saveFile(page, 'power'); })();
  assert.deepEqual(saved.chords.map((c) => c.length === 3 && c[2] - c[0] === 12 && c[1] - c[0] === 7).slice(1, 5), [true, true, true, true]);
  await end.focus();
  await page.keyboard.press('ArrowLeft');
  // オクターブ奏法(Shift + クリック)
  await chip(6).click();
  await chip(7).click({ modifiers: ['Shift'] });
  await button(page, '奏法', 'オクターブ奏法').click();
  await page.locator('.band.octave').waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${out}/2-ranges.png`, fullPage: true });

  // 候補を選んで固定する
  await chip(0).click();
  const second = page.locator('.card').nth(1);
  const wanted = await second.locator('.card-frets').textContent();
  await second.locator('.card-main').click();
  await page.getByText('✓ 固定中').waitFor();
  assert.equal((await frets(page))[0], wanted);

  // コードをボタンと文字で変える、分ける、元に戻す
  await chip(5).click();
  await page.getByRole('button', { name: 'コードを変える' }).click();
  const nameIs = (text) => page.waitForFunction((t) => document.querySelectorAll('.chip-name')[5].textContent === t, text);
  await button(page, 'ルート', 'A').click();
  await nameIs('Am');
  await button(page, '6th・7th', 'm7').click();
  await nameIs('Am7');
  await page.getByLabel('ベース音').selectOption({ label: 'G(Am7/G)' });
  await nameIs('Am7/G');
  await page.getByText('元のコード: Em').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/5-chord.png`, fullPage: true });
  await page.getByLabel('コード名', { exact: true }).fill('Em9');
  await page.getByRole('button', { name: '変更' }).click();
  await nameIs('Em9');
  await page.getByText('区間を直す(').click();
  await page.getByRole('button', { name: '2 つに分ける' }).click();
  assert.equal((await names(page)).length, 10);
  await page.getByRole('button', { name: '元に戻す' }).click();
  assert.equal((await names(page)).length, 9);

  // 再生しながら切り替える
  await page.getByRole('button', { name: '▶ 全体を再生' }).click();
  await page.waitForTimeout(500);
  await button(page, '聴く音', '元の MIDI').click();
  await page.waitForTimeout(300);
  assert.ok(await page.locator('.playhead').isVisible());
  assert.ok(await page.getByRole('button', { name: '■ 止める' }).isVisible());
  const x = () => page.locator('.playhead').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).e);
  const before = await x();
  await page.waitForTimeout(300);
  assert.ok((await x()) > before);
  await page.getByRole('button', { name: '■ 止める' }).click();

  // 保存した中身
  saved = await saveFile(page, 'final');
  assert.equal(saved.chords.length, 9);
  assert.ok(saved.chords.flat().every((n) => n >= 48 && n <= 94));
  assert.deepEqual(saved.chords.slice(6, 8).map((c) => c.length), [2, 2]);
  assert.equal(saved.data.header.ticksPerBeat, 480);
  assert.equal(saved.data.tracks[0].find((e) => e.type === 'setTempo').microsecondsPerBeat, 454545);

  // 自動保存: 開き直しても続きから
  const now = [await names(page), await frets(page)];
  await page.waitForTimeout(500);
  await page.reload();
  await settled(page);
  assert.deepEqual([await names(page), await frets(page)], now);
  assert.equal(await page.locator('.band').count(), 2);
  // 保存した .mid を読み込み直すと、同じ押さえ方と奏法で開き、保存し直しても同じ音になる
  await page.locator('input[type=file]').last().setInputFiles(`${out}/final.mid`);
  await page.getByText('9 個のコードを保存したときの押さえ方のまま開きました').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.band').count(), 2);
  await page.screenshot({ path: `${out}/4-reopened.png`, fullPage: true });
  assert.deepEqual((await saveFile(page, 'again')).chords, saved.chords);
  await page.getByRole('button', { name: '固定をすべて外す' }).click();
  await page.getByRole('button', { name: '元の形のまま使う' }).waitFor();
  assert.ok(await noSideScroll(page));
  assert.deepEqual(problems, []);
  await context.close();
}

/** 作業ファイル、ストラム、空白、追加の読み込み */
async function songwork() {
  const { page, problems, context } = await open({ viewport: { width: 1280, height: 900 } });
  const chip = (i) => page.locator(`[data-chip="${i}"]`);
  const save = async (label, file) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label, exact: true }).click()]);
    await d.saveAs(`${out}/${file}`);
    return d.suggestedFilename();
  };
  await page.locator('input[type=file]').setInputFiles('samples/rock.mid');
  await settled(page);
  const plain = await saveFile(page, 'plain');

  // 選んだ範囲にストラムを付け、マスと向きを変える
  await chip(0).click();
  await chip(3).click({ modifiers: ['Shift'] });
  await page.getByLabel('新しいストラムを作る').selectOption({ label: '8 ビートから' });
  await page.locator('.band.strum').waitFor();
  const cell = (i) => page.locator(`[data-step="${i}"]`);
  await cell(1).click(); // のばす → 無音
  assert.equal(await cell(1).getAttribute('data-symbol'), '-');
  await cell(1).click();
  await cell(1).click(); // ストラム → ミュート
  assert.equal(await cell(1).getAttribute('data-symbol'), 'M');
  await page.getByLabel('1小節目 1拍目の2の向き').click();
  assert.match(await cell(1).getAttribute('aria-label'), /ミュート・アップ/);
  // なぞって伸ばす
  const [a, b] = [await cell(8).boundingBox(), await cell(11).boundingBox()];
  await page.mouse.move(a.x + 8, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 8, b.y + 20, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await Promise.all([8, 9, 10, 11].map((i) => cell(i).getAttribute('data-symbol'))), ['S', '=', '=', '=']);
  await page.screenshot({ path: `${out}/6-strum.png`, fullPage: true });
  await page.getByRole('button', { name: '▶ 選んだコードの前後で聴く' }).click();
  await page.locator('[data-playing]').waitFor();
  await page.getByRole('button', { name: '■ 止める' }).click();
  assert.match(await save('ストラムの .mid を保存', 'strum.mid'), /_strum\.mid$/);
  const strum = readSaved(`${out}/strum.mid`);
  assert.ok(strum.chords.every((c) => c.filter((n) => n >= 48).length <= 1), '弦の音が同時に鳴っている');
  assert.ok(strum.chords.flat().includes(37));
  assert.ok(strum.chords.flat().every((n) => n === 36 || n === 37 || (n >= 48 && n <= 94)));
  // いつもの MIDI は、ストラムを付けても変わらない
  assert.deepEqual((await saveFile(page, 'plain2')).chords, plain.chords);

  // 空白を入れる
  await chip(4).click();
  await page.getByText('空白の小節を入れる', { exact: true }).click();
  await page.getByLabel('空白の小節数').fill('2');
  await page.getByRole('button', { name: '前に入れる' }).click();
  await page.locator('.chip.blank').waitFor();
  assert.equal((await names(page))[4], '空白');
  await page.waitForTimeout(300);

  // 作業ファイルに保存して、閉じて、開く
  assert.match(await save('作業を保存', 'work.voicing.json'), /\.voicing\.json$/);
  const now = [await names(page), await frets(page)];
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles(`${out}/work.voicing.json`);
  await page.getByText('を開きました').waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual([await names(page), await frets(page)], now);
  assert.equal(await page.locator('.band.strum').count(), 1);

  // 空白の位置に、別の MIDI を入れる
  await chip(4).click();
  await page.locator('input[type=file]').first().setInputFiles('samples/slash.mid');
  await page.getByText('どう取り込みますか').waitFor();
  await page.screenshot({ path: `${out}/7-incoming.png`, fullPage: true });
  await page.getByRole('button', { name: /「空白」の位置に入れる/ }).click();
  await page.getByText('MIDI を取り込みました').waitFor();
  assert.equal(await page.locator('.chip.blank').count(), 0);
  assert.deepEqual((await names(page)).slice(0, 4), now[0].slice(0, 4));
  assert.ok(await page.locator('.new').count() > 0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/8-merged.png`, fullPage: true });
  assert.ok(await noSideScroll(page));
  assert.deepEqual(problems, []);
  await context.close();
}

async function phone(colorScheme) {
  const { page, problems, context } = await open({ viewport: { width: 375, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme });
  await page.getByRole('button', { name: /分数コードの進行/ }).tap();
  await settled(page);
  assert.deepEqual(await names(page), ['C', 'G/B', 'Am7', 'C/G', 'F', 'D/F#', 'Gsus4', 'G']);
  await page.getByRole('button', { name: '範囲を選ぶ' }).tap();
  await page.locator('[data-chip="0"]').tap();
  await page.locator('[data-chip="2"]').tap();
  assert.equal(await page.locator('.chip.selected').count(), 3);
  await button(page, '奏法', 'パワーコード').tap();
  await page.locator('.band.power').waitFor();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: 'コードを変える' }).tap();
  await page.getByLabel('新しいストラムを作る').selectOption({ label: '16 ビート カッティングから' });
  await page.locator('.band.strum').waitFor();
  assert.ok(await noSideScroll(page), '横にはみ出している');
  await page.screenshot({ path: `${out}/3-phone-${colorScheme}.png`, fullPage: true });
  assert.deepEqual(problems, []);
  await context.close();
}

try {
  writeFileSync(`${out}/.keep`, '');
  await Promise.all([desktop(), songwork(), phone('light'), phone('dark')]);
  console.log('e2e: すべて成功');
} finally {
  await browser.close();
}
