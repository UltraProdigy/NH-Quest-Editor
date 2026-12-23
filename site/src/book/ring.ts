// Where the stacks around the one in the middle stand. No browser.

export const SLOT = 18;
/** The widest circle of stacks; more of them than that has room for stand in a square, which is smaller. */
const WIDEST = 72;

/** How far from the middle `n` slots stand around it without touching each other. */
export function ringOf(n: number): [number, number][] {
  for (let r = 28; r <= WIDEST; r++) {
    const at = Array.from({ length: n }, (_, i): [number, number] => {
      const turn = (i / n) * Math.PI * 2;
      return [Math.round(Math.sin(turn) * r), Math.round(-Math.cos(turn) * r)];
    });
    if (at.every(([x, y], i) => at.every(([u, v], j) => i >= j || Math.max(Math.abs(x - u), Math.abs(y - v)) > SLOT))) return at;
  }
  const side = Math.ceil(n / 4), step = SLOT + 2, half = (side * step) / 2;
  return Array.from({ length: n }, (_, i): [number, number] => {
    const at = Math.floor((i * side * 4) / n), along = (at % side) * step - half;
    return ([[along, -half], [half, along], [-along, half], [-half, -along]] as [number, number][])[Math.floor(at / side)];
  });
}
