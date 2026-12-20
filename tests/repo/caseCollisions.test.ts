import { readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { describe, expect, it } from 'vitest';

// macOS and Windows file systems ignore letter case. Two files whose names
// differ only in case, or only in extension (e.g. ImportPeople.tsx beside
// importPeople.ts), make an extensionless import resolve to the wrong file
// there, while Linux CI still passes. This guard fails on Linux instead.

const ROOT = join(__dirname, '..', '..');
const SCANNED = ['src', 'tests', 'electron', 'scripts', 'supabase', 'public'];
const SKIP = new Set(['node_modules', 'dist', 'release', '.git']);

function walk(dir: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(relative(ROOT, full));
  }
}

describe('file names', () => {
  it('no two files differ only by letter case or extension', () => {
    const files: string[] = [];
    for (const top of SCANNED) walk(join(ROOT, top), files);
    expect(files.length).toBeGreaterThan(0);

    const byKey = new Map<string, string[]>();
    for (const file of files) {
      const ext = extname(file);
      // Only module-like files are imported without an extension.
      const key = /\.(c|m)?[jt]sx?$/.test(ext) ? file.slice(0, -ext.length).toLowerCase() : file.toLowerCase();
      byKey.set(key, [...(byKey.get(key) ?? []), file]);
    }
    const clashes = [...byKey.values()].filter((group) => group.length > 1);
    expect(clashes).toEqual([]);
  });
});
