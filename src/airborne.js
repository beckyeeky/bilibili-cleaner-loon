// Version-adaptive 9-category SponsorBlock engine (shared cache, pure-response gRPC).
const CATS = [
  'sponsor',
  'intro',
  'outro',
  'preview',
  'selfpromo',
  'interaction',
  'filler',
  'padding',
  'music_offtopic',
];

const CAT_LABELS = {
  sponsor: '赞助广告',
  intro: '片头',
  outro: '片尾',
  preview: '预告回顾',
  selfpromo: '自我推广',
  interaction: '三连提醒',
  filler: '离题闲聊',
  padding: '黑屏填充',
  music_offtopic: '非音乐部分',
};

const AIRBORNE_CACHE_KEY = 'BiliSolo.airborne.v2.cache';
const DEFAULT_API_HOST = 'bsb.prts.cc';
const MAX_CHAPTER_INTERVALS = 128;

const MODULES = {
  'ff79681ff70ee124279e642e9bf03e07': 'd13207cab74487d06c6383c92f80f355', // universal 3.13.4
  '45b564f5ba1fdd3746406937059addd8': 'e5a968f1a5055bbe5c12e67b100a6dcb', // universal/hd 3.8.20
  'c29bd8f2b64a8f57f49c3622c0f763db': 'ecca73e42e160074e0caf4b3ddb54a52', // universal 3.6.4
  'c218977c14e5dfdafd51edf3ae49ed02': 'f993a054969a4f6ae6b20a65f1292e47', // hd 3.8.7
  '8232ffb6ee43b687b5fe5add5b3e97de': 'feaca416bbc1174b8e935cf87ff8f0b5', // hd 3.6.3
  '325e7073ffc6fb5263682fecdcd1058f': '932002070dc1b51241198a074d2279fc', // hd 2.7.4
  '3a14beddd23328eaddfe9f0eb048d713': '8c3feda2e92bf60e8a7aeade1a231586', // inter 2.7.3
};

const MODULE_BASE = 'https://raw.githubusercontent.com/kokoryh/chronos/2c6db32a9f01146334ab86be7b6c473b7b137b08/';

const FLAVORS = {
  universal: 'd13207cab74487d06c6383c92f80f355',
  hd: 'e5a968f1a5055bbe5c12e67b100a6dcb',
  inter: '8c3feda2e92bf60e8a7aeade1a231586',
};

