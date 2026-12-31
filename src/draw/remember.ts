// Keeps the curve last drawn for each line. Working out where a hard curve goes can take a third of a second, and it
// is the same curve when only a label, another line or the dot has changed (spec 4.8).

/** Gives back what was made last time for this line, unless something it depends on has changed since. */
export function createMemory<Made>(): (line: number, dependsOn: readonly unknown[], make: () => Made) => Made {
  const made = new Map<number, { readonly key: string; readonly value: Made }>();
  return (line, dependsOn, make) => {
    const key = JSON.stringify(dependsOn);
    const last = made.get(line);
    if (last?.key === key) return last.value;
    const value = make();
    made.set(line, { key, value });
    return value;
  };
}
