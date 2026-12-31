const emptyCount = () => ({
  candidates: 0,
  awarded: 0,
  matches: 0,
  localCandidates: 0,
  localAwarded: 0,
});

export type AwardCount = ReturnType<typeof emptyCount>;

export function awardCounts<Id extends string>(ids: readonly Id[]) {
  return Object.fromEntries(ids.map((id) => [id, emptyCount()])) as Record<Id, AwardCount>;
}
