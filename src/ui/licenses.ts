import midiFile from '../../node_modules/midi-file/LICENSE.md?raw';
import react from '../../node_modules/react/LICENSE?raw';
import reactDom from '../../node_modules/react-dom/LICENSE?raw';
import scheduler from '../../node_modules/scheduler/LICENSE?raw';

/** 配布するファイルに入るライブラリの著作権表示とライセンス文 */
export const LICENSES: { name: string; text: string }[] = [
  { name: 'react', text: react },
  { name: 'react-dom', text: reactDom },
  { name: 'scheduler', text: scheduler },
  { name: 'midi-file', text: midiFile },
];