function airborneConfig(a) {
  a = a && typeof a === 'object' ? a : {};
  const num = (k, d, min, max) => {
    const raw = a[k];
    if (raw === undefined || raw === null || raw === '') return d;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  let apiHost = DEFAULT_API_HOST;
  if (typeof a.apiHost === 'string') {
    const trimmed = a.apiHost.trim().toLowerCase();
    if (/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(trimmed) && !trimmed.includes('..')) {
      apiHost = trimmed;
    }
  }
  const defaultOnCats = new Set(['sponsor', 'intro', 'outro', 'selfpromo']);
  return {
    module: ['auto', 'universal', 'hd', 'inter'].includes(a.module) ? a.module : 'auto',
    enabled: a.airborne === true || a.airborne === 'true',
    chapters: a.chapters !== false && a.chapters !== 'false',
    airborneDanmaku: a.airborneDanmaku !== false && a.airborneDanmaku !== 'false',
    categories: CATS.filter(k =>
      a[k] === true || a[k] === 'true' || (a[k] === undefined && defaultOnCats.has(k))
    ),
    min: num('minDuration', 3, 0, 3600),
    offset: num('offset', 2, -10, 10),
    ttl: num('cacheTTL', 3600, 60, 86400) * 1000,
    capacity: Math.floor(num('cacheCapacity', 64, 1, 256)),
    apiHost,
  };
}

function formatTime(sec) {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = v => String(v).padStart(2, '0');
  return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}

function segmentLabel(cats) {
  const list = Array.isArray(cats) ? cats : [];
  if (!list.length) return '空降';
  return list.map(k => CAT_LABELS[k] || k).join('/');
}

function normalizeRich(rows, cid, c) {
  if (!Array.isArray(rows) || rows.length > 10000) throw Error('segments shape');
  let cidDuration = 0;
  let anyDuration = 0;
  const raw = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const dur = Number(r.videoDuration);
    const sameCid = String(r.cid) === String(cid);
    if (Number.isFinite(dur) && dur > 0 && dur <= 2147483) {
      if (sameCid && dur > cidDuration) cidDuration = dur;
      if (dur > anyDuration) anyDuration = dur;
    }
    if (
      !sameCid ||
      !c.categories.includes(r.category) ||
      r.actionType !== 'skip' ||
      !Array.isArray(r.segment) ||
      r.segment.length !== 2
    ) {
      continue;
    }
    const s = r.segment[0];
    const e = r.segment[1];
    if (
      typeof s !== 'number' ||
      typeof e !== 'number' ||
      !Number.isFinite(s) ||
      !Number.isFinite(e) ||
      s < 0 ||
      e <= s ||
      e > 2147483 ||
      e - s < c.min
    ) {
      continue;
    }
    raw.push({ start: s, end: e, cat: r.category });
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const r of raw) {
    const lastItem = merged[merged.length - 1];
    if (lastItem && r.start <= lastItem.end) {
      if (r.end > lastItem.end) lastItem.end = r.end;
      if (!lastItem.cats.includes(r.cat)) lastItem.cats.push(r.cat);
    } else {
      merged.push({ start: r.start, end: r.end, cats: [r.cat] });
    }
  }
  for (const seg of merged) {
    seg.cats.sort((a, b) => CATS.indexOf(a) - CATS.indexOf(b));
  }
  return {
    segments: merged,
    videoDuration: cidDuration > 0 ? cidDuration : anyDuration,
  };
}

function cacheLoad(store, now, c) {
  try {
    if (!store || typeof store.read !== 'function') return [];
    const v = JSON.parse(store.read(AIRBORNE_CACHE_KEY) || '{}');
    if (v.v !== 2 || !Array.isArray(v.entries)) return [];
    return v.entries
      .filter(
        e =>
          e &&
          typeof e.k === 'string' &&
          Number.isFinite(e.t) &&
          e.t <= now &&
          now - e.t < c.ttl &&
          Array.isArray(e.rows)
      )
      .sort((a, b) => a.t - b.t)
      .slice(-c.capacity);
  } catch (_) {
    return [];
  }
}

function cacheSave(store, entries) {
  try {
    if (!store || typeof store.write !== 'function') return;
    let list = entries.slice();
    let data = JSON.stringify({ v: 2, entries: list });
    while (data.length > 2 * 1024 * 1024 && list.length) {
      list = list.slice(1);
      data = JSON.stringify({ v: 2, entries: list });
    }
    store.write(data, AIRBORNE_CACHE_KEY);
  } catch (_) {}
}

function danmakuElem(s, e, cid, content) {
  const id = 900000000 + Math.floor(s);
  const text = typeof content === 'string' && content.length ? content : '空指部已就位';
  return join([
    f(1, id),
    f(2, s),
    f(3, 5),
    f(4, 50),
    f(5, 16777215),
    f(6, '1948dd5d'),
    f(7, text),
    f(8, 1735660800),
    f(9, 11),
    f(10, 'airborne:' + e),
    f(12, String(id)),
    f(13, 1310724),
    f(25, 1),
    f(26, BigInt(cid)),
    f(27, 1),
  ]);
}

function injectDanmaku(payload, items, cid) {
  const fs = fields(payload);
  const actions = new Set();
  for (const x of fs) {
    if (x.no === 1 && x.w === 2) {
      for (const e of fields(x.v)) {
        if (e.no === 10 && e.w === 2) actions.add(utf8Decode(e.v));
      }
    }
  }
  const additions = [];
  for (const item of items) {
    const startMs = Array.isArray(item) ? item[0] : item.startMs;
    const endMs = Array.isArray(item) ? item[1] : item.endMs;
    const content = Array.isArray(item) ? '空指部已就位' : item.content;
    const actionKey = 'airborne:' + endMs;
    if (actions.has(actionKey)) continue;
    actions.add(actionKey);
    additions.push(f(1, danmakuElem(startMs, endMs, cid, content)));
  }
  if (!additions.length) return payload;
  return join([payload, ...additions]);
}

