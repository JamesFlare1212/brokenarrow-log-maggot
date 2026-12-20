const required = {
  windowChrome: [
    'overlay',
    'integrated',
    'separatorVisible',
    'draggable',
    'interactive',
    'controlsReserved',
    'compact',
    'dialogBelowControls',
    'backdropCoversHeader',
    'dialogCloseAccessible',
    'flush',
    'paletteSynced',
  ],
  matchDetails: [
    'mergedTitlebar',
    'nativeTitlebarSpace',
    'route',
    'latestCapturedDetail',
    'scoreboard',
    'responsive',
    'widthCapped',
    'contained',
    'readable',
    'backAccessible',
    'expanded',
    'metricTabSelected',
    'returned',
    'focusRestored',
    'mergedArchiveActions',
    'menuDetailNavigation',
    'menuReturnFocus',
    'menuClosedOnReturn',
    'localArchiveDetail',
    'localArchivePoints',
    'localArchiveRoster',
    'localArchiveRemoteDisabled',
    'localArchiveIdentityHidden',
    'archiveFixedColumns',
    'archiveFlexibleMap',
    'archiveCompactAccount',
    'archiveContentFits',
    'archiveLongAccountFits',
    'archiveScrollContained',
  ],
  timeline: [
    'bridgeTimeline',
    'archiveEntry',
    'rangeLosses',
    'exactEventSeek',
    'minuteSeek',
    'nestedFocus',
    'nestedScroll',
    'toolbarClear',
    'containerResponsive',
    'minimumWidthContained',
    'stickyToolbarSeparation',
    'localizedExit',
    'linkedKills',
    'scatterCoverage',
    'reportValue',
    'mapReady',
    'minimap',
    'savedMap',
    'unitsVector',
    'latestLosses',
  ],
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function smokeResultFailures(
  result: unknown,
  {
    windows,
    realData,
    expectedMatches,
  }: { windows: boolean; realData: boolean; expectedMatches?: number },
): string[] {
  if (!record(result)) return ['SMOKE_RESULT'];
  const failures: string[] = [];
  if (result.hasBridge !== true) failures.push('hasBridge');
  if (
    typeof result.buttons !== 'number' ||
    !Number.isSafeInteger(result.buttons) ||
    result.buttons < 5
  )
    failures.push('buttons');
  const checkGroup = (name: keyof typeof required) => {
    const group = result[name];
    if (!record(group)) {
      failures.push(name);
      return;
    }
    for (const key of new Set([...required[name], ...Object.keys(group)])) {
      if (!Object.hasOwn(group, key) || group[key] !== true) failures.push(`${name}.${key}`);
    }
  };
  if (windows) checkGroup('windowChrome');
  if (realData) {
    if (
      typeof result.matches !== 'number' ||
      !Number.isSafeInteger(result.matches) ||
      result.matches < 0 ||
      result.matches !== expectedMatches
    )
      failures.push('matches');
    checkGroup('matchDetails');
    checkGroup('timeline');
  }
  return failures;
}
