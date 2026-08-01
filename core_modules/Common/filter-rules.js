// core_modules/Common: keyword and tag blocking rules shared by iOS and iPadOS.

// Build title, creator, uid, category, duration, and tag rules while preserving display values.
function buildKeywords() {
  const videoTagPatterns = parseVideoTagPatterns(arg.videoTagKeywords);
  const displayTitleKeywords = mergeDisplayKeywords(parseDisplayKeywords(arg.titleKeywords));
  const displayBlockedUps = mergeDisplayKeywords(parseDisplayKeywords(arg.blockedUps));
  const displayBlockedUids = parseDisplayKeywords(arg.blockedUids);
  const displayBlockedTids = parseDisplayKeywords(arg.blockedTids);
  const displayBlockedCategories = parseDisplayKeywords(arg.blockedCategories);
  let minVideoDuration = parseNonNegativeInteger(arg.minVideoDuration);
  let maxVideoDuration = parseNonNegativeInteger(arg.maxVideoDuration);
  // Guard against inverted ranges: disable both filters instead of guessing.
  if (minVideoDuration > 0 && maxVideoDuration > 0 && minVideoDuration > maxVideoDuration) {
    log("warn", "minVideoDuration exceeds maxVideoDuration; duration filter disabled",
      minVideoDuration, maxVideoDuration);
    minVideoDuration = 0;
    maxVideoDuration = 0;
  }
  return {
    titleKeywords: parseKeywords(displayTitleKeywords),
    // Normalize creator names once instead of repeating the work for every card.
    blockedUps: parseKeywords(displayBlockedUps).map(normalizeUpName),
    blockedUids: normalizeIdList(displayBlockedUids),
    blockedTids: normalizeIdList(displayBlockedTids),
    blockedCategories: parseKeywords(displayBlockedCategories),
    minVideoDuration,
    maxVideoDuration,
    cleanVerticalVideos: arg.cleanVerticalVideos,
    videoTagKeywords: videoTagPatterns,
    videoTagRegexes: buildRegexRules(videoTagPatterns),
    displayTitleKeywords,
    displayBlockedUps,
    displayBlockedUids,
    displayBlockedTids,
    displayBlockedCategories,
    displayVideoTagKeywords: videoTagPatterns,
  };
}

// Build generic content-keyword rules for dynamic and search-result pages.
function buildContentKeywords(value) {
  const displayKeywords = parseDisplayKeywords(value);
  return {
    keywords: parseKeywords(displayKeywords),
    displayKeywords,
  };
}

// Check whether usable content keywords are configured.
function hasContentKeywords(keywords) {
  return keywords.displayKeywords.length > 0;
}

// Find the first content-keyword match and return its rule, keyword, and matched value.
function findContentKeywordMatch(values, keywords, rule = "contentContains") {
  if (!hasContentKeywords(keywords)) return null;
  const match = findContainsMatch(
    values,
    keywords.keywords,
    keywords.displayKeywords
  );
  return match ? { rule, keyword: match.keyword, value: match.value } : null;
}

// Enable tag filtering only when deep filtering and tag rules are both configured.
function hasVideoTagFilter(keywords) {
  return arg.deepFilter && keywords.videoTagKeywords.length > 0;
}

// Check whether any title, creator, uid, category, duration, vertical, or tag rule is active.
function hasAnyFilterRule(keywords) {
  return keywords.titleKeywords.length > 0 ||
    keywords.blockedUps.length > 0 ||
    keywords.blockedUids.length > 0 ||
    keywords.blockedTids.length > 0 ||
    keywords.blockedCategories.length > 0 ||
    keywords.minVideoDuration > 0 ||
    keywords.maxVideoDuration > 0 ||
    keywords.cleanVerticalVideos ||
    hasVideoTagFilter(keywords);
}

// Parse the response body as JSON.
function parseResponseJson() {
  return JSON.parse(getResponseBodyText());
}

// Build common filter statistics for structured logging.
function filterSummary(page, kept, removed, keywords) {
  return {
    page,
    kept,
    removed,
    titleBlockKeywords: keywords.displayTitleKeywords,
    blockedUps: keywords.displayBlockedUps,
    blockedUids: keywords.displayBlockedUids,
    blockedTids: keywords.displayBlockedTids,
    blockedCategories: keywords.displayBlockedCategories,
    minVideoDuration: keywords.minVideoDuration,
    maxVideoDuration: keywords.maxVideoDuration,
    cleanVerticalVideos: keywords.cleanVerticalVideos,
    deepFilter: arg.deepFilter,
    videoTagKeywords: keywords.displayVideoTagKeywords,
  };
}

