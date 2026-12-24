// Judges a pull request without checking it out, running it or trusting it. Run it from an up-to-date main, before you merge:
//   node judge.mjs 12                  pull request 12, against main as GitHub has it
//   node judge.mjs <base> <head>       two commits that are here already; the workflow does this
// It looks at what merging would make of main: only one project's folder may change, and check.mjs must find nothing wrong.
// It exits with 0 when there are no problems. That means the files are safe and well-formed. Whether the project belongs here is yours to say.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { facts } from './facts.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url)), ORIGIN = 'https://github.com/ironystock/vh-directory.git'
const JUDGES = ['judge.mjs', 'check.mjs', 'png.mjs', 'facts.mjs', 'project.schema.json']
const MOST = 256 * 1024                                                     // no file here is larger; check.mjs has the limit for each
const FILE = /^projects\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(project\.json|icon\.svg|icon\.png)$/
// Nothing from a pull request is printed as it is: a terminal and a CI log both act on some characters.
const plain = s => String(s).slice(0, 200).replace(/[^\x20-\x7e]/gu, c => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`).replaceAll('##[', '## [')

const run = (args, encoding = 'utf8') => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: HERE, encoding, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] })
const commit = name => run(['rev-parse', '--verify', '--end-of-options', `${name}^{commit}`]).trim()
const stop = why => { console.log(why); process.exit(2) }                   // it could not be judged, which is not a pass

/** Every file in projects/ of a tree: [{ mode, id, path }]. */
const files = tree => run(['ls-tree', '-r', '-z', '--full-tree', tree, '--', 'projects']).split('\0').filter(Boolean).map(l => {
  const [meta, path] = l.split('\t'), [mode, , id] = meta.split(' ')
  return { mode, id, path }
})

function judge(base, head) {
  const problems = [], say = m => problems.push(m)
  // What main would be after the merge, worked out by git without touching a file.
  const merged = spawnSync('git', ['merge-tree', '--write-tree', '--no-messages', base, head], { cwd: HERE, encoding: 'utf8' })
  if (merged.status === 1) return { problems: ['It conflicts with main. The sender has to bring it up to date.'] }
  if (merged.status) throw new Error(`git merge-tree: ${plain(merged.stderr)}`)
  const tree = merged.stdout.trim(), changes = run(['diff-tree', '-r', '-z', '--no-renames', base, tree]).split('\0').filter(Boolean), slugs = new Set()
  if (!changes.length) return { problems: ['It changes nothing.'] }
  for (let i = 0; i < changes.length; i += 2) {
    const [, mode, , , status] = changes[i].split(' '), path = changes[i + 1], own = path.match(FILE)
    if (!own) { say(`${plain(path)} is not a project's file. A pull request changes one folder in projects/ and nothing else.`); continue }
    slugs.add(own[1])
    if (status === 'D') { if (own[2] === 'project.json') say(`${plain(path)} is deleted. We take a project out ourselves.`) }
    else if (mode !== '100644') say(`${plain(path)} is ${{ 120000: 'a link', 160000: 'another repository', 100755: 'marked as a program' }[mode] ?? 'not an ordinary file'}.`)
  }
  if (slugs.size > 1) say(`It changes ${slugs.size} projects: ${[...slugs].join(', ')}. One at a time.`)
  if (problems.length) return { problems, tree }                             // only a tree with nothing odd in it is written to disk

  const root = mkdtempSync(resolve(HERE, run(['rev-parse', '--git-dir']).trim(), 'judge-'))
  try {
    for (const { id, path } of files(tree)) {
      const size = +run(['cat-file', '-s', id])
      if (!FILE.test(path)) { say(`${plain(path)} should not be on main.`); continue }
      if (size > MOST) { say(`${path} is ${size} bytes. The most is ${MOST}.`); continue }
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), run(['cat-file', 'blob', id], 'buffer'))
    }
    const checked = spawnSync(process.execPath, [join(HERE, 'check.mjs'), join(root, 'projects')], { encoding: 'utf8', timeout: 60000 })
    if (checked.status !== 0) for (const l of (checked.stdout + checked.stderr).trim().split('\n')) say(l)
  } finally { rmSync(root, { recursive: true, force: true }) }
  return { problems, tree, slug: [...slugs][0] }
}

const [a, b] = process.argv.slice(2), number = !b && /^[1-9]\d{0,6}$/.test(a ?? '') ? a : null
if (!number && !b) stop('node judge.mjs <number>, or node judge.mjs <base> <head>')
try {
  let base = a, head = b
  if (number) {
    run(['-c', 'fetch.fsckObjects=true', 'fetch', '--quiet', '--no-tags', '--no-recurse-submodules', ORIGIN, '+refs/heads/main:refs/judge/main', `+refs/pull/${number}/head:refs/judge/${number}`])
    base = 'refs/judge/main'; head = `refs/judge/${number}`
    // The judge has to be main's own, or it is the pull request's word again.
    if (spawnSync('git', ['diff', '--quiet', base, '--', ...JUDGES], { cwd: HERE }).status) stop('The checks here are not the ones on main. Switch to main and pull.')
  }
  base = commit(base); head = commit(head)
  const { problems, tree, slug } = judge(base, head)
  for (const p of problems.slice(0, 40)) console.log(p)
  if (problems.length > 40) console.log(`... and ${problems.length - 40} more`)
  if (problems.length) { console.log(`${problems.length} problem${problems.length > 1 ? 's' : ''}. Don't merge it.`); process.exit(1) }
  console.log(`projects/${slug}/ is well-formed, and nothing else changes.`)
  if (number) {
    const open = (t, p = `${t}:projects/${slug}/project.json`) => spawnSync('git', ['cat-file', '-e', p], { cwd: HERE }).status ? null : JSON.parse(run(['cat-file', 'blob', p]))
    console.log('\nTo look at:')
    for (const f of await facts({ now: open(tree), before: open(base), number })) console.log(`- ${plain(f)}`)
    console.log(`\nIf it belongs here:\n  gh pr merge ${number} --repo ironystock/vh-directory --squash --match-head-commit ${head}`)
  }
} catch (e) { stop(`It could not be judged: ${plain(e.message)}`) }
