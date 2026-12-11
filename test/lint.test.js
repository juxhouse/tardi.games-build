'use strict'
// Tests of the Chrome 38 linter (lint.js). Run: npm test
var test = require('node:test')
var assert = require('node:assert/strict')
var { lintOldTv, formatProblem } = require('../lint')

var found = function (code, options) { return lintOldTv(code, options).map(function (p) { return p.snippet }) }

test('finds missing APIs and CSS, naming the code', function () {
  assert.deepEqual(found('a.find(f); "x".startsWith("y"); Array.from(b); new Array(3).fill(0); fetch("/")'), ['a.find', '"x".startsWith', 'Array.from', 'new Array(3).fill', 'fetch'])
  assert.deepEqual(found('document.querySelectorAll("p").forEach(f); el.children.forEach(f)'), ['document.querySelectorAll("p").forEach', 'el.children.forEach'])
  assert.deepEqual(found('el.style.display = "grid"; el.style.gap = "1vw"; el.style.gridTemplateColumns = "1fr"'), ['"grid"', 'el.style.gap', 'el.style.gridTemplateColumns'])
  assert.equal(found('s.textContent = "p { width: min(10vw, 5vh); color: var(--c); aspect-ratio: 1; position: sticky }"').length, 4)
  assert.deepEqual(found('var fetch = 1;'), ['fetch'])
})

test('leaves alone what Chrome 38 has', function () {
  assert.deepEqual(found('// a.includes(b) in a comment\nvar xs = [1, 2]; xs.forEach(f); ctx.fill(); new Map(); Promise.resolve(); Math.trunc(1); Object.keys(o)'), [])
  assert.deepEqual(found('var o = { Proxy: 1 }; o.Proxy; "Fill the grid with the rows"'), [])
  assert.deepEqual(found('var css = "@media (min-aspect-ratio: 1/1) { a { color: red } }"'), [])
})

test('code must be ES5; import and export are allowed in modules only', function () {
  var problems = lintOldTv('var a = 1;\nconst b = () => 2')
  assert.equal(problems.length, 1)
  assert.equal(formatProblem(problems[0]), 'line 2: Cannot use "const b = () => 2" (use ES5 (var and function): The keyword \'const\' is reserved)')
  assert.deepEqual(found('import { x } from "./x.js"\nexport default function () {}\nexport var y = x.find(f)\nexport { y as z }', { module: true }), ['x.find'])
  assert.equal(lintOldTv('import x from "./x.js"\n\nx.find(f)', { module: true })[0].line, 3)
  assert.match(lintOldTv('import x from "./x.js"')[0].use, /^ES5/)
  assert.equal(lintOldTv('var a;\n  let x = 1;')[0].snippet, 'let x = 1;')
})

test('line numbers can be shifted for wrapped code, and long snippets are shortened', function () {
  assert.equal(lintOldTv('function f() {\nx.find(g)\n}', { lineOffset: 1 })[0].line, 1)
  assert.equal(found('"' + 'p { display: grid } '.repeat(10) + '"')[0].length, 60)
})
