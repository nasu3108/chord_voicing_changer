import { it } from 'vitest';
import { checkEverything } from './helpers';

it('全種類のコードを書き出して読み戻す(エレキ)', () => checkEverything('electric'), 60000);
