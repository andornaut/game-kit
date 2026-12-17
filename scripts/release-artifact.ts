// Exercise a packed release tarball through native node_modules resolution.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { moduleArguments, ScriptError } from "./runtime.ts";

interface Manifest {
  exports: Record<string, string | Record<string, string>>;
  license: string;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional: boolean }>;
  version: string;
}

const USAGE =
  "Usage: release-artifact.ts <artifact.tgz>\n" +
  "SOURCE_COMMIT must name the full source commit packed in the artifact.";
const [artifact] = moduleArguments(USAGE, (args) => {
  if (args.length !== 1) {
    throw new ScriptError(USAGE, 2);
  }
  if (!/^[0-9a-f]{40}$/.test(process.env.SOURCE_COMMIT ?? "")) {
    throw new ScriptError("SOURCE_COMMIT must name the full source commit.", 2);
  }
}) as [string];
const sourceCommit = process.env.SOURCE_COMMIT!;
const root = process.cwd();
const scratch = mkdtempSync(
  join(process.env.GAME_KIT_ARTIFACT_EVIDENCE ?? tmpdir(), "game-kit-artifact-"),
);
process.once("exit", () => rmSync(scratch, { force: true, recursive: true }));
const consumer = join(scratch, "consumer");
const installed = join(consumer, "node_modules/@andornaut/game-kit");
mkdirSync(installed, { recursive: true });
const files = execFileSync("tar", ["-tzf", artifact], { encoding: "utf8" })
  .split("\n")
  .filter((path) => path !== "");
