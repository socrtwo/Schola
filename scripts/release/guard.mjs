#!/usr/bin/env node
/**
 * Refuse to damage what is already public.
 *
 *   node scripts/release/guard.mjs --tag v1.4.0 --sha <commit> [--repo owner/name]
 *
 * A published release is never replaced and a tag is never moved. The only
 * thing a release run may update is its own unpublished draft. Prints
 * `action=create-draft` or `action=update-draft` (and `release_id=` for the
 * latter) to $GITHUB_OUTPUT, or fails with the reason.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * @param {{ tag: string, sha: string, release: null | { id: number, draft: boolean, html_url?: string }, tagSha: string | null }} state
 * @returns {{ action: 'create-draft' | 'update-draft', releaseId?: number }}
 */
export function decide({ tag, sha, release, tagSha }) {
  if (release && !release.draft) {
    throw new Error(`${tag} is already published${release.html_url ? ` (${release.html_url})` : ''}. `
      + 'Published releases are never overwritten. Choose the next version number and release that instead.');
  }
  if (tagSha && sha && tagSha !== sha) {
    throw new Error(`The tag ${tag} already exists on a different commit (${tagSha.slice(0, 12)}) than the one being built (${sha.slice(0, 12)}). `
      + 'Tags are never moved. Choose the next version number, or build the commit the tag points to.');
  }
  return release ? { action: 'update-draft', releaseId: release.id } : { action: 'create-draft' };
}

/** Commit a remote tag points to (annotated tags are followed to their commit), or null. */
export function parseLsRemote(output, tag) {
  let direct = null;
  let peeled = null;
  for (const line of output.split('\n')) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (ref === `refs/tags/${tag}^{}`) peeled = sha;
    else if (ref === `refs/tags/${tag}`) direct = sha;
  }
  return peeled ?? direct;
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function findRelease(repo, tag) {
  // Drafts are not returned by the releases/tags endpoint, so list and search.
  for (let page = 1; page <= 20; page++) {
    const batch = JSON.parse(gh(['api', `repos/${repo}/releases?per_page=100&page=${page}`]));
    const hit = batch.find(r => r.tag_name === tag);
    if (hit) return { id: hit.id, draft: hit.draft, html_url: hit.html_url };
    if (batch.length < 100) break;
  }
  return null;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const tag = arg(argv, '--tag');
  const sha = arg(argv, '--sha') ?? process.env.GITHUB_SHA;
  const repo = arg(argv, '--repo') ?? process.env.GITHUB_REPOSITORY;
  if (!tag || !sha || !repo) { console.error('usage: guard.mjs --tag vX.Y.Z --sha <commit> [--repo owner/name]'); return 2; }
  const remote = execFileSync('git', ['ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`], { encoding: 'utf8' });
  const result = decide({ tag, sha, release: findRelease(repo, tag), tagSha: parseLsRemote(remote, tag) });
  const lines = [`action=${result.action}`, `release_id=${result.releaseId ?? ''}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { console.error(`::error::${err.message}`); process.exitCode = 1; }
}
