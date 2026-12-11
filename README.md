# @juxhouse/tardi.games-build

The single, central definition of how a [Tardi](https://tardi.games) game is built.

A game repo lists `@juxhouse/tardi-build` as a devDependency and runs it via npm
scripts; the game dev never configures a bundler. Output is two self-contained
IIFE bundles, `table.js` and `hand.js`.

It is also the single definition of what code may run on the Shared Screen: the
Chrome 38 linter (`lint.js`), used by this build, by Tardi Studio and by the
publisher of released games.

## Install

```sh
npm install --save-dev @juxhouse/tardi-build
```

## Usage

```sh
tardi-build        # build src/hand.js + src/table.js -> dist/
tardi-build dev    # same build in watch mode, served with the dev harness on port 3142
```

A build writes the whole publishable game into `dist/`:

```
dist/
  hand.js
  table.js
  game.json      copied from the repo root
  assets/        copied from the repo root
```

## game.json is checked first

Both commands read the game's `game.json` before they build anything, and stop
with an error if it is missing, is not valid JSON, or leaves out `sharedScreen`:

```json
"sharedScreen": "required"   the game cannot be played without a Shared Screen
"sharedScreen": "optional"   plays either way; the Shared Screen adds to it
"sharedScreen": "none"       hands only; the game shows nothing on a Shared Screen
```

The platform lets players start a game with no shared screen, so it has to know
which games that is honest for. Checking it in the build is what makes that hold
for every game: it is the one step every game runs, and it catches the mistake on
the dev's machine rather than after the release has been published.

In a game's `package.json`:

```json
{
  "scripts": {
    "build": "tardi-build",
    "dev": "tardi-build dev"
  },
  "devDependencies": {
    "@juxhouse/tardi-build": "*"
  }
}
```

## Table code is linted for Chrome 38

The Table runs on the Shared Screen, which can be an old TV (Chrome 38). Nothing
is transpiled or polyfilled, so the build fails unless the Table and every module
it imports (shared code and libraries included) pass the linter:

- ES5 syntax: `var` and `function`; no `const`, `let`, arrow functions, classes,
  template strings or `async`. `import` and `export` are fine: webpack removes them.
- None of what Chrome 38 lacks, such as `.includes`, `.find`, `Object.assign`,
  `Array.from`, `el.append`, `fetch`, or CSS grid, `gap` and variables.

```
ERROR in src/shared/board.js runs on the Shared Screen, so it must be compatible with Chrome 38 (old TVs):
  src/shared/board.js line 12: Cannot use "cells.find" (use a for loop)
```

Names are checked without types, so a game's own `board.find()` is reported too:
rename it. Hand code runs on phones and may use any JavaScript (a classic script,
still: webpack bundles its imports).

Other tools use the same linter:

```js
const { lintOldTv, formatProblem } = require('@juxhouse/tardi-build/lint')
lintOldTv(code)                    // [{ line, column, snippet, use }]
lintOldTv(code, { module: true })  // allows import and export
```

## The dev harness

`tardi-build dev` opens the harness at http://localhost:3142/dev/ in the browser
and prints that link when the build finishes, for when it cannot open a browser
itself (over SSH, in a container, in WSL). The root URL redirects there too.

The harness ships in this package (`harness/index.html`), so a game repo needs no
`dev/` folder of its own: it hosts the game's table and one hand per player in
iframes and routes messages between them, doing the same intent translation the
platform does, with no PeerJS and no lobby. It is generic — the title and the
number of hands come from the game's `game.json`, which the dev server serves at
`/game.json`.

It starts with the game's minimum number of players. The 1-4 buttons above the
table reload it with `?players=N` to try another count; with 3 or 4, the hands
stack two to a side.

A game that wants a different harness can still put its own `dev/index.html` in
its repo; that one is served instead.

The build only ever writes to `dist/`, which it clears first; it never touches the
rest of the game repo. `tardi-build dev` writes nothing to disk — it serves the
bundles from memory at the same URLs a build writes them to, `/dist/hand.js` and
`/dist/table.js`, which is what the harness loads.


## Testing Locally

  `npm pack --pack-destination /tmp`

  Writes /tmp/juxhouse-tardi-build-{version}.tgz — the exact artifact npm publish would upload.

Verify the generated version and install it into the game:

```
  cd /home/maxwell/tardi.games/games/tic-tac-toe
  npm i --no-save /tmp/juxhouse-tardi-build-{version}.tgz
  npm run dev
```

#### Undo when done

```
  cd /home/maxwell/tardi.games/games/tic-tac-toe
  npm i
```

--no-save left no reference in package.json, so a plain install restores the published version.





## Releasing New Versions

```
npm version patch
git push --follow-tags
```

This package is released by a GitHub Action: pushing the `v*` tag that
`npm version` creates runs `.github/workflows/publish.yml`, which publishes to
npm. Nothing is published from a developer's machine.
