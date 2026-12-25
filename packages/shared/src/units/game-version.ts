const versionPattern =
  /^\d{1,5}(?:\.\d{1,5}){2,3}(?:\.[a-zA-Z][\w-]{0,30}|\.\d{1,5}\.PTE[\w-]{0,27})?$/i;
export function clientGameVersion(value: unknown) {
  return typeof value === 'string' && versionPattern.test(value) ? value : undefined;
}
