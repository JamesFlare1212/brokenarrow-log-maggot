import type { SearchPlayer } from '@ba/contracts';
import { array, number, object, text } from '@ba/shared';

export function searchPlayers(value: unknown): SearchPlayer[] {
  return array(object(value).players)
    .map(object)
    .map((p) => ({
      id: text(p.id),
      name: text(p.name),
      level: number(p.level),
      rating: number(p.rating),
    }))
    .filter((p) => /^\d+$/.test(p.id));
}
