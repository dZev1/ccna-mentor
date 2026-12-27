// packages/shared/src/index.ts re-exports content/hash.ts, which imports node:crypto.
// Keep browser typechecking free of @types/node while satisfying that transitive type import.
declare module 'node:crypto' {
  export function createHash(algorithm: string): {
    update(data: string): { digest(encoding: string): string }
  }
}