function parseNativePoint(raw) {
  const pfs = fields(raw);
  let type = 2;
  let from = 0n;
  let to = 0n;
  let content = '';
  let cover = null;
  const extra = [];
  for (const x of pfs) {
    if (x.no === 1 && x.w === 0) type = Number(x.v);
    else if (x.no === 2 && x.w === 0) from = x.v;
    else if (x.no === 3 && x.w === 0) to = x.v;
    else if (x.no === 4 && x.w === 2) content = x.v;
    else if (x.no === 5 && x.w === 2) cover = x.v;
    else if (![1, 2, 3, 4, 5].includes(x.no)) extra.push(x.raw);
    else return null;
  }
  const fromNum = Number(from);
  const toNum = Number(to);
  if (!Number.isSafeInteger(fromNum) || !Number.isSafeInteger(toNum) || fromNum < 0 || toNum <= fromNum) {
    return null;
  }
  return { type, from: fromNum, to: toNum, content, cover, extra };
}

function encodeVideoPoint(pt) {
  const parts = [f(1, pt.type), f(2, pt.from), f(3, pt.to)];
  if (pt.kind === 'synth') {
    parts.push(f(4, pt.title));
  } else {
    if (pt.content && pt.content.length) parts.push(f(4, pt.content));
    if (pt.cover && pt.cover.length) parts.push(f(5, pt.cover));
    for (const raw of pt.extra) parts.push(raw);
  }
  return join(parts);
}

