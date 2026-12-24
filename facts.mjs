// What a person should know before saying yes to a project, and later, whether it is still what it was. None of it is a verdict.
//   node facts.mjs             asks about every project on the list: has its repository gone, moved, been archived?
// It reads public addresses only, without a login, and never opens anything the project links to except its repository's API.
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Nothing of theirs is printed as it is: a terminal and a CI log both act on some characters.
export const plain = s => String(s).replace(/[^\x20-\x7e]/gu, c => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`).replaceAll('##[', '## [')

const API = 'https://api.github.com/'
async function ask(path) {
  try {
    const r = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vh-directory' }, signal: AbortSignal.timeout(10000) })
    return r.ok ? await r.json() : { gone: r.status === 404, no: r.status }
  } catch (e) { return { no: e.name } }
}
const bare = license => license.replace(/-(only|or-later)$/, '')          // GitHub leaves that out
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase()

/** What stands out about a project's repository, one sentence each. */
async function repository(p) {
  const path = p.repo.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/)?.[1]
  if (!path) return { says: [`Its repository is not on GitHub, so look at it yourself: ${p.repo}`] }
  const r = await ask(`repos/${path}`), says = []
  if (r.no) return { says: [r.gone ? `Its repository is not there, or not public: ${p.repo}` : `GitHub didn't say anything about its repository (${r.no}).`] }
  if (!same(r.full_name, path)) says.push(`Its repository has moved to ${r.full_name}.`)
  if (r.archived) says.push('Its repository is archived.')
  if (r.fork) says.push('Its repository is a fork.')
  if (!r.license) says.push('GitHub finds no license in its repository.')
  else if (r.license.spdx_id !== 'NOASSERTION' && !p.license.split(/[ ()]+/).some(l => bare(l) === bare(r.license.spdx_id))) says.push(`It says ${p.license}, and GitHub finds ${r.license.spdx_id}.`)
  const days = Math.floor((Date.now() - Date.parse(r.pushed_at)) / 864e5)
  if (days > 180) says.push(`Nothing has been pushed to its repository for ${days} days.`)
  return { says, owner: r.owner.login, kind: r.owner.type, made: r.created_at.slice(0, 10) }
}

/** now and before: its project.json with the pull request and without it, or null. changed: its files, { file, what }. number: the pull request. */
export async function facts({ now, before, changed, number }) {
  const [pull, repo] = await Promise.all([ask(`repos/ironystock/vh-directory/pulls/${number}`), repository(now)]), sender = pull.user?.login, says = []
  if (!sender) says.push(`GITHUB DIDN'T SAY WHO SENT IT (${pull.no}). Look on its page before you merge.`)
  if (before) {
    says.push('It changes a project we list already.')
    if (sender && !before.maintainers.some(m => same(m, sender))) says.push(`${sender} IS NOT ONE OF ITS MAINTAINERS: ${before.maintainers.join(', ')}.`)
  } else if (sender && same(sender, repo.owner)) says.push(`${sender} sent it, and owns the repository.`)
  else if (sender) says.push(`${sender} sent it, and ${repo.owner ? `${repo.owner} owns the repository${repo.kind === 'Organization' ? ', an organization' : ''}` : 'we don\'t know who owns the repository'}. Ask whether it is theirs.`)
  for (const { file, what } of changed) if (file !== 'project.json') says.push(`${file} ${what}. Look at it.`)
  // Every word that is new, and what it replaces: people read these, and paste what is in copy.
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(now)])) {
    const [a, b] = [before?.[k], now[k]].map(v => v === undefined ? null : JSON.stringify(v))
    if (a !== b && k !== '$schema') says.push(`${k}: ${before ? `${a ?? '(none)'} becomes ` : ''}${b ?? '(none)'}`)
  }
  if (repo.made) says.push(`Its repository is from ${repo.made}.`)
  return { says: [...says, ...repo.says], unknown: !sender, elsewhere: !!pull.base && pull.base.ref !== 'main' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('projects/', import.meta.url)
  let found = 0
  for (const slug of readdirSync(root)) for (const s of (await repository(JSON.parse(readFileSync(new URL(`${slug}/project.json`, root), 'utf8')))).says) { found++; console.log(`${slug}: ${s}`) }
  console.log(found ? `${found} to look at.` : 'All as we list them.')
}
