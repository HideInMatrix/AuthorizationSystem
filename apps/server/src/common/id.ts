const MAX_BIGINT_ID = (1n << 63n) - 1n

/** API identifiers are positive signed-BIGINT decimal strings, not JS numbers. */
export function parseId(value: unknown): bigint {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value)) {
    throw new RangeError('Invalid ID')
  }
  const id = BigInt(value)
  if (id.toString() !== value || id > MAX_BIGINT_ID) throw new RangeError('Invalid ID')
  return id
}

export function serializeId(id: bigint): string {
  if (typeof id !== 'bigint' || id <= 0n || id > MAX_BIGINT_ID) {
    throw new RangeError('Invalid ID')
  }
  return id.toString()
}
