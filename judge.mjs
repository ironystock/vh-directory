// Judges a pull request without checking it out, running it or trusting it. Run it from an up-to-date main, before you merge:
//   node judge.mjs 12                  pull request 12, against main as GitHub has it
//   node judge.mjs <base> <head>       two commits that are here already; the workflow does this
// It looks at what merging would make of main: only one project's folder may change, and check.mjs must find nothing wrong.
// It exits with 0 when there are no problems. That means the files are safe and well-formed. Whether the project belongs here is yours to say.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { facts, plain } from './facts.mjs'
import { through } from './gate.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url)), ORIGIN = 'https://github.com/ironystock/vh-directory.git'
const JUDGES = ['judge.mjs', 'check.mjs', 'png.mjs', 'facts.mjs', 'gate.mjs', 'project.schema.json']
const MOST = 256 * 1024                                                     // no file here is larger; check.mjs has the limit for each
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/, FILES = ['project.json', 'icon.svg', 'icon.png']
const name = p => { const s = plain(p); return s.length > 160 ? `${s.slice(0, 160)}... (cut)` : s }

let repo = HERE                                                             // where git looks: here, or in a repository made for one pull request
// Every call has an end: 30 seconds, and 16 MB of answer. Nothing missing is fetched on the side.
const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }
const spawn = (args, more) => spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: repo, encoding: 'utf8', timeout: 30000, maxBuffer: 16 << 20, env, ...more })
function git(args, more) {
  const r = spawn(args, more)
  if (r.status !== 0) throw new Error(`git ${args.find(a => /^[a-z]/.test(a) && !a.includes('='))}: ${r.error?.code ?? String(r.stderr).trim()}`)
  return r.stdout
}
const commit = c => git(['rev-parse', '--verify', '--end-of-options', `${c}^{commit}`]).trim()

/** One folder of a tree, and nothing below it: Map of name to { mode, id, key }. Going down only where something may be keeps a tree of a billion names harmless. */
const folder = tree => new Map(!tree ? [] : git(['ls-tree', '-z', tree]).split('\0').filter(Boolean).map(l => {
  const tab = l.indexOf('\t'), [mode, , id] = l.slice(0, tab).split(' ')
  return [l.slice(tab + 1), { mode, id, key: `${mode} ${id}` }]
}))
const differ = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k)?.key !== b.get(k)?.key)
const isFolder = e => e?.mode === '040000'

/** What stands in after and not in before: { slug, changed }, changed being the files of that project. Problems go to say. */
function changes(before, after, say) {
  const roots = [folder(`${before}^{tree}`), folder(`${after}^{tree}`)], [was, is] = roots.map(r => r.get('projects')), other = differ(...roots).filter(k => k !== 'projects')
  for (const k of other) say(`${name(k)} is not a project's file. A pull request changes one folder in projects/ and nothing else.`)
  if (!isFolder(was) || !isFolder(is)) return say('projects is not a folder any more.')
  const lists = [folder(was.id), folder(is.id)], slugs = differ(...lists)
  if (!slugs.length) return other.length || say('It changes nothing.')
  if (slugs.length > 1) return say(`It changes ${slugs.length} projects: ${name(slugs.slice(0, 9).join(', '))}. One at a time. If one of them is on main already, bring main into the branch.`)
  const [slug] = slugs, [old, now] = lists.map(l => l.get(slug))
  if (!SLUG.test(slug)) return say(`projects/${name(slug)} is not a name a folder can have. Use a-z, 0-9 and single hyphens between them.`)
  if (!now) return say(`projects/${slug} is deleted. We take a project out ourselves.`)
  if (!isFolder(now)) return say(`projects/${slug} is not a folder.`)
  const files = [folder(isFolder(old) ? old.id : null), folder(now.id)], changed = differ(...files)
  for (const f of changed) {
    const e = files[1].get(f), at = `projects/${slug}/${name(f)}`
    if (!FILES.includes(f)) say(`${at} is not a project's file. A folder holds project.json and an icon.`)
    else if (!e) f === 'project.json' && say(`${at} is deleted. We take a project out ourselves.`)
    else if (e.mode !== '100644') say(`${at} is ${{ 120000: 'a link', 160000: 'another repository', 100755: 'marked as a program', '040000': 'a folder' }[e.mode] ?? 'not an ordinary file'}.`)
  }
  return { slug, changed: changed.map(f => ({ file: f, what: !files[1].has(f) ? 'is gone' : files[0].has(f) ? 'changes' : 'is new' })) }
}

