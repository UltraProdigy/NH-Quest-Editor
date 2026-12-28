// The book editing code, loaded only in edit mode (mode.ts loadBookKit).

export { bookSession } from './sessions.ts';
export { BookEditsScreen, addEditsLink, editsRow } from '../screens/bookEdits.ts';
export { TextEditor } from '../book/textEdit.ts';
export { SourceEditor } from '../guide/sourceEdit.ts';
export { guideLocate, keepMine, lexicaLocate, thaumLocate } from './drift.ts';
export { NewPageForm } from '../guide/newPageForm.ts';
