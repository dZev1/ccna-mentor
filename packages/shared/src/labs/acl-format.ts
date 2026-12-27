export function formatAclAddr(addr: string, wildcard: string): string {
  if (addr === '0.0.0.0' && wildcard === '255.255.255.255') return 'any'
  if (wildcard === '0.0.0.0') return `host ${addr}`
  return `${addr} ${wildcard}`
}
