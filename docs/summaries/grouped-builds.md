---
title: Grouped builds
read-when: You change precachePlugin, group boundaries, the archive format or origin serving of archive members
---

## Current state

`precachePlugin` assigns every offline file to a group, writes each group as one gzip archive named by
the SHA-256 of its decoded bytes, and publishes a pointer that lists the groups. Installs and updates
download only missing groups. A game chooses the groups with `updateGroup` and may keep selected files
only in the archives. See [Grouped updates](../reference/pwa-integration.md#grouped-updates) and
[Group transport](../design/install-and-update.md#group-transport).

## Decisions

- Every game installs and updates through the same prebuilt archives (gk-0048).
- A build has at most 100 groups, and exceeding the cap fails the build. The user set the cap (gk-0044).
- The number of requests, not bytes, dominated the install time when each file was its own request, so do
  not split a build into many small groups (gk-0008).
- A group is identified by its decoded digest, not its transport. Changing the compression then keeps
  stored groups reusable (gk-0051).
- The build compresses the groups, because a host may not compress `application/octet-stream`
  (gk-0051).
- Groups must be disjoint and stable. A device downloads a whole group again when one of
  its files changes, so keep files that change often apart from stable ones (gk-0044,
  [Grouped updates](../reference/pwa-integration.md#grouped-updates)).
- The sound alternatives of a group split into one group per format, so a device with a chosen format skips the others (gk-0050).
- The archive keeps each file's canonical URL and bytes and sets its media type from the extension, or HTML
  for a URL that ends in `/`. The
  build fails on an unknown extension. Add new types to the
  [content type table](../../src/build/vite/precache/buildArchiveFiles.ts); `.txt` is served as UTF-8
  plain text (gk-0042).
- An archive-only file has no loose copy. Files that the site or bootstrap loads directly must
  stay loose. The build refuses the ones that an entry or page reaches without a dynamic import, but cannot see files
  fetched at run time (gk-0048,
  [Grouped updates](../reference/pwa-integration.md#grouped-updates)).
- The origin reader `createGroupArchiveMemberReader` verifies the whole archive before serving a
  member. An unknown path returns nothing so the host can fall back; a known path with bad or missing
  bytes fails (gk-0045, gk-0050). A missing archive or unreadable index fails every path, because the
  reader indexes every group first ([reader](../../src/web/pwa/dom/transfer/groupArchiveMemberReader.ts)).
- `precachePlugin` fails unless `policy.hashedAssetPrefix` is Vite's `assetsDir`. The
  version identifies a file under that prefix by its name and size, so its names must be content-hashed
  (gk-0134, [plugin](../../src/build/vite/precache/precachePlugin.ts)).
- Games own hosting, routing and retention of old builds. The origin reader takes archive bodies through
  a callback and stays independent of the provider (gk-0045, gk-0046).
- Test readers with `encodeGroupArchive`, which writes the same bytes as the plugin (gk-0051,
  [origin serving](../reference/pwa-integration.md#serving-group-archive-members-at-the-origin)).
