'use strict'

// The Chrome 38 linter: the single definition of what code that runs on the Shared Screen (old TVs) may use.
// Nothing is transpiled or polyfilled, so code passes only if it is ES5 and avoids what Chrome 38 lacks.
// Used by tardi-build on every Table bundle, by Studio on the code it writes, and by the publisher on released games:
//   const { lintOldTv, formatProblem } = require('@juxhouse/tardi-build/lint')
//
// After the ES5 syntax check, it is a blacklist over the parsed code: names, never types, so a game's own
// `board.find()` is rejected too, and has to be renamed. Comments are ignored. The lists are what Chrome 38 lacks;
// what it has (Promise, Map, Set, WeakMap, Symbol, Math.trunc...) is not listed.

var acorn = require('acorn')

// Methods and properties missing on any object: `x.includes(...)` fails whatever x is.
var MEMBERS = {
  includes: 'indexOf(...) !== -1', find: 'a for loop', findIndex: 'a for loop', findLast: 'a for loop',
  findLastIndex: 'a for loop', copyWithin: 'a for loop', flat: 'concat', flatMap: 'map and concat',
  at: '[index]', values: 'a for loop', startsWith: 'indexOf(...) === 0', endsWith: 'slice', repeat: 'a for loop',
  padStart: 'a for loop', padEnd: 'a for loop', trimStart: 'replace', trimEnd: 'replace', replaceAll: 'split and join',
  matchAll: 'exec in a loop', codePointAt: 'charCodeAt', allSettled: 'counting results', finally: 'then',
  closest: 'walking parentNode', append: 'appendChild', prepend: 'insertBefore', before: 'insertBefore',
  after: 'insertBefore', replaceWith: 'replaceChild', replaceChildren: 'removeChild and appendChild',
  toggleAttribute: 'setAttribute or removeAttribute', getAttributeNames: 'attributes', isConnected: 'document.body.contains',
  roundRect: 'arcTo', resetTransform: 'setTransform(1, 0, 0, 1, 0, 0)',
  // CSS properties set from JavaScript.
  gap: 'margins', rowGap: 'margins', columnGap: 'margins', aspectRatio: 'sizes computed in JavaScript',
  inset: 'top, right, bottom and left', placeItems: 'flexbox or absolute positions', placeContent: 'flexbox or absolute positions',
}
var MEMBER_PATTERNS = [[/^grid[A-Z]/, 'flexbox or absolute positions']]
// Static functions, as Global.name: `Object.entries` is missing, but arrays have their own entries().
var STATICS = {
  'Object.assign': 'copying the keys in a for-in loop', 'Object.values': 'Object.keys', 'Object.entries': 'Object.keys',
  'Object.fromEntries': 'a for loop', 'Object.hasOwn': 'Object.prototype.hasOwnProperty.call',
  'Object.getOwnPropertyDescriptors': 'Object.getOwnPropertyDescriptor', 'Array.from': 'a for loop',
  'Array.of': 'an array literal', 'String.raw': 'a plain string', 'String.fromCodePoint': 'String.fromCharCode',
  'Promise.any': 'Promise.all',
}
// Globals that do not exist.
var GLOBALS = {
  fetch: 'nothing: games have no network', Proxy: 'plain objects', Reflect: 'Object methods', URLSearchParams: 'string parsing',
  ResizeObserver: 'the resize event', IntersectionObserver: 'getBoundingClientRect', MutationObserver: 'your own state',
  requestIdleCallback: 'setTimeout', queueMicrotask: 'setTimeout', structuredClone: 'JSON.parse(JSON.stringify(...))',
  globalThis: 'window', AbortController: 'a flag', BigInt: 'Number', OffscreenCanvas: 'a canvas element',
  PointerEvent: 'touch and mouse events', SharedArrayBuffer: 'ArrayBuffer', Atomics: 'plain code', WeakRef: 'plain references',
}
// CSS inside strings: a style sheet, a cssText, or a value assigned to el.style.
var CSS = [
  [/^(inline-)?grid$|display\s*:\s*(inline-)?grid\b|\bgrid-(template|area|column|row|auto|gap)/, 'flexbox or absolute positions'],
  [/(^|[\s;{])((row|column)-)?gap\s*:/, 'margins'],
  [/\bvar\(\s*--/, 'values computed in JavaScript'],
  [/\b(min|max|clamp)\(/, 'values computed in JavaScript'],
  // The aspect-ratio property; the (min-)aspect-ratio media query is old and fine.
  [/^aspect-ratio$|(^|[\s;{])aspect-ratio\s*:/, 'sizes computed in JavaScript'],
  [/(^|[\s;{])inset\s*:/, 'top, right, bottom and left'],
  [/^sticky$|position\s*:\s*sticky/, 'position: absolute or fixed'],
  [/^contents$|display\s*:\s*contents/, 'a real container'],
  [/place-(items|content|self)/, 'flexbox or absolute positions'],
]
// NodeList.forEach is missing, while Array.forEach is fine: reject forEach on what DOM lookups return.
var NODE_LISTS = /^(querySelectorAll|getElementsByClassName|getElementsByTagName|getElementsByName|childNodes|children)$/
var MAX_SNIPPET = 60

function hasOwn(object, key) { return Object.prototype.hasOwnProperty.call(object, key) }
function nameOf(node) {
  return node && (node.type === 'Identifier' ? node.name : node.type === 'Literal' && typeof node.value === 'string' ? node.value : null)
}
function isArray(node) {
  return node.type === 'ArrayExpression' ||
    ((node.type === 'NewExpression' || node.type === 'CallExpression') && node.callee.type === 'Identifier' && node.callee.name === 'Array')
}

function walk(node, visit, parent) {
  visit(node, parent)
  for (var key in node) {
    var value = node[key]
    if (Array.isArray(value)) value.forEach(function (child) { if (child && typeof child.type === 'string') walk(child, visit, node) })
    else if (value && typeof value.type === 'string' && key !== 'loc') walk(value, visit, node)
  }
}

// One line of code, shortened: what a problem quotes.
function snippet(text) {
  var line = text.split('\n')[0].trim()
  return line.length > MAX_SNIPPET ? line.slice(0, MAX_SNIPPET - 3) + '...' : line
}

// import and export are bundler syntax, gone from the bundle: blanked out (keeping every line where it was) so a
// module's own code can be checked as ES5. `export default x` becomes `void x`, which is ES5 whatever x is.
function withoutModuleSyntax(code) {
  var program
  try { program = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) } catch (error) { return code }
  var nodes = program.body.filter(function (node) { return /^(Import|Export)/.test(node.type) }).reverse()
  nodes.forEach(function (node) {
    var keep = node.declaration && node.type !== 'ExportAllDeclaration' ? node.declaration.start : node.end
    var removed = code.slice(node.start, keep)
    var blank = removed.replace(/[^\n]/g, ' ')
    if (node.type === 'ExportDefaultDeclaration') blank = 'void' + blank.slice(4)
    code = code.slice(0, node.start) + blank + code.slice(keep)
  })
  return code
}

/**
 * What in `code` would break on Chrome 38: [{ line, column, snippet, use }], at most `max` (default 10). `snippet` is
 * the offending code; `use` says what to do instead. `module: true` allows import and export. `lineOffset` is
 * subtracted from line numbers, for code that was wrapped before it was given here.
 */
function lintOldTv(code, options) {
  options = options || {}
  var max = options.max || 10
  var lineOffset = options.lineOffset || 0
  var source = options.module ? withoutModuleSyntax(code) : code
  var program
  try {
    program = acorn.parse(source, { ecmaVersion: 5, sourceType: 'script', locations: true })
  } catch (error) {
    if (!(error instanceof SyntaxError) || !error.loc) throw error
    return [{
      line: error.loc.line - lineOffset,
      column: error.loc.column,
      // The whole line: the error's own position is often just after what is wrong (`let x`: at x).
      snippet: snippet(source.slice(source.lastIndexOf('\n', error.pos - 1) + 1, error.pos) + source.slice(error.pos)),
      use: 'ES5 (var and function): ' + error.message.replace(/ \(\d+:\d+\)$/, ''),
    }]
  }
  var problems = []
  function add(node, use) {
    if (problems.length < max) {
      problems.push({ line: node.loc.start.line - lineOffset, column: node.loc.start.column, snippet: snippet(source.slice(node.start, node.end)), use: use })
    }
  }
  walk(program, function (node, parent) {
    if (node.type === 'MemberExpression') {
      var name = node.computed ? nameOf(node.property) : node.property.name
      var owner = node.object.type === 'Identifier' ? node.object.name : null
      if (name && owner && hasOwn(STATICS, owner + '.' + name)) return add(node, STATICS[owner + '.' + name])
      if (name && hasOwn(MEMBERS, name)) return add(node, MEMBERS[name])
      var pattern = name && MEMBER_PATTERNS.filter(function (entry) { return entry[0].test(name) })[0]
      if (pattern) return add(node, pattern[1])
      // ctx.fill() is fine; only arrays lack fill().
      if (name === 'fill' && isArray(node.object)) return add(node, 'a for loop')
      if (name === 'forEach') {
        var target = node.object.type === 'CallExpression' ? node.object.callee : node.object
        var from = target.type === 'MemberExpression' ? (target.computed ? nameOf(target.property) : target.property.name) : null
        if (from && NODE_LISTS.test(from)) add(node, 'a for loop')
      }
    } else if (node.type === 'Identifier' && hasOwn(GLOBALS, node.name)) {
      var isProperty = parent && ((parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
        (parent.type === 'Property' && parent.key === node))
      if (!isProperty) add(node, GLOBALS[node.name])
    } else if (node.type === 'Literal' && typeof node.value === 'string') {
      CSS.forEach(function (entry) { if (entry[0].test(node.value)) add(node, entry[1]) })
    }
  })
  return problems
}

/** A problem as one line: `line 3: Cannot use "list.includes" (use indexOf(...) !== -1)`. */
function formatProblem(problem) {
  return 'line ' + problem.line + ': Cannot use "' + problem.snippet + '" (use ' + problem.use + ')'
}

module.exports = { lintOldTv: lintOldTv, formatProblem: formatProblem }
