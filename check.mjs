// Checks every folder in projects/ and prints every problem it finds: node check.mjs
// The rules for project.json are in project.schema.json, those for icon.png in png.mjs, and the rest are here.
//
// What is in projects/ comes from strangers. This only reads it: nothing there is run, imported or
// followed, and nothing from it is printed until show() or plain() has made it safe to print.
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkPng } from './png.mjs'

const SIZES = new Map([['project.json', 8 * 1024], ['icon.svg', 16 * 1024], ['icon.png', 256 * 1024]])   // the only files a folder may hold
const TAKEN = new Set(('404 add all api assets badge code comic demo examples favicon featured fragments htmx index open partials ' +
  'repo robots sitemap styles waitlist').split(' '))   // addresses the site uses itself
const NOT_ON_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)$/                  // a folder of this name can't be checked out there
const ODD = /[^\x20-\x7e\u00a1-\u00ac\u00ae-\u017f\u2018\u2019\u201c\u201d\u2026]/u   // anything but plain Latin text

// A CI log acts on lines that start with :: and on ##[ anywhere, so neither gets there from a project.
const plain = s => String(s).replace(/[^\x20-\x7e]/gu, c => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`).replaceAll('##[', '## [')
const show = s => `"${plain(s.length > 60 ? s.slice(0, 60) + '...' : s)}"`
const oddity = c => `has ${c === '\t' ? 'a tab' : `the character ${plain(c)}`} in it. Use plain Latin letters, digits, punctuation and spaces.`

// ---- project.json

const KIND = { string: 'text in double quotes', array: 'a list in [ ]', object: 'an object in { }' }
const kindOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v

/** Holds a value against its part of the schema. It knows the keywords in KEYWORDS and no others. */
function fits(value, rule, at, say) {
  if ('const' in rule) return value === rule.const || say(`${at} must be ${show(rule.const)}.`)
  if (kindOf(value) !== rule.type) return say(`${at} must be ${KIND[rule.type]}.`)
  if (rule.type === 'object') {
    const fields = new Map(Object.entries(rule.properties))
    for (const key of rule.required) if (!Object.hasOwn(value, key)) say(`${show(key)} is missing.`)
    for (const key of Object.keys(value)) {
      if (fields.has(key)) fits(value[key], fields.get(key), show(key), say)
      else say(`${show(key)} is not a field we know. The fields are ${[...fields.keys()].join(', ')}.`)
    }
    return
  }
  if (rule.type === 'array') {
    if (value.every(v => typeof v === 'string' && !v.trim())) return say(`${at} is empty.`)
    if (value.length > rule.maxItems) return say(`${at} has ${value.length} entries. The most is ${rule.maxItems}.`)
    if (rule.uniqueItems && new Set(value).size < value.length) say(`${at} has the same entry twice.`)
    return value.forEach((v, i) => fits(v, rule.items, `${at}, entry ${i + 1},`, say))
  }
  if (value.length > rule.maxLength) return say(`${at} is ${value.length} characters long. The most is ${rule.maxLength}.`)
  const odd = value.match(ODD)
  if (odd) return say(`${at} ${oddity(odd[0])}`)
  if (rule.enum && !rule.enum.includes(value)) return say(`${at} is ${show(value)}. It can be ${rule.enum.join(' or ')}, or left out.`)
  if (rule.pattern && !new RegExp(rule.pattern, 'u').test(value)) say(`${at} is ${show(value)}. ${rule.patternErrorMessage}`)
}

const KEYWORDS = new Set(['$schema', 'title', 'description', 'type', 'additionalProperties', 'required', 'properties', 'const', 'enum',
  'maxLength', 'pattern', 'patternErrorMessage', 'items', 'minItems', 'maxItems', 'uniqueItems'])
function known(rule) {
  for (const k of Object.keys(rule)) if (!KEYWORDS.has(k)) throw new Error(`project.schema.json uses "${k}", which check.mjs doesn't know`)
  for (const r of [...Object.values(rule.properties ?? {}), ...rule.items ? [rule.items] : []]) known(r)
  return rule
}
const RULES = known(JSON.parse(readFileSync(new URL('project.schema.json', import.meta.url), 'utf8')))

