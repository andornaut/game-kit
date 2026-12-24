# Game Kit

[![Test](https://github.com/andornaut/game-kit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/andornaut/game-kit/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/andornaut/game-kit)](https://github.com/andornaut/game-kit/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Game Kit provides shared TypeScript runtime, UI, input, layout and offline web
features, with Phaser adapters and Vite build tools. Games supply their own
content, assets, tuning and lifecycle.

## Install

Use Node 24.21.0 or newer. In your project, install the pinned release and commit the updated
lockfile.

```sh
version=2.1.0
npm install "https://github.com/andornaut/game-kit/releases/download/v$version/game-kit-$version.tgz"
node --input-type=module -e 'import { seededRandom } from "@andornaut/game-kit/runtime/random"; console.log(typeof seededRandom)'
```

The smoke check prints `function`. Import the public subpaths you need.

```ts
import { seededRandom } from "@andornaut/game-kit/runtime/random";
```

## Documentation

- [Install and import](https://github.com/andornaut/game-kit/blob/main/docs/guides/using-game-kit.md)
- [Documentation](https://github.com/andornaut/game-kit/blob/main/docs/README.md)
- [Decision summaries](https://github.com/andornaut/game-kit/blob/main/docs/summaries/README.md): the rules that hold, their reasons and the known gaps, by topic
- [GitHub releases](https://github.com/andornaut/game-kit/releases)
- [Migration and release notes](https://github.com/andornaut/game-kit/blob/main/docs/reference/migrations.md)

## Licence

[MIT](LICENSE) covers helper code. Consuming games retain their own art, font and content licences.
