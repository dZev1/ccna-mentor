export class Ipv4Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

export class InvalidAddressError extends Ipv4Error {}

export class InvalidPrefixError extends Ipv4Error {
  constructor(prefix: unknown) {
    super(`invalid prefix ${String(prefix)}: expected an integer between 0 and 32`)
  }
}

export class NonContiguousMaskError extends Ipv4Error {
  constructor(kind: 'mask' | 'wildcard', value: number) {
    super(
      `${kind} ${formatDotted(value)} is not contiguous: a valid ${kind} is all 1s followed by all 0s`,
    )
  }
}

export class InvalidHostCountError extends Ipv4Error {
  constructor(hosts: number) {
    super(`invalid host count ${hosts}: expected an integer of 1 or more`)
  }
}

export class AllocationError extends Ipv4Error {}

function formatDotted(value: number): string {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join('.')
}