function checkManifest(text, slug, say) {
  let data
  try { data = JSON.parse(text) } catch (e) { return say(`is not valid JSON: ${plain(e.message)}`) }
  fits(data, RULES, 'The file', say)
  if (kindOf(data) !== 'object') return
  // JSON keeps the last of two equal keys and hides the first. Written out again, it must be the same but for the spaces.
  const packed = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, m => m[0] === '"' ? m : '')
  if (packed !== JSON.stringify(data)) say('has a key in it twice, or an escape such as \\u0041 where the character itself would do.')
  if (typeof data.slug === 'string' && data.slug !== slug) say(`"slug" is ${show(data.slug)}, but the folder is ${show(slug)}. They must be the same.`)
  return data
}

// ---- icon.svg: an allowlist. Shapes, colors and gradients; nothing that runs, loads or links.

const ELEMENTS = new Set(('svg g path rect circle ellipse line polyline polygon defs clipPath mask ' +
  'linearGradient radialGradient stop title desc').split(' '))
const ATTRIBUTES = new Set(('xmlns viewBox width height id x y x1 y1 x2 y2 cx cy r rx ry fx fy d points transform fill fill-rule fill-opacity ' +
  'stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity color ' +
  'clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits gradientUnits gradientTransform spreadMethod offset stop-color ' +
  'stop-opacity version role aria-hidden').split(' '))
