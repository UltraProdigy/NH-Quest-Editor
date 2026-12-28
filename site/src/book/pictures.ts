// This site's own small pictures as text: "#" is the main colour, "a" the second one. No browser.

export type Picture = readonly string[];

/** For an item the site doesn't have. */
export const UNKNOWN: Picture = ['.###.', '...#.', '..#..', '.....', '..#..'];