function injectChapters(payload, isUnite, segments, videoDuration) {
  if (!Array.isArray(segments) || !segments.length) return null;
  const fs = fields(payload);
  let guideField = null;
  let guideFs = null;
  let vpField = null;
  let vpFs;
  const pointNo = isUnite ? 1 : 4;
  const permNo = isUnite ? 3 : 6;

  if (isUnite) {
    const gs = fs.filter(x => x.no === 1);
    if (gs.length > 1) return null;
    if (gs.length === 1) {
      if (gs[0].w !== 2) return null;
      guideField = gs[0];
      guideFs = fields(guideField.v);
    } else {
      guideFs = [];
    }
    const vps = guideFs.filter(x => x.no === 2);
    if (vps.length > 1) return null;
    if (vps.length === 1) {
      if (vps[0].w !== 2) return null;
      vpField = vps[0];
      vpFs = fields(vpField.v);
    } else {
      vpFs = [];
    }
  } else {
    vpFs = fs;
  }

  const perms = vpFs.filter(x => x.no === permNo);
  if (perms.length > 1 || (perms.length === 1 && perms[0].w !== 0)) return null;

  const native = [];
  for (const x of vpFs) {
    if (x.no !== pointNo) continue;
    if (x.w !== 2) return null;
    const pt = parseNativePoint(x.v);
    if (!pt) return null;
    if (native.length && pt.from < native[native.length - 1].to) return null;
    native.push(pt);
  }

  const durNum = Number(videoDuration);
  const totalSec =
    Number.isFinite(durNum) && durNum >= 1
      ? Math.floor(durNum)
      : native.length
        ? native[native.length - 1].to
        : 0;
  if (!Number.isSafeInteger(totalSec) || totalSec < 1) return null;

  const rawSkips = [];
  for (const seg of segments) {
    const from = Math.max(0, Math.min(totalSec, Math.floor(seg.start)));
    const to = Math.max(0, Math.min(totalSec, Math.ceil(seg.end)));
    if (from >= to) continue;
    rawSkips.push({ from, to, cats: Array.isArray(seg.cats) ? seg.cats.slice() : ['sponsor'] });
  }
  if (!rawSkips.length) return null;
  rawSkips.sort((a, b) => a.from - b.from || a.to - b.to);

  const skips = [];
  for (const s of rawSkips) {
    const lastItem = skips[skips.length - 1];
    if (lastItem && s.from <= lastItem.to) {
      if (s.to > lastItem.to) lastItem.to = s.to;
      for (const cat of s.cats) {
        if (!lastItem.cats.includes(cat)) lastItem.cats.push(cat);
      }
    } else {
      skips.push({ from: s.from, to: s.to, cats: s.cats });
    }
  }
  for (const s of skips) {
    s.cats.sort((a, b) => CATS.indexOf(a) - CATS.indexOf(b));
    s.label = segmentLabel(s.cats);
  }

  const boundSet = new Set([0, totalSec]);
  for (const pt of native) {
    if (pt.from <= totalSec) boundSet.add(pt.from);
    if (pt.to <= totalSec) boundSet.add(pt.to);
  }
  for (const s of skips) {
    boundSet.add(s.from);
    boundSet.add(s.to);
  }
  const bounds = Array.from(boundSet).sort((a, b) => a - b);
  if (bounds.length - 1 > MAX_CHAPTER_INTERVALS) return null;

  const outPoints = [];
  let ni = 0;
  let si = 0;
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    if (a >= b) continue;
    while (ni < native.length && native[ni].to <= a) ni++;
    while (si < skips.length && skips[si].to <= a) si++;
    const skip = si < skips.length && skips[si].from <= a && skips[si].to >= b ? skips[si] : null;
    const nat = ni < native.length && native[ni].from <= a && native[ni].to >= b ? native[ni] : null;

    if (skip) {
      const prev = outPoints[outPoints.length - 1];
      if (prev && prev.kind === 'synth' && prev.title === skip.label && prev.to === a) {
        prev.to = b;
      } else {
        outPoints.push({ kind: 'synth', type: 2, from: a, to: b, title: skip.label });
      }
    } else if (nat) {
      outPoints.push({
        kind: 'native',
        type: nat.type,
        from: a,
        to: b,
        content: nat.content,
        cover: nat.cover,
        extra: nat.extra,
      });
    } else {
      const prev = outPoints[outPoints.length - 1];
      if (prev && prev.kind === 'synth' && prev.title === '正片' && prev.to === a) {
        prev.to = b;
      } else {
        outPoints.push({ kind: 'synth', type: 2, from: a, to: b, title: '正片' });
      }
    }
  }
  if (!outPoints.length) return null;

  const keptVp = vpFs.filter(x => x.no !== pointNo && x.no !== permNo).map(x => x.raw);
  const newVpParts = [
    ...keptVp,
    ...outPoints.map(pt => f(pointNo, encodeVideoPoint(pt))),
    f(permNo, 1),
  ];

  if (isUnite) {
    const newVpBytes = join(newVpParts);
    const nextGuideParts = vpField
      ? guideFs.map(x => (x === vpField ? f(2, newVpBytes) : x.raw))
      : [...guideFs.map(x => x.raw), f(2, newVpBytes)];
    const newGuideBytes = join(nextGuideParts);
    return guideField
      ? join(fs.map(x => (x === guideField ? f(1, newGuideBytes) : x.raw)))
      : join([f(1, newGuideBytes), ...fs.map(x => x.raw)]);
  }
  return join(newVpParts);
}

function chronos(payload, c, headers, emit) {
  const client = parseClient(headers);
  if (client.signedChronos) {
    emit('chronos-signed-skip');
    return null;
  }
  const fs = fields(payload);
  const cs = fs.filter(x => x.no === 2);
  if (!cs.length) {
    emit('no-chronos');
    return null;
  }
  if (cs.length !== 1 || cs[0].w !== 2) throw Error('chronos shape');
  const inner = fields(cs[0].v);
  let md5 = utf8Decode(one(inner, 1, 2));
  one(inner, 2, 2);
  if (!/^[a-f0-9]{32}$/i.test(md5)) throw Error('md5 shape');
  md5 = md5.toLowerCase();
  if (Object.values(MODULES).includes(md5)) {
    emit('module-already-patched');
    return null;
  }
  let next;
  if (c.module !== 'auto') {
    next = FLAVORS[c.module];
    emit('module-forced-' + c.module);
  } else if (MODULES[md5]) {
    next = MODULES[md5];
    emit('module-known');
  } else {
    emit('module-unknown-md5');
    return null;
  }
  if (!next) throw Error('module selection');
  const replacement = join([
    f(1, next),
    f(2, MODULE_BASE + next + '.zip'),
    ...inner.filter(x => ![1, 2, 3].includes(x.no)).map(x => x.raw),
  ]);
  emit('module-replaced');
  return join(fs.map(x => (x === cs[0] ? f(2, replacement) : x.raw)));
}