writeFileSync(join(scratch, "artifact-files.txt"), `${files.join("\n")}\n`);
execFileSync("tar", ["-xzf", artifact, "--strip-components=1", "-C", installed]);
assert.equal(readFileSync(join(installed, "SOURCE_COMMIT"), "utf8"), `${sourceCommit}\n`);
const source = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as Manifest;
assert.equal(manifest.version, source.version);
assert.deepEqual(Object.keys(manifest.exports), Object.keys(source.exports));
for (const entry of Object.values(manifest.exports)) {
  for (const target of typeof entry === "string" ? [entry] : Object.values(entry)) {
    assert.ok(existsSync(resolve(installed, target)), target);
    if (target.endsWith(".css")) {
      assert.ok(readFileSync(resolve(installed, target), "utf8").trim() !== "", target);
    }
    if (target.endsWith(".json") && target !== "./package.json") {
      JSON.parse(readFileSync(resolve(installed, target), "utf8"));
    }
  }
}
assert.equal(manifest.license, "MIT");
assert.deepEqual(Object.keys(manifest.peerDependencies), [
  "@cloudflare/config",
  "@cloudflare/vite-plugin",
  "eslint-plugin-import-x",
  "phaser",
  "typescript",
  "vite",
  "vitest",
]);
// gameViteConfig always builds with Cloudflare's plugin, so only its peers are required.
assert.deepEqual(Object.keys(manifest.peerDependenciesMeta), [
  "eslint-plugin-import-x",
  "phaser",
  "typescript",
  "vite",
  "vitest",
]);
assert.deepEqual(manifest.exports["./build/buildInfo"], {
  types: "./dist/build/vite/buildInfo.d.ts",
});
assert.equal(
  manifest.exports["./runtime/web/crash/dom/crash.css"],
  "./dist/web/crash/dom/crash.css",
);
assert.equal(manifest.exports["./package.json"], "./package.json");
for (const path of files) {
  assert.ok(!path.endsWith(".ts") || path.endsWith(".d.ts"), path);
  assert.ok(!path.includes(".test."), path);
}
writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module" }));
// No peers are present during the pure runtime and declaration checks.
writeFileSync(
  join(consumer, "bootstrap.mjs"),
  `
import assert from 'node:assert/strict';
import {
  CelebrationQueue, earnedFormat, earnedStore, judge, newlyEarned, orderByTier,
} from '@andornaut/game-kit/runtime/achievements';
import { NOTHING_PREVIEWED, previewAchievements } from '@andornaut/game-kit/runtime/achievements/preview';
import { clamp } from '@andornaut/game-kit/runtime/numbers';
import { fillNamesWith } from '@andornaut/game-kit/runtime/lines';
import * as lineTools from '@andornaut/game-kit/runtime/lines';
assert.equal(fillNamesWith(name=>name==='value'?'24':undefined,'{value} {unknown}'),'24 {unknown}');
assert.equal('splitBalancedGraphemes' in lineTools,false);
import { createProgressState } from '@andornaut/game-kit/runtime/progressState';
import * as progressState from '@andornaut/game-kit/runtime/progressState';
import * as progressLayout from '@andornaut/game-kit/runtime/progress';
assert.equal('createProgressDisplay' in progressState,false);
assert.equal('progressDisplayLayout' in progressLayout,false);
import { memoryStorage } from '@andornaut/game-kit/runtime/save/storage';
import * as storageModule from '@andornaut/game-kit/runtime/save/storage';
assert.deepEqual(Object.keys(storageModule), ['memoryStorage']);
import { findTraversal } from '@andornaut/game-kit/runtime/terrain/traversal';
import { beginCrumblingStep, endCrumblingStep } from '@andornaut/game-kit/runtime/terrain/crumbling';
import { renderPolicy } from '@andornaut/game-kit/build/securityHeaders';
import { rgbBytes } from '@andornaut/game-kit/runtime/colour';
assert.deepEqual(rgbBytes(0xa319f0), [163, 25, 240]);
import { readFrameTurn } from '@andornaut/game-kit/runtime/web/view/dom/watchFrameTurn';
import { mountGraphicsStatus, readGraphicsStatus } from '@andornaut/game-kit/runtime/web/view/dom/graphicsStatus';
assert.equal(typeof mountGraphicsStatus, 'function');
assert.deepEqual(readGraphicsStatus(null), { acceleration: 'unknown', api: 'unknown' });
import { FPS_COUNTER_TEXT } from '@andornaut/game-kit/runtime/ui/fpsCounter';
assert.deepEqual(FPS_COUNTER_TEXT, {label:'FPS counter',note:'Shows FPS in the bottom right.'});
import { buildLabel } from '@andornaut/game-kit/runtime/web/buildLabel';
import { isBuildId, shortCommit, UNKNOWN_COMMIT } from '@andornaut/game-kit/build/buildVersion';
import { replacePhaserFlags } from '@andornaut/game-kit/build/phaserBuild';
import { crashGate } from '@andornaut/game-kit/runtime/web/crash/crashModel';
import { runServiceWorker } from '@andornaut/game-kit/runtime/web/pwa/dom/serviceWorker';
const previousSelf = globalThis.self;
try {
  const listeners = new Map();
  globalThis.self = {location:{origin:'https://fixture.invalid'},
    addEventListener(type, callback){listeners.set(type, callback);}};
  runServiceWorker({cacheNamePrefix:'proof-',hashedAssetPrefix:'/assets/'});
  assert.deepEqual([...listeners.keys()],['install','activate','message','fetch']);
  const replies = [];
  const ports = [{postMessage(value){replies.push(value);}}];
  listeners.get('message')({data:'unrelated',ports});
  listeners.get('message')({data:'game-kit:archive-router:1',ports});
  assert.deepEqual(replies,['game-kit:archive-router:1']);
} finally {
  if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf;
}
import { precacheFingerprint } from '@andornaut/game-kit/build/precacheList';
import { createHash } from 'node:crypto';
const jsonBody = '{}';
const verifiedFamily = {
  byteSize: 2, sha256: createHash('sha256').update(jsonBody).digest('hex'),
  urls: ['/left.json', '/right.json'],
};
const bodyHashes = new Map(verifiedFamily.urls.map((url) => [url,
  createHash('sha256').update(jsonBody).digest('base64url').slice(0, 8)]));
const bodySizes = new Map(verifiedFamily.urls.map((url) => [url, 2]));
const bodyPolicy = {cacheNamePrefix:'proof-',hashedAssetPrefix:'/assets/'};
assert.equal(precacheFingerprint(bodyPolicy, bodyHashes, bodySizes).split(' ').length, 5);
for (const unexported of ['runtime/web/pwa/verifiedJsonBody', 'web/pwa/verifiedJsonBody',
  'runtime/web/pwa/buildRecords', 'runtime/web/pwa/dom/verifiedJsonSource',
  'runtime/web/pwa/precacheManifest', 'runtime/web/pwa/updateReady',
  'runtime/web/pwa/downloadProgress', 'runtime/web/pwa/serviceWorkerUrl',
  'runtime/web/pwa/dom/offlinePlay', 'runtime/web/pwa/dom/updateReady',
  'runtime/web/pwa/assetGroups', 'runtime/web/pwa/precacheGroups',
  'build/rgbaImage', 'art/rgbaImage', 'runtime/art/rgbaImage',
  'runtime/web/view/graphicsStatus']) {
  assert.throws(() => import.meta.resolve('@andornaut/game-kit/' + unexported), {
    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
  });
}
import {
  createBuildManifest, createBuildPointer, validateBuildPointer,
} from '@andornaut/game-kit/build/buildManifest';
import { BUILD_POINTER_URL, buildManifestUrl } from '@andornaut/game-kit/runtime/web/pwa/buildContract';
const builtManifest = createBuildManifest({
  boot: ['/play/'], buildId: UNKNOWN_COMMIT,
  files: [{ byteSize: 2, sha256: verifiedFamily.sha256, url: '/play/' }],
  sounds: {}, version: '0123456789abcdef',
});
assert.deepEqual(createBuildPointer(builtManifest), {
  buildId: UNKNOWN_COMMIT, manifest: buildManifestUrl('0123456789abcdef'), schema: 1,
  version: '0123456789abcdef',
});
import { encodeGroupArchive } from '@andornaut/game-kit/build/groupArchive';
import {
  createGroupArchiveMemberReader,
} from '@andornaut/game-kit/runtime/web/pwa/dom/groupArchiveMemberReader';
const memberBody = 'tile '.repeat(100);
const encodedGroup = encodeGroupArchive({}, [
  { bytes: new TextEncoder().encode(memberBody), url: '/data/level.json' },
]);
assert(encodedGroup.encoded.byteLength < encodedGroup.archive.byteLength);
const groupPointer = validateBuildPointer({
  ...createBuildPointer(builtManifest), groupedFirstInstall: true, groups: [encodedGroup.group],
});
const groupReader = createGroupArchiveMemberReader({
  readArchive: async (path) =>
    path === encodedGroup.path ? new Blob([encodedGroup.encoded]).stream() : undefined,
}, groupPointer);
assert.equal(await (await groupReader.read('/data/level.json')).text(), memberBody);
assert.equal(BUILD_POINTER_URL, '/.game-kit/build.json');
import * as launchExports from '@andornaut/game-kit/runtime/web/pwa/dom/launch';
assert.equal(typeof launchExports.createLaunch, 'function');
assert.equal(typeof launchExports.prepareBrowserLaunch, 'function');
assert.equal('browserLaunchContext' in launchExports, false);
import { validateLayoutTree } from '@andornaut/game-kit/runtime/ui/layoutTree';
import { mountLoadingFailure } from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
validateLayoutTree({}, {kind:'columns',key:'columns',gap:0,padding:0,sizing:{mode:'equal'},children:[]});
assert.equal(typeof mountLoadingFailure, 'function');
assert.equal(isBuildId('a'.repeat(40)), true);
assert.equal(isBuildId('a'.repeat(40) + String.fromCharCode(10)), false);
for (const [canonical, legacy] of [
  ['runtime/numbers', 'numbers'],
  ['runtime/save/storage', 'save/storage'],
  ['runtime/web/buildLabel', 'web/build/buildLabel'],
  ['build/buildVersion', 'web/build/buildVersion'],
  ['build/phaserBuild', 'web/build/phaserBuild'],
  ['build/securityHeaders', 'web/headers/securityHeaders'],
  ['build/precacheList', 'web/pwa/precacheList'],
  ['test/storageFixture', 'testing/storageFixture'],
  ['test/dom/failingLocalStorage', 'testing/dom/failingLocalStorage'],
  ['runtime/web/view/layoutViews', 'testing/layoutViews'],
  ['test/phaser/loaderStub', 'testing/phaser/loaderStub'],
  ['test/phaser/sceneStub', 'testing/phaser/sceneStub'],
]) {
  await import('@andornaut/game-kit/' + canonical);
  assert.throws(() => import.meta.resolve('@andornaut/game-kit/' + legacy), {
    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
  });
}
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
assert.equal(buildLabel('1.0.0', UNKNOWN_COMMIT), 'v1.0.0 · dev');
assert.equal(shortCommit(() => '', {}), UNKNOWN_COMMIT);
assert.equal(replacePhaserFlags({ CANVAS_RENDERER: false }, 'typeof CANVAS_RENDERER'), 'false');
assert.equal(crashGate()({ message: 'boom', source: '', stack: undefined }), true);
const css = import.meta.resolve('@andornaut/game-kit/runtime/web/crash/dom/crash.css');
assert.ok(css.endsWith('/dist/web/crash/dom/crash.css'), css);
assert.ok(readFileSync(fileURLToPath(css), 'utf8').includes('.crash {'));
assert.throws(() => import.meta.resolve('@andornaut/game-kit/build/buildInfo'), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
});
assert.throws(() => import.meta.resolve('@andornaut/game-kit/web/build/vite/buildInfo'), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
});
assert.throws(() => import.meta.resolve('@andornaut/game-kit/web/crash/dom/crash.css'), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
});
assert.equal(clamp(0,1,2), 1);
assert.equal(renderPolicy({'default-src': ["'self'"]}), "default-src 'self'");
assert.equal(readFrameTurn({ getAttribute: () => '-90' }), -90);
assert.throws(() => import.meta.resolve('@andornaut/game-kit/runtime/web/view/frameTurn'), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
});
const { edgeOffsets } = await import('@andornaut/game-kit/runtime/view/playView');
assert.throws(() => import.meta.resolve('@andornaut/game-kit/test/layoutViews'), {
  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'
});
import { largestLogicalView, layoutViews, NOTCHED_PHONE } from '@andornaut/game-kit/runtime/web/view/layoutViews';
const base = { height: 360, width: 720 };
assert.equal(layoutViews('landscape', base)[1], NOTCHED_PHONE.landscape);
assert.equal(Math.round(largestLogicalView('landscape', base).width), 783);
assert.deepEqual(edgeOffsets({ ...NOTCHED_PHONE.landscape.insets, right: 0 }), NOTCHED_PHONE.landscape.insets);
for (const sheet of ['frameTurnLandscapeGame.css', 'frameTurnPortraitGame.css']) {
  assert.ok(import.meta.resolve('@andornaut/game-kit/runtime/web/view/' + sheet).endsWith('/dist/web/view/' + sheet));
}
assert.equal(typeof findTraversal, 'function');
assert.equal(typeof beginCrumblingStep, 'function');
assert.equal(typeof endCrumblingStep, 'function');
createProgressState().begin().finish();
const badges = orderByTier(['low', 'high'], [
  { conditions: [{ kind: 'flag' }], id: 'b', tier: 'high' },
  { conditions: [{ kind: 'flag' }], id: 'a', tier: 'low' },
]);
const badgeJudge = judge({ flag: { holds: (facts) => facts, scopes: ['end'] } });
assert.deepEqual(newlyEarned(badgeJudge, badges, 'end', true, ['a']), ['b']);
const earned = earnedStore(memoryStorage(), { backup: 'k2', save: 'k' }, earnedFormat(1, ['a', 'b']));
await Promise.all([earned.award(['a', 'b']), earned.announced('a')]);
assert.deepEqual(earned.record(), { earned: ['a', 'b'], unannounced: ['b'] });
const notices = new CelebrationQueue();
notices.push(['b', 'b']);
assert.equal(notices.takeWhen(() => false), 'b');
const look = previewAchievements(String, () => ['a'], NOTHING_PREVIEWED, 1);
assert.deepEqual(look, { earned: ['a'], preview: { key: '1', shown: ['a'] } });
const storage = memoryStorage();
await storage.write('proof', 'value');
assert.equal(await storage.read('proof'), 'value');
for (const path of ['src/numbers.ts', 'dist/numbers.js', 'SOURCE_COMMIT']) {
  assert.throws(()=>import.meta.resolve('@andornaut/game-kit/' + path), {code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
}
`,
);
execFileSync(process.execPath, ["bootstrap.mjs"], { cwd: consumer, stdio: "inherit" });
writeFileSync(
  join(consumer, "types.mts"),
  `/// <reference types="@andornaut/game-kit/build/buildInfo" />
import { buildLabel } from '@andornaut/game-kit/runtime/web/buildLabel';
import type { PhaserBuild } from '@andornaut/game-kit/build/phaserBuild';
import { fillNamesWith } from '@andornaut/game-kit/runtime/lines';
export const resolvedText: string = fillNamesWith(name=>name==='value'?'24':undefined,'{value}');
import {
  bindHoldActions, type HoldAction, type HoldActionBinding, type HoldActionsBinding,
  type PointerReleaseHoldActionsOptions,
} from '@andornaut/game-kit/runtime/web/input/dom/holdActions';
import type { PressGuard } from '@andornaut/game-kit/runtime/web/ui/dom/domPress';
import type { ModalOptions } from '@andornaut/game-kit/runtime/web/ui/dom/modalLayer';
export function strictModalOptions(backdrop:HTMLElement):ModalOptions {
  return {isolation:'dialog',backdrop};
}
import type { CrashScreenOptions } from '@andornaut/game-kit/runtime/web/crash/dom/crashScreen';
import type { LoadingFailureContext } from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
export function bindPointerAction(
  guard: PressGuard, action: HoldAction, root: HTMLElement,
): HoldActionsBinding {
  const options: PointerReleaseHoldActionsOptions = {
    activation:'pointer-release',allowNonPrimaryTouch:true,guard,pointerTarget:root.ownerDocument,
    resolve:()=>action,resolvePointer:()=>action,
  };
  const feedback: HoldAction = {...action,ownAriaDisabled:'refusal-feedback'};
  void feedback;
  const binding = bindHoldActions(options,root);
  binding.cancel();
  return binding;
}
import { bindListDragGuard } from '@andornaut/game-kit/runtime/web/input/dom/listDragGuard';
export function guardListDrags(list: HTMLElement): () => void {
  return bindListDragGuard({legacyMs:500,tapMaxDistance:8},list);
}
export function factoryActionPorts(bind: HoldActionBinding): [
  Pick<LoadingFailureContext,'bindHoldAction'>,Pick<CrashScreenOptions,'bindHoldAction'>,
] { return [{bindHoldAction:bind},{bindHoldAction:bind}]; }
import type {
  BuildManifest, LaunchProgress, NetworkPlayNotice, UpdateOffer, UpdateState,
} from '@andornaut/game-kit/runtime/web/pwa/buildContract';
import { runServiceWorker } from '@andornaut/game-kit/runtime/web/pwa/dom/serviceWorker';
type VerifiedFamily = NonNullable<BuildManifest['verifiedJsonBodies']>[number];
export const verifiedFamily: VerifiedFamily = {
  byteSize: 2, sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
  urls: ['/left.json', '/right.json'],
};
export const profiledFamily: VerifiedFamily = {
  ...verifiedFamily, responseProfile:'fetch-json-data-v1',
};
import { storageFixture } from '@andornaut/game-kit/test/storageFixture';
export const manifest: BuildManifest = {
  boot: [], buildId: 'unknown', files: [], schema: 1, sounds: {}, version: 'proof',
};
export function bootWorker(policy: Parameters<typeof runServiceWorker>[0]):void { runServiceWorker(policy); }
export const familyManifest: BuildManifest = { ...manifest, verifiedJsonBodies: [verifiedFamily] };
export const profiledManifest: BuildManifest = { ...manifest, verifiedJsonBodies: [profiledFamily] };
export const fixture = storageFixture();
import { type LayoutView, layoutViews } from '@andornaut/game-kit/runtime/web/view/layoutViews';
export const phone: LayoutView = layoutViews('landscape', { height: 360, width: 720 })[1];
import type { LayoutColumnSizing, LayoutColumnTrack, LayoutNode } from '@andornaut/game-kit/runtime/ui/layoutTree';
import {
  mountLoadingFailure, type LoadingFailureLayout,
  type LoadingFailurePresentation, type LoadingFailurePresentationView,
} from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
import {
  createLaunch, type Launch, type LaunchOptions, prepareBrowserLaunch,
} from '@andornaut/game-kit/runtime/web/pwa/dom/launch';
export function startLaunch(
  parent: HTMLElement,
  onProgress: (progress: LaunchProgress) => void, onUpdateState: (state: UpdateState) => void,
  onUpdateReady: (offer: UpdateOffer) => void, onNetworkPlay: (notice: NetworkPlayNotice) => void,
): Launch | undefined {
  const prepared = prepareBrowserLaunch(
    {onUnsupported(){}, parent}, {cacheNamePrefix:'proof-',hashedAssetPrefix:'/assets/'},
  );
  return prepared.kind === 'unsupported' ? undefined : createLaunch(prepared.context, {
    onFailure(failure) { failure.retry(); }, onNetworkPlay, onProgress, onUpdateReady, onUpdateState,
    serviceWorkerUrl:'/sw.js', soundFormat:'ogg',
  });
}
export function mountInstallationFailure(parent: HTMLElement): LaunchOptions['onFailure'] {
  let retry: (() => void) | undefined;
  const failure = mountLoadingFailure({onRetry(){ retry?.(); }},parent);
  return state => {
    retry = state.retry;
    failure.update({attempt:1,kind:'failed',error:new Error(state.reason)});
  };
}
export function configuredFailure(
  presentation: LoadingFailurePresentation, parent: HTMLElement,
): LoadingFailurePresentationView {
  const view = mountLoadingFailure({presentation,onRetry(){}},parent);
  view.setPresentation(presentation);
  return view;
}
export const failureAction: LoadingFailurePresentation['text']['action'] = {
  sizePx:18,weight:700,lineHeight:1.2,synthesis:'weight',
};
export function actionSynthesisFailure(
  presentation: LoadingFailurePresentation, parent: HTMLElement,
): LoadingFailurePresentationView {
  const configured = {...presentation,text:{...presentation.text,action:failureAction}};
  const view = mountLoadingFailure({presentation:configured,onRetry(){}},parent);
  view.setPresentation({...configured,text:{...configured.text,action:{...failureAction,synthesis:'none'}}});
  view.setPresentation(presentation);
  return view;
}
export const tracks: readonly LayoutColumnTrack[] = [{kind:'fraction'},{kind:'intrinsic'},{kind:'fixed',size:3}];
export const columnSizing: LayoutColumnSizing = {mode:'tracks',tracks};
export const columns: LayoutNode<{text:{props:{label:string};slots:never}}> = {
  kind:'columns',key:'columns',gap:0,padding:0,sizing:{mode:'equal'},children:[],
};
export const failureLayout: LoadingFailureLayout = {actionAlign:'end',gapPx:8,minActionSizePx:48,paddingPx:12};
export function mountFailure(parent: HTMLElement): void {
  mountLoadingFailure({layout:failureLayout,onRetry(){}},parent);
}
import { crashView, type CrashView } from '@andornaut/game-kit/runtime/web/crash/crashModel';
export const label: string = buildLabel(__APP_VERSION__, __COMMIT__);
export const phaser: PhaserBuild = { flags: { CANVAS_RENDERER: false }, omitted: [] };
export const view: CrashView = crashView(
  { body: 'b', reload: 'r', title: 't' }, false, { message: 'm', source: '', stack: undefined },
);
import { memoryStorage, type SaveStorage } from '@andornaut/game-kit/runtime/save/storage';
import {
  judge, type AchievementDef, type ConditionKinds, type EarnedStore, earnedStore, earnedFormat,
} from '@andornaut/game-kit/runtime/achievements';
import {
  previewAchievements, NOTHING_PREVIEWED, type AchievementPreview,
} from '@andornaut/game-kit/runtime/achievements/preview';
type Badge = AchievementDef<'a', { readonly kind: 'flag' }, 'low'>;
export const badge: Badge = { conditions: [{ kind: 'flag' }], id: 'a', tier: 'low' };
const badgeKinds: ConditionKinds<{ readonly kind: 'flag' }, 'end', boolean> = {
  flag: { holds: (facts) => facts, scopes: ['end'] },
};
export const badgeJudged: boolean = judge(badgeKinds).holds('end', true, { kind: 'flag' });
export const badgeStore: EarnedStore<'a'> =
  earnedStore(memoryStorage(), { backup: 'k2', save: 'k' }, earnedFormat(1, ['a'] as const));
export const badgePreview: AchievementPreview<'a'> =
  previewAchievements((n: number) => String(n), () => ['a' as const], NOTHING_PREVIEWED, 1).preview;
import {
  stepTraversal, findTraversal, type TraversalContext,
  type WorldTraversalContext, type WorldTraversalState,
  type WorldTraversalStepResult, type WorldTraversalResult,
} from '@andornaut/game-kit/runtime/terrain/traversal';
import {
  beginCrumblingStep, endCrumblingStep, type CrumblingWorld,
} from '@andornaut/game-kit/runtime/terrain/crumbling';
type World = CrumblingWorld<string, string>;
declare const context: WorldTraversalContext<string, World>;
declare const state: WorldTraversalState<string, World>;
const next: WorldTraversalStepResult<string, World> = stepTraversal(
  context, {move: 0, jump: false, timeSeconds: 0}, state,
);
const found: WorldTraversalResult<string, World> = findTraversal(context, {
  start: state, timeSeconds: 0, goal: {x: 0, y: 0, width: 1, height: 1},
  horizonSteps: 1, maxStates: 2, maxSteps: 1,
});
void next; void found; void beginCrumblingStep; void endCrumblingStep;
const storage: SaveStorage = memoryStorage();
void storage; void stepTraversal;
export type Context = TraversalContext<string>;
`,
);
execFileSync(
  process.execPath,
  [
    resolve("node_modules/typescript/bin/tsc"),
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "--strict",
    "--skipLibCheck",
    "--noEmit",
    "types.mts",
  ],
  { cwd: consumer, stdio: "inherit" },
);
// A game's tsconfig extends the preset through the package export. It sits in its own directory,
// so the consumer's Vite build below reads no tsconfig.
const presetConsumer = join(consumer, "tsconfig-preset");
mkdirSync(presetConsumer);
writeFileSync(join(presetConsumer, "index.ts"), "export {};\n");
writeFileSync(
  join(presetConsumer, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: { types: [] },
    extends: "@andornaut/game-kit/build/tsconfig.game.json",
    include: ["index.ts"],
  }),
);
const shownConfig = JSON.parse(
  execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "--showConfig"], {
    cwd: presetConsumer,
    encoding: "utf8",
  }),
) as { compilerOptions: Record<string, unknown> };
assert.equal(shownConfig.compilerOptions.erasableSyntaxOnly, true);
assert.equal(shownConfig.compilerOptions.noUncheckedIndexedAccess, true);
// A game's eslint.config.mjs imports the boundary helpers natively, with its own import-x.
symlinkSync(
  resolve(root, "node_modules/eslint-plugin-import-x"),
  join(consumer, "node_modules/eslint-plugin-import-x"),
);
execFileSync(
  process.execPath,
  [
    "--input-type=module",
    "--eval",
    [
      "import assert from 'node:assert/strict';",
      "import { boundaryConfigs, IMPORT_X } from '@andornaut/game-kit/build/eslintBoundaries.mjs';",
      "assert.equal(typeof IMPORT_X.plugins['import-x'].rules['no-cycle'].create, 'function');",
      "const forbid = { group: ['x'], message: 'X' };",
      "assert.equal(boundaryConfigs(['src/**'], [{ except: ['a/**'], forbid }]).length, 1);",
    ].join("\n"),
  ],
  { cwd: consumer, stdio: "inherit" },
);
// The parent owns its Vite configuration, which imports the kit modules and plugins it uses.
symlinkSync(resolve(root, "node_modules/vite"), join(consumer, "node_modules/vite"));
symlinkSync(resolve(root, "node_modules/phaser"), join(consumer, "node_modules/phaser"));
writeFileSync(
  join(consumer, "vite.config.ts"),
  `
import { defineConfig } from 'vite';
import { clamp } from '@andornaut/game-kit/runtime/numbers';
import { securityHeadersPlugin } from '@andornaut/game-kit/build/securityHeadersPlugin';
import { phaserBuildPlugin } from '@andornaut/game-kit/build/phaserBuildPlugin';
export default defineConfig({
  define: { __KIT_CHECK__: JSON.stringify(clamp(0,1,2)) },
  plugins: [phaserBuildPlugin({ flags: {}, omitted: [] }), securityHeadersPlugin({
    base: {}, fileRules: [], hashedAssetPath: '/assets/*', heading: 'Proof.', pageRules: [],
  })],
});
`,
);
writeFileSync(
  join(consumer, "vite-bootstrap.mjs"),
  `
import assert from 'node:assert/strict';
import { loadConfigFromFile } from 'vite';
const loaded = await loadConfigFromFile(
  {command:'build',mode:'production'}, undefined, process.cwd(), 'silent', undefined, 'native');
assert.ok(loaded);
assert.equal(loaded.config.define.__KIT_CHECK__, '1');
assert.deepEqual(
  loaded.config.plugins.map(({name}) => name), ['game-kit-phaser-build', 'game-kit-security-headers']);
`,
);
execFileSync(process.execPath, ["vite-bootstrap.mjs"], { cwd: consumer, stdio: "inherit" });
// A game's config imports build/gameConfig, which imports the required Cloudflare peers.
symlinkSync(resolve(root, "node_modules/@cloudflare"), join(consumer, "node_modules/@cloudflare"));
execFileSync(
  process.execPath,
  [
    "--input-type=module",
    "--eval",
    [
      "import assert from 'node:assert/strict';",
      "import * as gameConfig from '@andornaut/game-kit/build/gameConfig';",
      "assert.deepEqual(Object.keys(gameConfig).sort(),",
      "  ['WORKER_ENVIRONMENT', 'gameViteConfig', 'outsideEnvironment']);",
      "assert.equal(gameConfig.WORKER_ENVIRONMENT, 'worker');",
      "assert.throws(() => import.meta.resolve('@andornaut/game-kit/build/cloudflareBuild'), {",
      "  code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',",
      "});",
    ].join("\n"),
  ],
  { cwd: consumer, stdio: "inherit" },
);
// A pending retry owns disabled state while the registry truthfully remains failed.
symlinkSync(resolve(root, "node_modules/happy-dom"), join(consumer, "node_modules/happy-dom"));
writeFileSync(
  join(consumer, "loading-failure.mjs"),
  `
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createRequiredLoading } from '@andornaut/game-kit/runtime/load/loadingAttempts';
import { mountLoadingFailure } from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
const window = new Window();
let finish;
const pending = new Promise(resolve => { finish = resolve; });
let retries = 0;
let activations = 0;
let flight;
const registry = createRequiredLoading([{
  status: () => 'failed',
  retry: () => { retries += 1; return pending; },
}]);
const view = mountLoadingFailure({onRetry: () => {
  activations += 1;
  return flight = registry.retry();
}}, window.document.body);
const stop = registry.subscribe(state => view.update(state));
const leakedKeys = [];
const keyTypes = ['keydown', 'keypress', 'keyup'];
const onKey = event => leakedKeys.push(event.key);
for (const type of keyTypes) window.addEventListener(type, onKey);
try {
  const button = view.element.querySelector('button');
  assert.ok(button);
  button.focus();
  const down = new window.KeyboardEvent('keydown', {key:'Enter',bubbles:true,cancelable:true});
  button.dispatchEvent(down);
  assert.equal(down.defaultPrevented, false);
  assert.deepEqual(leakedKeys, []);
  button.click();
  button.blur();
  for (const type of ['keydown', 'keypress', 'keyup']) {
    const event = new window.KeyboardEvent(type, {key:'Enter',repeat:true,bubbles:true,cancelable:true});
    window.document.body.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  }
  assert.deepEqual(leakedKeys, []);
  window.document.body.dispatchEvent(new window.KeyboardEvent('keydown', {key:'ArrowDown',bubbles:true}));
  assert.deepEqual(leakedKeys, ['ArrowDown']);
  assert.equal(registry.state.kind, 'failed');
  assert.equal(button.disabled, true);
  view.update(registry.state);
  button.click();
  assert.equal(button.disabled, true);
  assert.equal(retries, 1);
  assert.equal(activations, 1);
  finish();
  await flight;
  await Promise.resolve();
  assert.equal(registry.state.kind, 'failed');
  assert.equal(button.disabled, false);
} finally {
  stop();
  view.dispose();
  registry.dispose();
  finish();
  await flight;
  for (const type of keyTypes) window.removeEventListener(type, onKey);
  window.close();
}
`,
);
execFileSync(process.execPath, ["loading-failure.mjs"], { cwd: consumer, stdio: "inherit" });
writeFileSync(
  join(consumer, "hold-actions.mjs"),
  `
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createModalInputGate } from '@andornaut/game-kit/runtime/input/modalInput';
import { bindHoldActions } from '@andornaut/game-kit/runtime/web/input/dom/holdActions';
import { mountLoadingFailure } from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
const window = new Window();
const {document} = window;
const root = document.createElement('div');
const control = document.createElement('button');
const canvas = document.createElement('canvas');
root.append(control);
document.body.append(root,canvas);
const gate = createModalInputGate();
let binding, unsubscribe, failure, modal;
let activations=0, canvasUps=0, nativeClicks=0, visual=null;
let duration=100000;
const activate=()=>{activations++;};
let action={element:control,identity:{},rule:{holdMs:duration,slopPx:10},available:()=>true,activate};
const pointer=(type,target,init={})=>{
  const event=new window.PointerEvent(type,{
    bubbles:true,cancelable:true,isPrimary:true,button:0,pointerId:4,clientX:5,clientY:5,...init,
  });
  target.dispatchEvent(event);
  assert.equal(event.defaultPrevented,false);
};
const click=(detail=1)=>{
  const event=new window.PointerEvent('click',{bubbles:true,cancelable:true,detail,pointerId:4});
  control.dispatchEvent(event);
  return event;
};
canvas.addEventListener('pointerup',()=>canvasUps++);
control.addEventListener('click',()=>nativeClicks++);
try {
  binding=bindHoldActions({activation:'pointer-release',guard:{gate},pointerTarget:document,
    resolve:target=>target===control?action:null,resolvePointer:()=>action,
    onPressChange:value=>{visual=value;},
  },root);
  unsubscribe=gate.subscribe(binding.cancel);
  pointer('pointerdown',canvas);
  pointer('pointerup',canvas);
  assert.equal(activations,1);
  assert.equal(canvasUps,1);
  assert.equal(click().defaultPrevented,true);
  assert.equal(nativeClicks,0);
  assert.equal(click(0).defaultPrevented,false);
  assert.equal(nativeClicks,1);
  action={...action,rule:{holdMs:0,slopPx:10},activate:()=>{activations++;modal=gate.open();}};
  pointer('pointerdown',control);
  await new Promise(resolve=>window.setTimeout(resolve,0));
  assert.equal(activations,2);
  assert.equal(visual,null);
  pointer('pointerup',control);
  await new Promise(resolve=>window.setTimeout(resolve,0));
  assert.equal(click().defaultPrevented,true);
  assert.equal(activations,2);
  modal.close();
  binding();
  unsubscribe();
  action={...action,rule:{holdMs:duration,slopPx:10},activate};
  binding=bindHoldActions({activation:'pointer-release',allowNonPrimaryTouch:true,
    guard:{gate},pointerTarget:document,
    resolve:target=>target===control?action:null,
    resolvePointer:event=>event.target===control?action:null,
  },root);
  const touch={pointerType:'touch',isPrimary:false};
  pointer('pointerdown',canvas,{...touch,pointerId:1});
  pointer('pointerdown',control,touch);
  pointer('pointerup',control,touch);
  assert.equal(activations,3);
  assert.equal(click().defaultPrevented,true);
  pointer('pointerup',canvas,{...touch,pointerId:1});
  binding();
  control.setAttribute('aria-disabled','true');
  let refusals=0;
  action={...action,ownAriaDisabled:'refusal-feedback',activate:()=>{refusals++;}};
  binding=bindHoldActions({activation:'pointer-release',guard:{gate},
    resolve:()=>action,resolvePointer:()=>action,
  },root);
  pointer('pointerdown',control);
  pointer('pointerup',control);
  assert.equal(refusals,1);
  assert.equal(click().defaultPrevented,true);
  assert.equal(control.getAttribute('aria-disabled'),'true');
  root.setAttribute('aria-disabled','true');
  pointer('pointerdown',control);
  pointer('pointerup',control);
  assert.equal(refusals,1);
  root.removeAttribute('aria-disabled');
  control.removeAttribute('aria-disabled');
  binding();
  let retries=0, semantic;
  failure=mountLoadingFailure({onRetry:()=>{retries++;},bindHoldAction:value=>{
    semantic=value;
    return ()=>{semantic=null;};
  }},document.body);
  failure.update({kind:'failed',attempt:1,error:new Error('fixture')});
  assert.equal(semantic.available(),true);
  semantic.activate();
  assert.equal(retries,1);
  assert.equal(semantic.available(),false);
  failure.dispose();
  assert.equal(semantic,null);
} finally {
  binding?.();
  unsubscribe?.();
  failure?.dispose();
  window.close();
}
`,
);
execFileSync(process.execPath, ["hold-actions.mjs"], { cwd: consumer, stdio: "inherit" });
writeFileSync(
  join(consumer, "modal-isolation.mjs"),
  `
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createModalLayer } from '@andornaut/game-kit/runtime/web/ui/dom/modalLayer';
const window=new Window();
Object.assign(globalThis,{HTMLElement:window.HTMLElement,Node:window.Node,Element:window.Element});
const {document}=window;
const root=document.createElement('div');
const scene=document.createElement('div');
const hud=document.createElement('button');
const backdrop=document.createElement('div');
const other=document.createElement('button');
const dialog=document.createElement('section');
const ok=document.createElement('button');
dialog.append(ok);
backdrop.append(other,dialog);
scene.append(hud,backdrop);
root.append(scene);
document.body.append(root);
hud.style.display='block';
const paintedStyle=hud.getAttribute('style');
const layer=createModalLayer(root);
let outside=0,backdrops=0,rootKeys=0;
root.addEventListener('keydown',()=>rootKeys++);
hud.addEventListener('click',()=>outside++);
other.addEventListener('click',()=>outside++);
backdrop.addEventListener('click',event=>{if(event.target===backdrop)backdrops++;});
const click=target=>{
  const event=new window.MouseEvent('click',{bubbles:true,cancelable:true,detail:1});
  target.dispatchEvent(event);
  return event;
};
try {
  const close=layer.open({isolation:'dialog',backdrop,focus:ok},dialog);
  assert.equal(hud.inert,true);
  assert.equal(other.inert,true);
  assert.equal(dialog.closest('[inert]'),null);
  assert.equal(hud.getAttribute('style'),paintedStyle);
  assert.equal(hud.isConnected,true);
  assert.equal(click(hud).defaultPrevented,true);
  assert.equal(click(other).defaultPrevented,true);
  assert.equal(outside,0);
  assert.equal(click(backdrop).defaultPrevented,false);
  assert.equal(backdrops,1);
  let leaked=0;
  window.addEventListener('keydown',()=>leaked++);
  const escape=new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
  ok.dispatchEvent(escape);
  assert.equal(escape.defaultPrevented,true);
  assert.equal(leaked,0);
  assert.equal(rootKeys,0);
  const neutral=new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
  document.body.dispatchEvent(neutral);
  assert.equal(neutral.defaultPrevented,true);
  assert.equal(leaked,0);
  assert.equal(layer.back(),true);
  assert.equal(dialog.getAttribute('aria-modal'),'true');
  const child=document.createElement('section');
  const childAction=document.createElement('button');
  child.append(childAction);
  dialog.append(child);
  const closeChild=layer.open({isolation:'dialog',focus:childAction},child);
  assert.equal(ok.inert,true);
  closeChild();
  assert.equal(ok.inert,false);
  assert.equal(document.activeElement,ok);
  close();
  assert.equal(hud.inert,false);
  assert.equal(other.inert,false);
  const closeLive=layer.open({isolation:'dialog',live:[hud]},dialog);
  assert.equal(hud.inert,false);
  assert.equal(other.inert,true);
  closeLive();
  assert.equal(other.inert,false);
  assert.throws(()=>layer.open({isolation:'dialog',live:[dialog]},dialog),RangeError);
  assert.equal(layer.back(),false);
  const legacy=layer.open({},dialog);
  assert.equal(hud.inert,false);
  legacy();
} finally {
  layer.dispose();
  window.close();
}
`,
);
execFileSync(process.execPath, ["modal-isolation.mjs"], { cwd: consumer, stdio: "inherit" });
writeFileSync(
  join(consumer, "loading-presentation.mjs"),
  `
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { mountLoadingFailure } from '@andornaut/game-kit/runtime/web/progress/dom/loadingFailure';
import * as fpsReadout from '@andornaut/game-kit/runtime/web/ui/dom/fpsReadout';
const window = new Window();
assert.equal('FPS_COUNTER_TEXT' in fpsReadout, false);
const fps = fpsReadout.mountFpsReadout({
  intervalMs:500,sample:()=>59.8,
  theme:{fontFamily:'monospace',label:{lineHeight:16,size:12,weight:400},panel:0,text:0xffffff},
},window.document);
const fpsElement = window.document.querySelector('.ui-fps-readout');
try {
  assert.equal(fpsElement.previousElementSibling,window.document.body);
  assert.equal(fpsElement.getAttribute('aria-hidden'),'true');
  assert.equal(fpsElement.hidden,true);
  fps.setVisible(true);
  assert.equal(fpsElement.hidden,false);
  assert.equal(fpsElement.textContent,'60');
} finally {
  fps.dispose();
}
assert.equal(fpsElement.isConnected,false);
const frame = window.document.createElement('div');
frame.style.width = '360px';
frame.style.height = '560px';
frame.style.setProperty('font-synthesis','none');
window.document.body.append(frame);
const presentation = {
  panel: {maxWidthPx:328,safeInsetPx:16,paddingTopPx:24,paddingXPx:16,paddingBottomPx:16,
    titleBodyGapPx:16,bodyActionGapPx:24,borderWidthPx:1,lipHeightPx:4,shadowOffsetPx:4},
  text: {title:{sizePx:24,weight:700,lineHeight:1.2},body:{sizePx:18,weight:400,lineHeight:1.45},
    action:{sizePx:18,weight:900,lineHeight:1.2,synthesis:'weight'}},
  action: {widthPx:80,heightPx:30,paddingXPx:7.5,paddingBottomPx:2.5,borderWidthPx:1,
    highlightHeightPx:1,shadeHeightPx:2.5},
  palette: {panel:'#ead4aa',text:'#3e2731',action:'#63c74d',actionText:'#181425',border:'#181425',
    lip:'#e4a672',shadow:'#181425',highlight:'#fee761',shade:'#265c42'},
};
let finish;
const pending = new Promise(resolve => { finish = resolve; });
let retries = 0;
const view = mountLoadingFailure({presentation,onRetry:()=>{retries += 1; return pending;}},frame);
const leaked = [];
const onKey = event => leaked.push(event.key);
window.addEventListener('keyup',onKey);
try {
  view.update({attempt:1,kind:'failed',error:undefined});
  const button = view.element.querySelector('button');
  assert.ok(button);
  // Each size is its uiTheme role's, else the presentation's.
  assert.equal(view.element.querySelector('h2').style.fontSize,'var(--loading-failure-heading-size, 24px)');
  assert.equal(view.element.querySelector('p').style.fontSize,'var(--loading-failure-body-size, 18px)');
  assert.equal(button.style.fontSize,'var(--loading-failure-label-size, 18px)');
  assert.equal(button.style.height,'30px');
  assert.equal(button.style.getPropertyValue('font-synthesis'),'weight');
  assert.equal(button.style.getPropertyPriority('font-synthesis'),'important');
  for (const node of view.element.querySelectorAll('h2, p')) {
    assert.equal(node.style.backgroundColor,'transparent');
    assert.equal(node.style.getPropertyPriority('background-color'),'important');
  }
  button.focus();
  button.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  button.click();
  assert.equal(button.disabled,true);
  const resized = {...presentation,panel:{...presentation.panel,maxWidthPx:300},
    action:{...presentation.action,widthPx:64,heightPx:24}};
  view.setPresentation(resized);
  assert.equal(view.element.querySelector('button'),button);
  assert.equal(button.disabled,true);
  assert.equal(button.style.height,'24px');
  assert.equal(button.style.width,'64px');
  assert.equal(button.style.fontSize,'var(--loading-failure-label-size, 18px)');
  assert.equal(retries,1);
  const geometry = [button.style.width,button.style.height,button.style.fontSize,button.style.fontFamily];
  const acceptedText = [...view.element.querySelectorAll('h2, p')].map(node=>node.style.cssText);
  view.setPresentation({...resized,text:{...resized.text,action:{...resized.text.action,synthesis:'none'}}});
  assert.equal(button.style.getPropertyValue('font-synthesis'),'none');
  assert.equal(button.style.getPropertyPriority('font-synthesis'),'important');
  const inheritedAction = {sizePx:resized.text.action.sizePx,weight:resized.text.action.weight,
    lineHeight:resized.text.action.lineHeight};
  view.setPresentation({...resized,text:{...resized.text,action:inheritedAction}});
  assert.equal(button.style.getPropertyValue('font-synthesis'),'');
  assert.equal(button.style.getPropertyPriority('font-synthesis'),'');
  assert.equal(frame.style.getPropertyValue('font-synthesis'),'none');
  assert.equal(view.element.querySelector('button'),button);
  assert.equal(button.disabled,true);
  assert.equal(retries,1);
  assert.deepEqual([button.style.width,button.style.height,button.style.fontSize,button.style.fontFamily],geometry);
  assert.deepEqual([...view.element.querySelectorAll('h2, p')].map(node=>node.style.cssText),acceptedText);
  for (const node of view.element.querySelectorAll('h2, p')) {
    assert.equal(node.style.backgroundColor,'transparent');
    assert.equal(node.style.getPropertyPriority('background-color'),'important');
  }
  const before = view.element.getAttribute('style');
  assert.throws(()=>view.setPresentation({...resized,panel:{...resized.panel,maxWidthPx:NaN}}),RangeError);
  assert.equal(view.element.getAttribute('style'),before);
  button.blur();
  window.document.body.dispatchEvent(new window.KeyboardEvent('keyup',{key:'Enter',bubbles:true}));
  assert.deepEqual(leaked,[]);
  finish();
  await pending;
  await Promise.resolve();
  assert.equal(button.disabled,false);
} finally {
  finish();
  await pending;
  view.dispose();
  window.removeEventListener('keyup',onKey);
  window.close();
}
`,
);
execFileSync(process.execPath, ["loading-presentation.mjs"], { cwd: consumer, stdio: "inherit" });
console.log(
  "Packed artifact native Node, declarations, parent Vite, retry and presentation passed.",
);
