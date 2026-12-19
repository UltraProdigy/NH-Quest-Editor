/** The generatedAt of a data file: now, or GENERATED_AT, which saved versions set so that a rebuild gives the same files. */
export function generatedAt(): string {
  const fixed = process.env.GENERATED_AT;
  return (fixed === undefined ? new Date() : new Date(fixed)).toISOString();
}
