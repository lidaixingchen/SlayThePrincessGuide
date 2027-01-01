export const returnRewards: readonly (readonly string[])[] = [
  ['ACH_VOID1'],
  ['ACH_VOID2'],
  ['ACH_VOID3'],
  ['ACH_VOID4'],
  ['ACH_VOID5'],
  ['ztlq_9', 'ACH_END_VOID'],
]

export function requiredReturns(id: string): number {
  return returnRewards.findIndex((rewards: readonly string[]): boolean => rewards.includes(id)) + 1
}
