/** The same `count` items all day (Seoul) and the next ones the day after, round and round, so every item gets its turn. */
export function dailyPick<T>(items: readonly T[], count: number, now: Date): T[] {
  if (items.length <= count) return [...items]
  const day = Math.floor((now.getTime() + 9 * 3600e3) / 86400e3)
  return Array.from({ length: count }, (_, i) => items[(day * count + i) % items.length])
}
