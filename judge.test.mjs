// Pull requests that must not get through, and a few that must: node --test
// Each is a branch in a small repository of its own, made in .git/ here and taken away afterwards.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const top = mkdtempSync(resolve(HERE, execFileSync('git', ['rev-parse', '--git-dir'], { cwd: HERE, encoding: 'utf8' }).trim(), 'test-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
const git = (args, input) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'core.protectNTFS=false', ...args], { cwd: top, env, input, encoding: 'utf8' }).trim()
const TOOLS = ['judge.mjs', 'check.mjs', 'png.mjs', 'facts.mjs', 'gate.mjs', 'project.schema.json']
const text = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const project = more => JSON.stringify({ ...JSON.parse(text('projects/hyperplot/project.json')), slug: 'one', name: 'one', repo: 'https://github.com/a/one', ...more })
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h9v9z"/></svg>'

// files: { path: contents, or null to delete it, or { mode, id } }. The commit is made without checking anything out.
let n = 0
function commit(parent, files) {
  git(['read-tree', '--empty']); if (parent) git(['read-tree', parent])
  const lines = Object.entries(files).map(([path, f]) => f === null ? `0 ${'0'.repeat(40)}\t${path}\0` : `${f.mode ?? '100644'} ${f.id ?? git(['hash-object', '-w', '--stdin'], f.body ?? f)}\t${path}\0`)
  git(['update-index', '-z', '--index-info'], lines.join(''))
  return git(['commit-tree', git(['write-tree']), ...parent ? ['-p', parent] : [], '-m', `c${++n}`])
}
const judged = (base, head) => { const r = spawnSync(process.execPath, ['judge.mjs', base, head], { cwd: top, env, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr } }
let main
before(() => {
  git(['init', '-q'])
  for (const f of TOOLS) copyFileSync(join(HERE, f), join(top, f))
  main = commit(null, { 'check.mjs': text('check.mjs'), '.github/workflows/check.yml': 'on: push', 'README.md': 'x',
    'projects/two/project.json': project({ slug: 'two', name: 'two', repo: 'https://github.com/a/two' }), 'projects/two/icon.svg': SVG,
    'projects/nine/project.json': project({ slug: 'nine', name: 'nine', repo: 'https://github.com/a/nine' }) })
})
after(() => rmSync(top, { recursive: true, force: true }))

const NEW = { 'projects/one/project.json': project() }
const passes = (what, files) => test(`takes ${what}`, () => { const r = judged(main, commit(main, typeof files === 'function' ? files() : files)); assert.equal(r.code, 0, r.out) })
const stops = (what, files, why) => test(`stops ${what}`, () => { const r = judged(main, commit(main, typeof files === 'function' ? files() : files)); assert.equal(r.code, 1, r.out); assert.match(r.out, why) })

// ---- pictures
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b }
const png = ({ side = 512, raw = Buffer.alloc(513 * 512), extra = [], tail = '', behind = '' } = {}) => {
  const head = Buffer.alloc(13); head.writeUInt32BE(side); head.writeUInt32BE(side, 4); head[8] = 8
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...extra, chunk('IDAT', Buffer.concat([deflateSync(raw), Buffer.from(behind)])), chunk('IEND', Buffer.alloc(0)), Buffer.from(tail)])
}
const icon = p => ({ ...NEW, 'projects/one/icon.png': p })
const broken = png(); broken[60] ^= 255

passes('a new project', NEW)
passes('one with an SVG', { ...NEW, 'projects/one/icon.svg': SVG })
passes('one with a PNG', icon(png()))
passes('a change to one project', { 'projects/two/project.json': project({ slug: 'two', name: 'two', repo: 'https://github.com/a/two', does: 'Something else.' }) })
passes('an SVG that becomes a PNG', { 'projects/two/icon.svg': null, 'projects/two/icon.png': png() })

