# game-kit

[![Test](https://github.com/andornaut/game-kit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/andornaut/game-kit/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/andornaut/game-kit)](https://github.com/andornaut/game-kit/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Game Kit provides shared TypeScript runtime, UI, input, layout and offline web
features, with Phaser adapters and Vite build tools. Games supply their own
content, assets, tuning and lifecycle.

## Get started

Use Node.js 24.21.0 or later. Choose a GitHub release, install its compiled
archive URL with `npm install` and commit the updated lockfile. Import the
public subpaths you need.

```sh
npm install https://github.com/andornaut/game-kit/releases/download/v<version>/game-kit-<version>.tgz
```

```ts
import { seededRandom } from "@andornaut/game-kit/runtime/random";
```

- [Install and import](https://github.com/andornaut/game-kit/blob/main/docs/guides/using-game-kit.md)
- [Documentation](https://github.com/andornaut/game-kit/blob/main/docs/README.md)
- [GitHub releases](https://github.com/andornaut/game-kit/releases)
- [Migration and release notes](https://github.com/andornaut/game-kit/blob/main/docs/reference/migrations.md)

## Licence

[MIT](LICENSE) covers helper code. Consuming games retain their own art, font and content licences.
