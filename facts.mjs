// What a person should know before saying yes to a project, and later, whether it is still what it was. None of it is a verdict.
//   node facts.mjs             asks about every project on the list: has its repository gone, moved, been archived?
// It reads public addresses only, without a login, and never opens anything the project links to except its repository's API.
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const API = 'https://api.github.com/'
async function ask(path) {
  try {
    const r = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vh-directory' }, signal: AbortSignal.timeout(10000) })
    return r.ok ? await r.json() : { gone: r.status === 404, no: r.status }
  } catch (e) { return { no: e.name } }
}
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
  else if (r.license.spdx_id !== 'NOASSERTION' && !p.license.includes(r.license.spdx_id)) says.push(`It says ${p.license}, and GitHub finds ${r.license.spdx_id}.`)
  const days = Math.floor((Date.now() - Date.parse(r.pushed_at)) / 864e5)
  if (days > 180) says.push(`Nothing has been pushed to its repository for ${days} days.`)
  return { says, owner: r.owner.login, kind: r.owner.type, made: r.created_at.slice(0, 10) }
}

/** now and before: its project.json with the pull request and without it, or null. number: the pull request. */
export async function facts({ now, before, number }) {
  const [pull, repo] = await Promise.all([ask(`repos/ironystock/vh-directory/pulls/${number}`), repository(now)]), sender = pull.user?.login, says = []
  if (before) {
    const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(k => JSON.stringify(before[k]) !== JSON.stringify(now[k]))
    says.push(`It changes a project we list already: ${changed.join(', ') || 'its icon'}.`)
    if (sender && !before.maintainers.some(m => same(m, sender))) says.push(`${sender} is not one of the maintainers we have for it: ${before.maintainers.join(', ')}.`)
  } else if (!sender) says.push('GitHub didn\'t say who sent it.')
  else if (same(sender, repo.owner)) says.push(`${sender} sent it, and owns the repository.`)
  else says.push(`${sender} sent it, and ${repo.owner ? `${repo.owner} owns the repository${repo.kind === 'Organization' ? ', an organization' : ''}` : 'we don\'t know who owns the repository'}. Ask whether it is theirs.`)
  if (repo.made) says.push(`The repository is from ${repo.made}: ${now.repo}`)
  if (now.site) says.push(`It links to ${now.site}`)
  return [...says, ...repo.says]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('projects/', import.meta.url)
  let found = 0
  for (const slug of readdirSync(root)) for (const s of (await repository(JSON.parse(readFileSync(new URL(`${slug}/project.json`, root), 'utf8')))).says) { found++; console.log(`${slug}: ${s}`) }
  console.log(found ? `${found} to look at.` : 'All as we list them.')
}
