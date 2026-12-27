export function takeThreeDistinct(
  correct: string,
  pool: readonly string[],
  generatorName = 'show',
): readonly [string, string, string] {
  const out: string[] = []
  for (const item of pool) {
    if (item === correct || out.includes(item)) continue
    out.push(item)
    if (out.length === 3) break
  }
  const [d1, d2, d3] = out
  if (d1 === undefined || d2 === undefined || d3 === undefined) {
    throw new Error(`${generatorName} generator could not assemble 3 unique distractors`)
  }
  return [d1, d2, d3]
}
