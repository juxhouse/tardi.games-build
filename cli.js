#!/usr/bin/env node
'use strict'

// tardi-build: the single, central definition of how a Tardi game is built.
//
//   tardi-build        build src/hand.js + src/table.js -> dist/, plus a copy
//                      of assets/ and game.json: dist/ is the whole publishable game,
//                      and the only place the build ever writes
//   tardi-build dev    same build in watch mode, served with the dev harness
//
// A game repo lists @juxhouse/tardi-build as a devDependency and runs it via an npm
// script ("build": "tardi-build"); the dev never configures a bundler. Output
// is two self-contained IIFE bundles. Nothing is transpiled or polyfilled: the
// Table, and the shared code it imports, run on old TVs (Chrome 38), so the build
// fails unless they pass the Chrome 38 linter (lint.js). Hand code runs on phones
// and may use any JavaScript.

var fs = require('fs')
var path = require('path')
var webpack = require('webpack')
var lint = require('./lint')

var cwd = process.cwd()
var dist = path.join(cwd, 'dist')
var command = process.argv[2] || 'build'

// target es5 keeps webpack's own runtime code ES5; the game's code is not changed.
function makeConfig(isDev) {
  return {
    mode: isDev ? 'development' : 'production',
    target: ['web', 'es5'],
    context: cwd,
    entry: {
      hand: './src/hand.js',
      table: './src/table.js',
    },
    output: {
      path: dist,
      filename: '[name].js',
      publicPath: '/dist/',
      iife: true,
      clean: !isDev,
    },
    optimization: {
      // Readable output and one self-contained file per entry: no minify, no
      // shared runtime or vendor chunk to load separately.
      minimize: false,
      runtimeChunk: false,
      splitChunks: false,
    },
    performance: { hints: false },
    plugins: [new OldTvLintPlugin()],
  }
}

// Lints every module the Table bundle is made of, from its own file, so errors name
// the source file and line. webpack's own code in the bundle is ES5 already
// (target es5). Modules only the Hand uses are not checked.
function OldTvLintPlugin() {}

OldTvLintPlugin.prototype.apply = function (compiler) {
  compiler.hooks.afterCompile.tap('tardi-build-lint', function (compilation) {
    var table = compilation.namedChunks.get('table')
    if (!table) return
    var files = []
    collectFiles(compilation.chunkGraph.getChunkModulesIterable(table), files)
    files.sort().forEach(function (file) {
      var problems = lint.lintOldTv(fs.readFileSync(file, 'utf8'), { module: true })
      if (!problems.length) return
      var name = path.relative(cwd, file)
      var error = new webpack.WebpackError(name + ' runs on the Shared Screen, so it must be compatible with Chrome 38 (old TVs):\n' +
        problems.map(function (problem) { return '  ' + name + ' ' + lint.formatProblem(problem) }).join('\n'))
      error.hideStack = true
      compilation.errors.push(error)
    })
  })
}

// A concatenated module (production builds) holds the modules it was made of.
function collectFiles(modules, files) {
  for (var module of modules) {
    if (module.modules) collectFiles(module.modules, files)
    else if (module.resource && /\.(c|m)?js$/.test(module.resource.split('?')[0]) && files.indexOf(module.resource) === -1) {
      files.push(module.resource.split('?')[0])
    }
  }
}

if (command === 'dev') {
  readGameJson()
  runDev()
} else if (command === 'build') {
  readGameJson()
  runBuild()
} else {
  console.error('tardi-build: unknown command "' + command + '". Use "tardi-build" or "tardi-build dev".')
  process.exit(1)
}

// game.json is what the platform and the dev harness read to know how to run a
// game, so a game missing it, or missing a field the platform switches on, is
// broken before it is ever published. Check it here, at the one step every game
// runs, and check it before building rather than after: a dev who forgot a field
// hears about it immediately, and a broken game.json never reaches dist/.
function readGameJson() {
  var file = path.join(cwd, 'game.json')

  if (!fs.existsSync(file)) {
    fail('no game.json found. Every game needs one in its repo root.')
  }

  var game
  try {
    game = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    fail('game.json is not valid JSON: ' + e.message)
  }

  checkSharedScreen(game)
  return game
}

