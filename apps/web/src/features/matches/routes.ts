export function archiveMatchFromHash(hash: string): string | null {
  const value = /^#archive\/match\/([^/]+)(?:\/timeline)?$/.exec(hash)?.[1];
  if (!value) return null;
  try {
    return decodeURIComponent(value) || null;
  } catch {
    return null;
  }
}

export function archiveMatchHash(matchId: string, timeline = false): string {
  return `#archive/match/${encodeURIComponent(matchId)}${timeline ? '/timeline' : ''}`;
}