const VALUE = /^[\w\s#.,()%+-]*$/
const POINTS_INSIDE = /^url\(#[\w-]+\)$/
const XMLNS = 'http://www.w3.org/2000/svg'
const PROLOG = /^<\?xml version=(["'])1\.0\1(?: encoding=\1utf-8\1)?(?: standalone=\1(?:yes|no)\1)?\s*\?>/i
// A comment or a title with a tag in it means one thing in an SVG and another in a web page, so neither may have one.
// One comment, one tag (1 closing slash, 2 name, 3 attributes, 4 own closing slash) or one run of text (5).
const TOKEN = /<!--(?:(?!--)[^<>])*-->|<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y

function checkIcon(text, say) {
  const odd = text.replace(/\r?\n|\t/g, ' ').match(ODD)
  if (odd) return say(oddity(odd[0]))
  const open = [], end = 'Keep to shapes, colors and gradients.'
  let at = text.match(PROLOG)?.[0].length ?? 0, roots = 0
  const here = () => `line ${text.slice(0, at).split('\n').length}`
  while (at < text.length) {
    TOKEN.lastIndex = at
    const m = TOKEN.exec(text)
    if (!m) return say(`${here()} can't be read: ${show(text.slice(at, at + 40))}. No DOCTYPE, CDATA, tags in comments or processing instructions, and every tag complete.`)
    const [all, closes, name, attributes, empty, words] = m
    if (words?.trim() && !['title', 'desc'].includes(open.at(-1))) say(`${here()} has loose text: ${show(words.trim())}. Draw letters as paths.`)
    if (words?.includes(']]>')) say(`${here()} has ]]> in it. Leave that out.`)
    if (words?.includes('&')) say(`${here()} has an & in it. Write the character itself.`)
    if (closes) {
      if (attributes || empty || open.pop() !== name) return say(`${here()} closes <${plain(name)}>, which is not the tag that is open.`)
    } else if (name) {
      if (['title', 'desc'].includes(open.at(-1))) return say(`${here()} has <${plain(name)}> inside <${open.at(-1)}>. Only words go there.`)
      if (!open.length && roots++) return say(`${here()} starts a second drawing. An icon is one <svg>.`)
      if (!open.length !== (name === 'svg')) say(`${here()} has <${plain(name)}> where it can't be. An icon is one <svg> with the shapes inside it.`)
      if (!ELEMENTS.has(name)) say(`${here()} has <${plain(name)}>, which we don't take. ${end}`)
      checkAttributes(name, attributes, message => say(`${here()} ${message}`), end)
      if (!empty) open.push(name)
    }
    at += all.length
  }
  if (!roots) say('has no <svg> in it.')
  if (open.length) say(`never closes <${plain(open.at(-1))}>.`)
}

function checkAttributes(name, source, say, end) {
  const has = new Map()
  for (const [, key, quoted] of source.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
    const value = quoted.slice(1, -1), it = `${plain(key)} on <${plain(name)}>`
    if (has.has(key)) say(`has ${it} twice.`)
    has.set(key, value)
    if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') continue   // drawing programs write it, used or not
    if (!ATTRIBUTES.has(key)) say(`has ${it}, which we don't take. ${end}`)
    else if (key === 'xmlns') { if (value !== XMLNS) say(`has ${it} set to ${show(value)}. It must be ${show(XMLNS)}.`) }
    else if (!VALUE.test(value) || (/url\s*\(/i.test(value) && !POINTS_INSIDE.test(value))) say(`has ${it} set to ${show(value)}. Use numbers, colors, or url(#id) for something in the same file.`)
  }
  if (name !== 'svg') return
  if (!has.has('xmlns')) say(`needs xmlns="${XMLNS}" on <svg>.`)
  const box = (has.get('viewBox') ?? '').trim().split(/[\s,]+/)
  if (box.length !== 4 || !box.every(n => /^-?\d+(\.\d+)?$/.test(n)) || +box[2] <= 0 || +box[2] !== +box[3]) say(`needs a square viewBox on <svg>, such as "0 0 16 16".`)
}

// ---- the folders

/** The text of a file, or its bytes, or nothing if it can't be taken. It is measured before it is read, and a link is never followed. */
function read(path, most, say, text = true) {
  const file = lstatSync(path)
  if (!file.isFile()) return say(`is ${file.isSymbolicLink() ? 'a link' : 'not a file'}. It must be a file of its own.`)
  if (file.size > most) return say(`is ${file.size} bytes. The most is ${most}.`)
  const bytes = readFileSync(path)
  if (!text) return bytes
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch { say('is not UTF-8 text.') }
}

function checkFolder(root, slug, say, taken) {
  const folder = `${root}/${slug}`, stat = lstatSync(folder), rule = RULES.properties.slug
  if (!stat.isDirectory()) return say('', `is ${stat.isSymbolicLink() ? 'a link' : 'a file'}. projects/ holds one folder for each project, and nothing else.`)
  if (slug.length > rule.maxLength || !new RegExp(rule.pattern, 'u').test(slug)) say('', `is not a name a folder can have. ${rule.patternErrorMessage} The most is ${rule.maxLength} characters.`)
  if (TAKEN.has(slug) || slug.startsWith('concept-')) say('', `has a name the site uses itself. Your project would be at vibehyper.media/${slug}/, so choose another.`)
  if (NOT_ON_WINDOWS.test(slug)) say('', 'has a name that Windows keeps for itself. Choose another.')
  const files = readdirSync(folder)
  for (const f of files) if (!SIZES.has(f)) say(`/${f}`, `does not belong here. A folder holds project.json and an icon, icon.svg or icon.png.`)
  if (files.includes('icon.svg')) {
    const text = read(`${folder}/icon.svg`, SIZES.get('icon.svg'), m => say('/icon.svg', m))
    if (text !== undefined) checkIcon(text, m => say('/icon.svg', m))
  }
  if (files.includes('icon.png')) {
    const bytes = read(`${folder}/icon.png`, SIZES.get('icon.png'), m => say('/icon.png', m), false)
    if (bytes) checkPng(bytes, m => say('/icon.png', m))
  }
  if (files.includes('icon.svg') && files.includes('icon.png')) say('', 'has two icons. Keep icon.svg or icon.png.')
  if (!files.includes('project.json')) return say('', 'has no project.json.')
  const text = read(`${folder}/project.json`, SIZES.get('project.json'), m => say('/project.json', m))
  const data = text === undefined ? undefined : checkManifest(text, slug, m => say('/project.json', m))
  for (const key of ['name', 'repo']) {
    if (typeof data?.[key] !== 'string') continue
    const same = `${key} ${key === 'name' ? data.name.toLowerCase().replace(/[^a-z0-9+#]/g, '') : data.repo.toLowerCase()}`
    if (taken.has(same)) say('/project.json', `has the same "${key}" as the folder ${show(taken.get(same))}: ${show(data[key])}. A project is listed once.`)
    else taken.set(same, slug)
  }
}

const root = process.argv[2] ?? fileURLToPath(new URL('projects', import.meta.url))
const problems = [], taken = new Map()
let slugs = []
try {
  if (!lstatSync(root).isDirectory()) throw new Error('it is not a folder')
  slugs = readdirSync(root).sort()
} catch (e) { problems.push(`projects can't be read: ${plain(e.message)}`) }
for (const slug of slugs) {
  const say = (file, message) => { problems.push(`projects/${plain(slug)}${plain(file)}: ${message}`) }
  try { checkFolder(root, slug, say, taken) } catch (e) { say('', `could not be checked: ${plain(e.message)}`) }
}
for (const p of problems) console.log(p)
console.log(`${slugs.length} checked: ${problems.length ? `${problems.length} problem${problems.length > 1 ? 's' : ''}.` : 'no problems.'}`)
process.exitCode = problems.length ? 1 : 0