function fetchHTTP(env, method, opts) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const clearTimer = () => {
      try {
        if (timer !== null && env && typeof env.clearTimeout === 'function') {
          env.clearTimeout(timer);
        }
      } catch (_) {}
      timer = null;
    };
    timer = env.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(Error('timeout'));
      }
    }, 3000);
    try {
      env.$httpClient[method](
        Object.assign({ timeout: 2500, 'auto-cookie': false }, opts),
        (error, response, body) => {
          if (settled) return;
          settled = true;
          clearTimer();
          if (error) reject(Error('network'));
          else resolve({ response: response || {}, body });
        }
      );
    } catch (_) {
      if (!settled) {
        settled = true;
        clearTimer();
        reject(Error('network'));
      }
    }
  });
}

function querySegments(env, video, cid, c, stage, isFinished) {
  const now = Date.now();
  const entries = cacheLoad(env.$persistentStore, now, c);
  const key = c.apiHost + '|' + video + '|' + cid + '|' + c.categories.join(',');
  const hit = entries.find(e => e.k === key);
  if (hit) {
    stage('cache-hit');
    return Promise.resolve({ rows: hit.rows });
  }
  stage('cache-miss');
  const queryStart = Date.now();
  stage('query-start');
  const url =
    'https://' +
    c.apiHost +
    '/api/skipSegments?videoID=' +
    encodeURIComponent(video) +
    '&cid=' +
    encodeURIComponent(String(cid)) +
    '&categories=' +
    encodeURIComponent(JSON.stringify(c.categories));
  return fetchHTTP(env, 'get', {
    url,
    alpn: 'h2',
    headers: {
      accept: 'application/json',
      origin: 'https://github.com/beckyeeky/bilibili-cleaner-loon',
      'x-ext-version': '2.0.0-alpha.1',
    },
  })
    .then(r => {
      const status = Number(r.response.status);
      stage('query-end', { ms: Date.now() - queryStart, http: status });
      let rows;
      if (status === 404) {
        rows = [];
      } else if (status === 200) {
        if (typeof r.body !== 'string' || r.body.length > 1024 * 1024) {
          throw Error('JSON size');
        }
        rows = JSON.parse(r.body);
        normalizeRich(rows, cid, c);
      } else {
        throw Error('query status');
      }
      if (!isFinished()) {
        const nextEntries = entries.filter(e => e.k !== key);
        nextEntries.push({ k: key, t: now, rows });
        cacheSave(env.$persistentStore, nextEntries.slice(-c.capacity));
      }
      return { rows };
    })
    .catch(() => {
      stage('query-error', { ms: Date.now() - queryStart });
      return { failed: true };
    });
}

function buildDanmakuItems(segments, client, c, begin, end, progress) {
  const items = [];
  for (const seg of segments) {
    let startMs;
    const endMs = Math.round(seg.end * 1000);
    let content;
    if (client.autoSkip) {
      startMs = Math.round(Math.max(0, seg.start + c.offset) * 1000);
      if (startMs >= endMs) continue;
      content = '空指部已就位';
    } else {
      const rawStartMs = Math.round(seg.start * 1000);
      startMs = rawStartMs < 500 && endMs >= 1500 ? 500 : rawStartMs;
      if (startMs >= endMs) continue;
      content = '空降 ' + formatTime(seg.end) + ' · ' + segmentLabel(seg.cats);
    }
    if (startMs >= begin && startMs < end && endMs > progress) {
      items.push({ startMs, endMs, content });
    }
  }
  return items;
}
