/** JSON for values that JSON does not have: bigint, Map and Set. */
type Tagged = { $: "big" | "map" | "set"; v: unknown };

function encode(value: unknown): unknown {
  if (typeof value === "bigint") return { $: "big", v: value.toString() } satisfies Tagged;
  if (value instanceof Map) return { $: "map", v: [...value].map(encode) } satisfies Tagged;
  if (value instanceof Set) return { $: "set", v: [...value].map(encode) } satisfies Tagged;
  if (Array.isArray(value)) return value.map(encode);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
  }
  return value;
}

function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value === null || typeof value !== "object") return value;
  const { $: tag, v } = value as Partial<Tagged>;
  if (tag === "big") return BigInt(v as string);
  if (tag === "map") return new Map((v as unknown[]).map(decode) as Array<[unknown, unknown]>);
  if (tag === "set") return new Set((v as unknown[]).map(decode));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

export const pack = (value: unknown): string => JSON.stringify(encode(value));

/** null when the text is not something `pack` wrote. */
export function unpack(text: string): unknown {
  try {
    return decode(JSON.parse(text));
  } catch {
    return null;
  }
}