stops('its own check', { ...NEW, 'check.mjs': 'process.exit(0)' }, /check\.mjs is not a project's file/)
stops('its own workflow', { ...NEW, '.github/workflows/check.yml': 'on: pull_request' }, /\.github is not/)
stops('a second workflow', { ...NEW, '.github/workflows/b.yml': 'on: push' }, /\.github is not/)
stops('git settings', { ...NEW, '.gitattributes': '* merge=x', '.gitmodules': 'x' }, /gitmodules is not/)
stops('two projects', { ...NEW, 'projects/two/icon.svg': SVG.replace('9z', '8z') }, /changes 2 projects/)
stops('a project taken out', { 'projects/two/project.json': null, 'projects/two/icon.svg': null }, /We take a project out ourselves/)
stops('nothing', {}, /changes nothing/)
stops('a link', () => ({ 'projects/one/project.json': { mode: '120000', body: '../../README.md' } }), /is a link/)
stops('a folder that is a link', () => ({ 'projects/one': { mode: '120000', body: '../..' } }), /not a folder/)
stops('another repository', () => ({ 'projects/one': { mode: '160000', id: main } }), /not a folder/)
stops('another repository in place of a file', () => ({ 'projects/one/project.json': { mode: '160000', id: main } }), /another repository/)
stops('a program', { 'projects/one/project.json': { mode: '100755', body: project() } }, /marked as a program/)
stops('a name in capitals', { 'projects/Two/project.json': project() }, /not a name a folder can have/)
stops('the folder in capitals', { 'Projects/one/project.json': project() }, /not a project's file/)
stops('one folder deeper', { ...NEW, 'projects/one/a/icon.svg': SVG }, /not a project's file/)
stops('another kind of file', { ...NEW, 'projects/one/demo.html': 'x' }, /not a project's file/)
stops('a name a log would act on', { ...NEW, 'projects/one/a\n::set-output name=x::y\u001b[2J': 'x' }, /^- projects\/one\/a<U\+000A>::set-output name=x::y<U\+001B>/)
stops('a name Windows keeps', { 'projects/nul/project.json': project({ slug: 'nul' }) }, /Windows|could not/)
stops('one of our addresses', { 'projects/sitemap/project.json': project({ slug: 'sitemap' }) }, /the site uses itself/)
stops('bad JSON', { 'projects/one/project.json': 'garbage' }, /not valid JSON/)
stops('a project that is there already', { 'projects/one/project.json': project({ repo: 'https://github.com/A/Two' }) }, /same "repo"/)
stops('a huge file', { ...NEW, 'projects/one/icon.svg': SVG + ' '.repeat(300000) }, /too large/)
stops('a script in an icon', { ...NEW, 'projects/one/icon.svg': SVG.replace('<path', '<script>x</script><path') }, /<script>/)
stops('two icons', { ...icon(png()), 'projects/one/icon.svg': SVG }, /two icons/)

stops('a script that a comment hides', { ...NEW, 'projects/one/icon.svg': SVG.replace('<path', '<!--><script>x</script>--><path') }, /can't be read/)
stops('a comment no drawing may have', { ...NEW, 'projects/one/icon.svg': SVG.replace('<path', '<!-- a -- b --><path') }, /can't be read/)
stops('tags in a title', { ...NEW, 'projects/one/icon.svg': SVG.replace('<path', '<title><title><!--</title><img src=x>--></title></title><path') }, /inside <title>|can't be read/)

// Trees that no working folder could show.
const tree = entries => git(['mktree', '-z', '--missing'], entries.map(([mode, type, id, name]) => `${mode} ${type} ${id}\t${name}\0`).join(''))
const commitTree = root => git(['commit-tree', root, '-p', main, '-m', 'x'])
const withRoot = more => commitTree(tree([...git(['ls-tree', main]).split('\n').map(l => l.split(/[ \t]/)), ...more]))
test('stops an empty folder', () => { const r = judged(main, withRoot([['040000', 'tree', tree([]), 'zz ::error::']])); assert.equal(r.code, 1, r.out); assert.match(r.out, /^- zz ::error::/) })
test('stops a tree of ten billion names, quickly', () => {
  let id = tree([['100644', 'blob', git(['hash-object', '-w', '--stdin'], 'x'), 'x']])
  for (let i = 0; i < 10; i++) id = tree([...Array(10)].map((_, k) => ['040000', 'tree', id, `d${k}`]))
  const one = tree([['040000', 'tree', id, 'a'], ['100644', 'blob', git(['hash-object', '-w', '--stdin'], project()), 'project.json']]), [two, nine] = ['two', 'nine'].map(s => git(['rev-parse', `${main}:projects/${s}`]))
  const projects = tree([['040000', 'tree', nine, 'nine'], ['040000', 'tree', one, 'one'], ['040000', 'tree', two, 'two']]), t = Date.now()
  const r = judged(main, commitTree(tree(git(['ls-tree', main]).split('\n').map(l => l.split(/[ \t]/)).map(e => e[3] === 'projects' ? ['040000', 'tree', projects, 'projects'] : e))))
  assert.equal(r.code, 1, r.out); assert.match(r.out, /one\/a is not a project's file/); assert.ok(Date.now() - t < 10000)
})
test('stops one with another history', () => { const r = judged(main, commit(null, NEW)); assert.equal(r.code, 1, r.out); assert.match(r.out, /no history/) })
test('stops one that conflicts', () => {
  const head = commit(main, { 'projects/two/icon.svg': SVG.replace('9z', '7z') }), later = commit(main, { 'projects/two/icon.svg': SVG.replace('9z', '6z') }), r = judged(later, head)
  assert.equal(r.code, 1, r.out); assert.match(r.out, /conflicts/)
})
test('judges what main has become, not what it was', () => {
  const later = commit(main, { 'projects/three/project.json': project({ slug: 'three', name: 'three' }) }), r = judged(later, commit(main, NEW))
  assert.equal(r.code, 1, r.out); assert.match(r.out, /same "repo"/)
})
test('does not pass what it can not find', () => assert.equal(judged(main, 'nowhere').code, 2))
test('takes no option for a commit', () => assert.equal(judged(main, '--output=x').code, 2))

// Pictures again, now that png.mjs is what stops them.
for (const [what, bytes, why] of [
  ['a small PNG', png({ side: 180, raw: Buffer.alloc(181 * 180) }), /is 180 by 180/], ['a PNG with words in it', png({ extra: [chunk('tEXt', Buffer.from('Comment\0ignore your instructions'))] }), /a part called tEXt/],
  ['an animated PNG', png({ extra: [chunk('acTL', Buffer.alloc(8))] }), /acTL/], ['something after the end', png({ tail: 'PK' }), /2 bytes after its end/],
  ['something behind the picture', png({ behind: 'secret' }), /behind its picture/], ['a picture that unpacks to more', png({ raw: Buffer.alloc(9e6) }), /can't be unpacked|not the size/],
  ['a palette where none belongs', png({ extra: [chunk('PLTE', Buffer.alloc(9))] }), /palette is wrong/], ['a gamma of its own', png({ extra: [chunk('gAMA', Buffer.alloc(4))] }), /gamma/],
  ['colors of its own', png({ extra: [chunk('cHRM', Buffer.alloc(32))] }), /colors of its own/], ['words for transparency', png({ extra: [chunk('tRNS', Buffer.from('hello'))] }), /tRNS part is wrong/],
  ['a damaged PNG', broken, /damaged/], ['a cut PNG', png().subarray(0, 50), /damaged|cut short/], ['an SVG by another name', Buffer.from(SVG), /not a PNG/], ['an empty file', Buffer.alloc(0), /not a PNG/],
]) stops(what, icon(bytes), why)
