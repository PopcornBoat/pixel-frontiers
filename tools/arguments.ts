export function argumentsFor(
  input: string[],
  values: readonly string[],
  flags: readonly string[],
): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index < input.length; index++) {
    const name = input[index];
    if (result.has(name)) throw new Error(`Duplicate option ${name}`);
    if (flags.includes(name)) result.set(name, "true");
    else if (
      values.includes(name) &&
      input[index + 1] &&
      !input[index + 1].startsWith("--")
    ) {
      result.set(name, input[++index]);
    } else throw new Error(`Unknown option or missing value: ${name}`);
  }
  return result;
}

export function integer(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isInteger(parsed) ||
    parsed < min ||
    parsed > max
  ) {
    throw new Error(`Expected an integer from ${min} to ${max}, got ${value}.`);
  }
  return parsed;
}
