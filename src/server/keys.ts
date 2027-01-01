/**
 * The project's own keys, as Supabase gives them to its functions: projects
 * have new ones (a list, as JSON) and, for a while, the older single ones.
 */
export function projectKey(env: (name: string) => string | undefined, list: string, older: string): string {
  try {
    const keys = JSON.parse(env(list) ?? '{}') as Record<string, unknown>;
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch { /* not there, or not a list */ }
  return env(older) ?? '';
}
