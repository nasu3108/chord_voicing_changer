import { it } from 'vitest';
import { checkEverything } from './helpers';

it('全種類のコードを書き出して読み戻す(アコギ)', () => checkEverything('acoustic'), 60000);