// Whether the game uses the Shared Screen is not a detail the platform can
// infer: it decides whether the game can be offered at all when there is no
// Shared Screen, so every game has to say.
function checkSharedScreen(game) {
  var value = game.sharedScreen
  var valid = ['required', 'optional', 'none']

  if (value === undefined) {
    fail('game.json has no "sharedScreen".' + sharedScreenHelp())
  }
  if (valid.indexOf(value) === -1) {
    fail('game.json has "sharedScreen": ' + JSON.stringify(value) + '.' + sharedScreenHelp())
  }
}

function sharedScreenHelp() {
  return '\n\n' +
    '  Every game must declare how it uses the Shared Screen, the screen all players see:\n\n' +
    '    "sharedScreen": "required"   the game cannot be played without a Shared Screen\n' +
    '    "sharedScreen": "optional"   plays either way; the Shared Screen adds to it\n' +
    '    "sharedScreen": "none"       hands only; the game shows nothing on a Shared Screen\n\n' +
    '  Add one of those to game.json and run again.'
}

function fail(message) {
  console.error('tardi-build: ' + message)
  process.exit(1)
}

function runBuild() {
  webpack(makeConfig(false), function (err, stats) {
    if (err) {
      console.error(err.stack || err)
      process.exit(1)
    }

    process.stdout.write(stats.toString({ colors: true, modules: false, children: false }) + '\n')

    if (stats.hasErrors()) {
      process.exit(1)
    }

    copyStaticFiles()
  })
}

// dist/ is what gets published, so it needs everything the platform reads from a
// game: the two bundles webpack just wrote, plus the game's metadata and assets.
// game.json is already known to be there and valid; readGameJson checked it
// before the build started.
function copyStaticFiles() {
  copy('game.json')
  copy('assets')
}

function copy(name) {
  var from = path.join(cwd, name)
  if (!fs.existsSync(from)) {
    console.error('tardi-build: warning: no ' + name + ' found, so dist/ has none either.')
    return
  }
  fs.cpSync(from, path.join(dist, name), { recursive: true })
}

function runDev() {
  var WebpackDevServer = require('webpack-dev-server')
  var port = 3142
  var url = 'http://localhost:' + port + '/dev/'
  var compiler = webpack(makeConfig(true))
  var server = new WebpackDevServer({
    // The harness ships with this package, so a game repo needs no dev/ of its
    // own; one is still served first if it has one, for a game that wants to
    // replace the harness.
    static: [
      { directory: path.join(cwd, 'dev'), publicPath: '/dev' },
      { directory: path.join(__dirname, 'harness'), publicPath: '/dev' },
      { directory: cwd, publicPath: '/' },
    ],
    devMiddleware: { publicPath: '/dist/', writeToDisk: false },
    headers: { 'Access-Control-Allow-Origin': '*' },
    open: ['/dev/'],
    port: port,
    liveReload: true,
    // The game repo is served at the root, so bare localhost:3142 would show a
    // file listing. Send it to the dev harness instead: the root URL is what a
    // dev types or what the browser keeps from a previous session.
    setupMiddlewares: function (middlewares, devServer) {
      devServer.app.get('/', function (_req, res) {
        res.redirect('/dev/')
      })
      return middlewares
    },
  }, compiler)

  server.start().then(function () {
    // `open` above launches the browser, but it fails silently over SSH, in
    // containers and in WSL, so always print the link too. Announce it after the
    // first build instead of at startup: that is when the harness is actually
    // ready, and the link ends up under the webpack stats rather than above them.
    var announced = false
    compiler.hooks.done.tap('tardi-build', function () {
      if (announced) return
      announced = true
      // webpack-dev-middleware prints the build stats from a nextTick callback,
      // so defer past it to keep the link on the last line.
      setImmediate(function () {
        process.stdout.write('\n  Open your game here: ' + url + '\n\n')
      })
    })
  }).catch(function (err) {
    console.error(err.stack || err)
    process.exit(1)
  })
}
