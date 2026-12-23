// What other areas import from web/pwa/; consumers import the package exports.
export { type AppCloseHost, type AppWindowHost, canExitApp, runsInAppWindow } from "./appWindow.ts";
export {
  backCloseWatcher,
  ESCAPE_KEY,
  INSTALLED_APP_DISPLAY_QUERY,
  isFirefoxAndroidApp,
  PAGE_BACK_EVENT,
} from "./backNavigation.ts";
export {
  ACTIVE_RECORD_PATH,
  BUILD_ARCHIVE_PART_BYTES,
  BUILD_HASH_HEADER,
  BUILD_POINTER_URL,
  type BuildArchiveReference,
  buildCacheName,
  type BuildFile,
  type BuildGroupReference,
  buildGroupTransferBytes,
  buildGroupUrl,
  type BuildManifest,
  buildManifestUrl,
  type BuildPointer,
  type BuildPolicy,
  type BuildState,
  DEFAULT_SERVICE_WORKER_FILE_NAME,
  DEFAULT_SERVICE_WORKER_URL,
  GROUP_ARCHIVE_IDENTITY,
  type InstalledManifest,
  type LaunchFailure,
  type LaunchProgress,
  type LaunchResult,
  MAX_UPDATE_UNITS,
  ObsoleteUpdateOfferError,
  pinRecordPath,
  recordsCacheName,
  STAGED_RECORD_PATH,
  type UpdateOffer,
} from "./buildContract.ts";
export { BUILD_FILES_PREFIX } from "./buildFilesPrefix.ts";
export { isBuildId } from "./buildIdentity.ts";
export {
  type BuildGroupIdentity,
  installedManifest,
  installedPointer,
  isBuildVersion,
  parseBuildManifest,
  parseBuildPointer,
  parseRecordedBuildPointer,
  parseVersionRecord,
  RECORD_CONTENT_TYPE,
  type RecordedBuildPointer,
  soundFormatOf,
  urlExtension,
  versionRecordText,
} from "./buildRecords.ts";
export { cacheKeyFor, type CachePolicy, isHashedAssetUrl } from "./cachePolicy.ts";
export {
  type InstallState,
  installState,
  type InstallStepsKind,
  installStepsKind,
  offersInstall,
  runsAsApp,
} from "./installState.ts";
export {
  bootBytesOf,
  canPublishStaged,
  failureReason,
  groupedManifestMismatch,
  LaunchError,
  launchProgress,
  nextUpdateRetryMs,
  parseProgressCarry,
  progressCarryText,
  type ProgressCounts,
  requiredUpdateCandidate,
  sameDeployedGroups,
  UPDATE_CHECK_MS,
  UPDATE_RETRY_MAX_MS,
  UPDATE_RETRY_MS,
  updateCheckWait,
} from "./launchRules.ts";
export {
  MAX_PLAY_HEADERS_BYTES,
  parsePlayHeaders,
  PLAY_HEADERS_PREFIX,
  playHeadersUrl,
  type PlayResponseHeaders,
} from "./playResponseHeaders.ts";
export {
  intervalElapsed,
  PIN_PRUNE_MS,
  pinnedClient,
  type RouterBuild,
  routerBuild,
  routesRequest,
  settledPins,
} from "./routerRules.ts";
export { UPDATE_OFFER_TEXT, type UpdateOfferText } from "./updateOfferText.ts";
