// Loads the Tinkers' Construct manuals (data/latest/books/tinkers/, for every version), in the shown language.

import { bookUrl } from '../gui/assets.ts';
import { bookFiles } from '../book/data.ts';
import { readShelf, type Shelf } from './model.ts';

export const fileUrl = (file: string | undefined) => (file ? bookUrl(`tinkers/${file}`) : undefined);

const files = bookFiles('tinkers', 'tinker', readShelf);
/** The shelf once it has loaded. */
export let shelf: Shelf | null = null;
export const loadShelf = (): Promise<Shelf> => files.load().then((s) => (shelf = s));