// Create a normalized filter row containing titles, creators, aid, inline tags,
// and the structured fields used by uid, duration, and category rules.
function createFilterRow({
  item = null,
  titles = [],
  upNames = [],
  aid = "",
  inlineTags = [],
  upIds = [],
  duration = null,
  categoryIds = [],
  categoryNames = [],
}) {
  return {
    item,
    titles,
    upNames,
    aid: String(aid || ""),
    inlineTags,
    upIds: stringList(upIds),
    duration,
    categoryIds: stringList(categoryIds),
    categoryNames: stringList(categoryNames),
  };
}

// Convert a matched filter row into a notification and log item.
function matchedFilterItem(row) {
  return {
    title: firstNonEmpty(row.titles),
    up: firstNonEmpty(row.upNames),
    aid: row.aid,
    rule: row.match?.rule,
    keyword: row.match?.keyword,
    matchedValue: row.match?.value,
  };
}

// Match title keywords first and exact creator names second.
function findTextMatch(titles, upNames, keywords) {
  const titleMatch = findContainsMatch(titles, keywords.titleKeywords, keywords.displayTitleKeywords);
  if (titleMatch) {
    return { rule: "titleContains", keyword: titleMatch.keyword, value: titleMatch.value };
  }

  const upMatch = findExactMatch(upNames, keywords.blockedUps, keywords.displayBlockedUps);
  if (upMatch) {
    return { rule: "upExact", keyword: upMatch.keyword, value: upMatch.value };
  }

  return null;
}

// Return the first matching video-tag regex rule.
function findTagMatch(tags, keywords) {
  if (!hasVideoTagFilter(keywords)) return null;
  const tagMatch = findRegexMatch(
    tags || [],
    keywords.videoTagRegexes
  );
  return tagMatch ? { rule: "tagRegex", keyword: tagMatch.keyword, value: tagMatch.value } : null;
}

// Detect a vertical or Story-mode video card from goto, uri, and player flags.
function isVerticalVideoCard(item) {
  if (!item) return false;
  const goto = String(item.goto || item.card_goto || "");
  if (goto === "vertical_av") return true;
  if (/^bilibili:\/\/story\//i.test(String(item.uri || ""))) return true;
  return item.player_args && item.player_args.is_story === 1;
}

// Find the first configured UID exactly matching one of the row's creator ids.
function findUpIdMatch(upIds, keywords) {
  if (!keywords.blockedUids.length) return null;
  for (const value of upIds) {
    const text = String(value || "").trim();
    if (!text) continue;
    if (keywords.blockedUids.includes(text)) {
      return { rule: "upIdExact", keyword: text, value: text };
    }
  }
  return null;
}

// Format a duration value for notifications and logs.
function formatDuration(value) {
  const seconds = Math.round(Number(value) || 0);
  if (seconds <= 0) return "0 秒";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours) return `${hours} 小时 ${minutes} 分`;
  if (minutes) return `${minutes} 分 ${rest} 秒`;
  return `${rest} 秒`;
}

// Match a numeric duration against configured minimum and maximum bounds.
function findDurationMatch(duration, keywords) {
  const min = keywords.minVideoDuration;
  const max = keywords.maxVideoDuration;
  if ((!min && !max) || duration === null || duration === undefined || duration === "") return null;
  const seconds = Number(duration);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  if (min && seconds < min) {
    return { rule: "durationMin", keyword: String(min), value: formatDuration(seconds) };
  }
  if (max && seconds > max) {
    return { rule: "durationMax", keyword: String(max), value: formatDuration(seconds) };
  }
  return null;
}

// Find the first case-insensitive exact category (name) match.
function findCategoryNameMatch(categoryNames, keywords) {
  if (!keywords.blockedCategories.length) return null;
  for (const value of categoryNames) {
    const text = String(value || "").trim().toLowerCase();
    if (!text) continue;
    if (keywords.blockedCategories.includes(text)) {
      return { rule: "categoryName", keyword: value, value: String(value) };
    }
  }
  return null;
}

// Find the first configured TID exactly matching one of the row's category ids.
function findCategoryIdMatch(categoryIds, keywords) {
  if (!keywords.blockedTids.length) return null;
  for (const value of categoryIds) {
    const text = String(value || "").trim();
    if (!text) continue;
    if (keywords.blockedTids.includes(text)) {
      return { rule: "categoryId", keyword: text, value: text };
    }
  }
  return null;
}

