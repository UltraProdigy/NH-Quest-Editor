// What each book lets into its patches, checked against its edit data; nothing without it. No browser.

import type { BookEdit, EditBook } from './bookStore.ts';
import type { EditData } from './editData.ts';
import { guideExportable } from '../guide/editing.ts';
import { exportable as thaumExportable } from '../thaum/editing.ts';
import { exportable as lexicaExportable } from '../lexica/editing.ts';

export const bookExports: { [B in EditBook]: (data: EditData[B] | null, edits: BookEdit[]) => BookEdit[] } = {
  guide: guideExportable,
  thaumonomicon: thaumExportable,
  lexica: lexicaExportable,
};

export const exportsOf = <B extends EditBook>(book: B, data: EditData[B] | null, edits: BookEdit[]): BookEdit[] =>
  (bookExports[book] as (data: EditData[B] | null, edits: BookEdit[]) => BookEdit[])(data, edits);
