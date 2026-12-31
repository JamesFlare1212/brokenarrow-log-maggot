import type { Bridge, Match } from '@ba/contracts';

export function createMatchListReader(api: Bridge) {
  const lists = new Map<string, Promise<Match[]>>();
  return (account = '', refresh = false) => {
    if (refresh) lists.clear();
    const cached = lists.get(account);
    if (cached) return cached;
    const request = api
      .invoke('matches.list', account ? { accountId: account } : {})
      .catch((error) => {
        if (lists.get(account) === request) lists.delete(account);
        throw error;
      });
    lists.set(account, request);
    return request;
  };
}