// Match local fields in fixed priority order: vertical, uid, title, up, duration, tid, category.
function findFilterMatch(row, keywords) {
  if (keywords.cleanVerticalVideos && isVerticalVideoCard(row.item)) {
    return { rule: "verticalVideo", keyword: "竖屏/Story", value: firstNonEmpty(row.titles) };
  }

  const upIdMatch = findUpIdMatch(row.upIds, keywords);
  if (upIdMatch) return upIdMatch;

  const titleMatch = findContainsMatch(row.titles, keywords.titleKeywords, keywords.displayTitleKeywords);
  if (titleMatch) {
    return { rule: "titleContains", keyword: titleMatch.keyword, value: titleMatch.value };
  }

  const upMatch = findExactMatch(row.upNames, keywords.blockedUps, keywords.displayBlockedUps);
  if (upMatch) {
    return { rule: "upExact", keyword: upMatch.keyword, value: upMatch.value };
  }

  const durationMatch = findDurationMatch(row.duration, keywords);
  if (durationMatch) return durationMatch;

  const categoryIdMatch = findCategoryIdMatch(row.categoryIds, keywords);
  if (categoryIdMatch) return categoryIdMatch;

  return findCategoryNameMatch(row.categoryNames, keywords);
}

// Populate row matches with local rules first, then tag rules for unmatched rows.
async function applyFilterMatches(rows, keywords) {
  for (const row of rows) {
    row.match = findFilterMatch(row, keywords);
  }
  await applyTagMatches(rows, keywords);
}

// Process items with a fixed concurrency limit and queue the remainder.
async function mapLimited(items, limit, worker) {
  const concurrency = Math.max(1, Math.min(Number(limit) || 1, items.length || 1));
  let index = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  }));
}

// Match tags for remaining rows using inline data, cache entries, then remote lookups.
async function applyTagMatches(rows, keywords) {
  if (!hasVideoTagFilter(keywords)) return;

  const needsRemoteTags = [];
  for (const row of rows) {
    if (row.match) continue;

    const inlineTagMatch = findTagMatch(row.inlineTags || [], keywords);
    if (inlineTagMatch) {
      row.match = inlineTagMatch;
      continue;
    }

    const cachedTags = getCachedTags(row.aid);
    // Inline tags were already checked, so avoid allocating a merged array.
    const cachedTagMatch = findTagMatch(cachedTags, keywords);
    if (cachedTagMatch) {
      row.match = cachedTagMatch;
      continue;
    }

    if (row.aid) needsRemoteTags.push(row);
  }

  await mapLimited(needsRemoteTags, TAG_FETCH_CONCURRENCY_LIMIT, async (row) => {
    const tags = await ensureTagsForAid(row.aid, { deferCacheWrite: true });
    const tagMatch = findTagMatch(tags, keywords);
    if (tagMatch) row.match = tagMatch;
  });
  // Prune and persist once after a batch that may fetch dozens of tag sets.
  flushTagCache();
}

// Find a case-insensitive substring match in candidate values.
function findContainsMatch(values, normalizedKeywords, displayKeywords) {
  if (!normalizedKeywords.length) return null;
  for (const value of values) {
    const text = String(value).toLowerCase();
    for (let i = 0; i < normalizedKeywords.length; i += 1) {
      if (text.includes(normalizedKeywords[i])) {
        return { keyword: displayKeywords[i] || normalizedKeywords[i], value: String(value) };
      }
    }
  }
  return null;
}

// Find a case-insensitive exact match in candidate values.
function findExactMatch(values, normalizedKeywords, displayKeywords) {
  if (!normalizedKeywords.length) return null;
  for (const value of values) {
    const text = normalizeUpName(String(value).toLowerCase());
    for (let i = 0; i < normalizedKeywords.length; i += 1) {
      if (text === normalizedKeywords[i]) {
        return { keyword: displayKeywords[i] || normalizedKeywords[i], value: String(value) };
      }
    }
  }
  return null;
}

// Find the first regular-expression match in candidate values.
function findRegexMatch(values, regexRules) {
  if (!regexRules.length) return null;
  for (const value of values) {
    const text = String(value || "");
    for (let i = 0; i < regexRules.length; i += 1) {
      const rule = regexRules[i];
      rule.regex.lastIndex = 0;
      if (rule.regex.test(text)) {
        return { keyword: rule.pattern, value: text };
      }
    }
  }
  return null;
}

// Return the first non-empty string.
function firstNonEmpty(values) {
  return values.find((value) => String(value || "").trim()) || "";
}

// Trim, deduplicate, and remove empty strings from a list.
function uniqueStrings(values) {
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const text = String(value || "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

// Parse a non-negative integer; invalid, negative, and zero values become 0.
function parseNonNegativeInteger(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

// Normalize UID/TID lists: keep digit-only entries, warn about anything else.
function normalizeIdList(values) {
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const text = String(value).trim();
    if (!text || seen.has(text)) continue;
    if (!/^\d+$/.test(text)) {
      log("warn", "ignoring non-numeric id", text);
      continue;
    }
    seen.add(text);
    result.push(text);
  }
  return result;
}

// Normalize a scalar or array of scalar values into a non-empty string list.
function stringList(values) {
  const list = Array.isArray(values) ? values : [values];
  const result = [];
  for (const value of list) {
    const text = String(value ?? "").trim();
    if (!text) continue;
    result.push(text);
  }
  return result;
}