function judge(base, head, work) {
  const problems = [], say = m => { problems.push(m) }
  const from = spawn(['merge-base', base, head])
  if (from.status === 1) return { problems: ['It has no history in common with main.'] }
  if (from.status !== 0) throw new Error(`git merge-base: ${from.error?.code ?? from.stderr}`)
  changes(from.stdout.trim(), head, say)                                    // first what was sent, so that git merges nothing odd
  if (problems.length) return { problems }
  const merged = spawn(['merge-tree', '--write-tree', '--no-messages', base, head])
  if (merged.status === 1) return { problems: ['It conflicts with main. The sender has to bring it up to date.'] }
  if (merged.status !== 0) throw new Error(`git merge-tree: ${merged.error?.code ?? merged.stderr}`)
  const tree = merged.stdout.trim(), change = changes(base, tree, say)      // and then what main would be
  if (problems.length) return { problems }

  const all = folder(folder(`${tree}^{tree}`).get('projects').id)
  for (const [slug, e] of all) {
    if (!SLUG.test(slug) || !isFolder(e)) { say(`projects/${name(slug)} should not be on main.`); continue }
    mkdirSync(join(work, 'projects', slug), { recursive: true })
    for (const [f, { mode, id }] of folder(e.id)) {
      if (!FILES.includes(f) || mode !== '100644') { say(`projects/${slug}/${name(f)} should not be on main.`); continue }
      const size = spawn(['cat-file', '-s', id])                            // one that is too large was not even fetched
      if (size.status !== 0 || +size.stdout > MOST) { say(`projects/${slug}/${f} is too large. The most is ${MOST} bytes.`); continue }
      writeFileSync(join(work, 'projects', slug, f), git(['cat-file', 'blob', id], { encoding: 'buffer' }))
    }
  }
  if (problems.length) return { problems }
  const checked = spawnSync(process.execPath, [join(HERE, 'check.mjs'), join(work, 'projects')], { encoding: 'utf8', timeout: 60000 })
  if (checked.status !== 0) { const l = (checked.stdout + checked.stderr).trim().split('\n'); for (const m of l.length > 1 ? l.slice(0, -1) : l) say(m) }
  return { problems, tree, ...change }
}

const stop = why => { console.log(why); process.exitCode = 2 }              // it could not be judged, which is not a pass
async function main([a, b]) {
  const number = !b && /^[1-9]\d{0,6}$/.test(a ?? '') ? a : null
  if (!number && !b) return stop('node judge.mjs <number>, or node judge.mjs <base> <head>')
  const work = mkdtempSync(resolve(HERE, git(['rev-parse', '--git-dir']).trim(), 'judge-'))
  try {
    if (number) {                                                           // fetched into a repository of its own, which goes when we are done
      const mine = JUDGES.map(f => git(['hash-object', '--', f]).trim())
      repo = join(work, 'git')
      mkdirSync(repo); git(['init', '--quiet', '--bare']); git(['remote', 'add', 'origin', ORIGIN])
      await through(['-c', 'fetch.fsckObjects=true', 'fetch', '--quiet', '--no-tags', `--filter=blob:limit=${MOST + 1}`, 'origin', '+refs/heads/main:refs/heads/main', `+refs/pull/${number}/head:refs/heads/theirs`], { cwd: repo, env, host: 'github.com', most: 50 << 20, ms: 60000 })
      ;[a, b] = ['main', 'theirs']
      // The judge has to be main's own, or it is the pull request's word again.
      if (JUDGES.some((f, i) => spawn(['rev-parse', `main:${f}`]).stdout.trim() !== mine[i])) return stop('The checks here are not the ones on main. Switch to main and pull.')
    }
    const base = commit(a), head = commit(b), { problems, tree, slug, changed } = judge(base, head, work)
    if (problems.length) {
      for (const p of problems.slice(0, 40)) console.log(`- ${p}`)
      if (problems.length > 40) console.log(`- and ${problems.length - 40} more`)
      console.log(`${problems.length} problem${problems.length > 1 ? 's' : ''}. Don't merge it.`)
      return process.exitCode = 1
    }
    console.log(`projects/${slug}/ is well-formed, and nothing else changes.`)
    if (!number) return
    const open = t => { const r = spawn(['cat-file', 'blob', `${t}:projects/${slug}/project.json`]); return r.status === 0 ? JSON.parse(r.stdout) : null }
    const { says, elsewhere, unknown } = await facts({ now: open(tree), before: open(base), number, changed })
    console.log('\nTo look at:')
    for (const f of says) console.log(`- ${plain(f)}`)
    if (elsewhere) { console.log('\nIt asks to go into another branch than main. Don\'t merge it.'); return process.exitCode = 1 }
    if (unknown) return stop('\nGitHub didn\'t answer about the pull request itself. Judge it again later.')
    console.log(`\nIf it belongs here:\n  gh pr merge ${number} --repo ironystock/vh-directory --squash --match-head-commit ${head} --subject "projects/${slug} (#${number})" --body "Judged at ${head}"`)
  } catch (e) { stop(`It could not be judged: ${plain(e.message)}`) } finally {
    try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { console.log(`Left behind, and safe to delete: ${work}`) }
  }
}
await main(process.argv.slice(2))
