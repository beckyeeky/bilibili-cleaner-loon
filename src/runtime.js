// Unified pure-response runtime dispatcher for BiliSolo v2.
function parseArgs(raw) {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (_) {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? raw : {};
}

function plainJSON(body, path, cfg) {
  if (typeof body !== 'string' || body.length > 2500000) return null;
  // Protect large integer IDs (e.g. aid/mid/cid) from IEEE-754 rounding in JSON.parse.
  const prefix = '__BiliSolo_n_';
  if (body.includes(prefix) || /\\u00(?:5[fF]|42)/.test(body)) return null;
  const numbers = [];
  const protectedBody = body.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, t => {
    if (t[0] === '"' || t.length < 16) return t;
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t)) throw Error('number format');
    numbers.push(t);
    return '"' + prefix + (numbers.length - 1) + '"';
  });
  const obj = JSON.parse(protectedBody);
  if (!obj || typeof obj !== 'object' || !cleanPage(path, obj, cfg)) return null;
  return JSON.stringify(obj).replace(/"__BiliSolo_n_(\d+)"/g, (_, n) => {
    if (!Object.prototype.hasOwnProperty.call(numbers, n)) throw Error('id');
    return numbers[n];
  });
}

const JSON_PATHS = {
  'app.bilibili.com/x/v2/splash/show': 'GET',
  'app.bilibili.com/x/v2/splash/event/list2': 'GET',
  'app.bilibili.com/x/v2/splash/list': 'GET',
  'app.bilibili.com/x/v2/feed/index': 'GET',
  'app.bilibili.com/x/v2/feed/index/story': 'GET',
  'app.bilibili.com/x/resource/show/tab/v2': 'GET',
  'app.bilibili.com/x/v2/account/mine': 'GET',
  'app.bilibili.com/x/v2/account/mine/ipad': 'GET',
  'app.bilibili.com/x/resource/show/skin': 'GET',
  'app.bilibili.com/x/v2/search/square': 'GET',
  'api.live.bilibili.com/xlive/app-interface/v2/index/feed': 'GET',
  'api.live.bilibili.com/xlive/app-room/v1/index/getInfoByRoom': 'GET',
  'api.live.bilibili.com/xlive/app-room/v1/index/getInfoByUser': 'GET',
  'api.live.bilibili.com/xlive/e-commerce-interface/v1/ecommerce-user/get_shopping_info': 'GET',
  'api.bilibili.com/pgc/page/channel': 'GET',
  'api.bilibili.com/ogv/page/v2/bangumi': 'GET',
  'api.bilibili.com/ogv/page/v2/cinema': 'GET',
};

const GRPC_HOSTS = new Set(['grpc.biliapi.net', 'app.bilibili.com']);
const PROTO_PATHS = new Set([
  '/bilibili.app.show.v1.Popular/Index',
  '/bilibili.app.dynamic.v2.Dynamic/DynAll',
  '/bilibili.polymer.app.search.v1.Search/SearchAll',
  '/bilibili.app.viewunite.v1.View/View',
  '/bilibili.app.viewunite.v1.View/RelatesFeed',
  '/bilibili.app.viewunite.v1.View/AIRelateAsync',
  '/bilibili.app.view.v1.View/View',
  '/bilibili.app.view.v1.View/RelatesFeed',
  '/bilibili.community.service.dm.v1.DM/DmView',
  '/bilibili.app.interface.v1.Teenagers/ModeStatus',
  '/bilibili.app.viewunite.v1.View/PlayPause',
  '/bilibili.app.viewunite.v1.View/ViewEndPage',
  '/bilibili.app.view.v1.View/TFInfo',
  '/bilibili.app.interface.v1.Search/DefaultWords',
  '/bilibili.main.community.reply.v1.Reply/MainList',
]);

async function run(env) {
  let finished = false;
  const started = Date.now();
  const cfg = parseArgs(env && env.$argument);
  const diag = cfg.diagnostics === true || cfg.diagnostics === 'true';
  const done = o => {
    if (!finished) {
      finished = true;
      if (diag && env && env.console && typeof env.console.log === 'function') {
        env.console.log('[BiliSolo] total ms=' + Math.max(0, Date.now() - started));
      }
      env.$done(o || {});
    }
  };
  const watchdog = env.setTimeout(() => done({}), 8500);
  const stage = (event, info = {}) => {
    if (!finished && diag && env && env.console && typeof env.console.log === 'function') {
      let text = '[BiliSolo] ' + event;
      for (const k of ['ms', 'http', 'filter', 'count']) {
        if (Number.isFinite(info[k])) text += ' ' + k + '=' + Math.max(0, Math.floor(info[k]));
      }
      env.console.log(text);
    }
  };

  try {
    // Pure response architecture: never proxy gRPC requests.
    if (!env || !env.$response || !env.$request) return done({});
    const req = env.$request;
    const res = env.$response;
    if (typeof req.url !== 'string') return done({});

    const m = /^https:\/\/([a-z0-9.-]+)(\/[a-zA-Z0-9_./-]+)(?:\?[^#\s]*)?$/.exec(req.url);
    if (!m) return done({});
    const host = m[1].toLowerCase();
    const path = m[2];

    // Strict official client isolation on every route (PiliNara & unknown apps pass untouched).
    const client = parseClient(req.headers);
    if (!client.official) {
      stage('client-ignored');
      return done({});
    }

    const status = Number(res.status !== undefined ? res.status : res.statusCode);
    if (status !== 200) return done({});

    // JSON page routes (Loon auto-decompresses string bodies even when content-encoding: gzip remains)
    const jsonMethod = JSON_PATHS[host + path];
    if (jsonMethod) {
      if (req.method !== jsonMethod) return done({});
      const mime = header(res.headers, 'content-type');
      if (mime && !/^application\/(?:[\w.+-]+\+)?json(?:;|$)/.test(mime)) return done({});
      const nextBody = plainJSON(res.body, path, cfg);
      if (nextBody === null) return done({});
      stage('json-cleaned');
      return done({ body: nextBody });
    }

    // Binary gRPC routes must not be HTTP content-encoded and require valid grpc-status
    const enc = header(res.headers, 'content-encoding');
    if (enc && enc !== 'identity') return done({});
    if (!GRPC_HOSTS.has(host) || req.method !== 'POST') return done({});
    if (!grpcStatusOK(res.headers) || !grpcStatusOK(res.h2_trailers)) return done({});

    const unzip =
      env.$utils && typeof env.$utils.ungzip === 'function' ? b => env.$utils.ungzip(b) : null;
    const finishGrpc = outPayload => {
      const result = {
        body: frame(outPayload),
        headers: cleanHeaders(res.headers),
      };
      if (res.h2_trailers !== undefined) result.h2_trailers = res.h2_trailers;
      return done(result);
    };

    // Standard protobuf purification routes
    if (PROTO_PATHS.has(path)) {
      const ps = frames(res.body, header(res.headers, 'grpc-encoding'), unzip);
      if (ps.length !== 1) return done({});
      const out = cleanProto(path, ps[0], cfg);
      if (out === null) return done({});
      stage('proto-cleaned');
      return finishGrpc(out);
    }

    // Airborne v2: ViewProgress
    const vpMatch = /^\/bilibili\.app\.(view|viewunite)\.v1\.View\/ViewProgress$/.exec(path);
    if (vpMatch) {
      const ac = airborneConfig(cfg);
      if (!ac.enabled) return done({});
      stage('vp-matched');
      const isUnite = vpMatch[1] === 'viewunite';
      const ps = frames(res.body, header(res.headers, 'grpc-encoding'), unzip);
      if (ps.length !== 1) return done({});
      let payload = ps[0];
      let changed = false;

      if (!client.signedChronos) {
        const next = chronos(payload, ac, req.headers, event => stage(event));
        if (next) {
          payload = next;
          changed = true;
        }
      } else {
        stage('chronos-signed-skip');
      }

      if (ac.chapters && ac.categories.length && req.body) {
        try {
          const reqPs = frames(req.body, header(req.headers, 'grpc-encoding'), unzip);
          if (reqPs.length === 1) {
            const rfs = fields(reqPs[0]);
            const aid = one(rfs, 1, 0);
            const cid = one(rfs, 2, 0);
            if (aid > 0n && aid < 1n << 51n && cid > 0n) {
              const q = await querySegments(env, bv(aid), cid, ac, stage, () => finished);
              if (finished) return;
              if (!q.failed) {
                const rich = normalizeRich(q.rows, cid, ac);
                if (rich.segments.length) {
                  const chOut = injectChapters(payload, isUnite, rich.segments, rich.videoDuration);
                  if (chOut) {
                    payload = chOut;
                    changed = true;
                    stage('chapters-injected', { count: rich.segments.length });
                  }
                }
              }
            }
          }
        } catch (_) {
          stage('chapters-error');
        }
      }

      return changed ? finishGrpc(payload) : done({});
    }

    // Airborne v2: DmSegMobile
    if (path === '/bilibili.community.service.dm.v1.DM/DmSegMobile') {
      const ac = airborneConfig(cfg);
      if (!ac.enabled || !ac.airborneDanmaku || !ac.categories.length || !req.body) return done({});
      stage('dm-matched');

      const reqPs = frames(req.body, header(req.headers, 'grpc-encoding'), unzip);
      if (reqPs.length !== 1) return done({});
      const rfs = fields(reqPs[0]);
      const aid = one(rfs, 1, 0);
      const cid = one(rfs, 2, 0);
      const type = one(rfs, 3, 0);
      const index = one(rfs, 4, 0);
      if (type !== 1n || aid <= 0n || aid >= 1n << 51n || cid <= 0n || index < 1n || index > 100000n) {
        return done({});
      }
      const pf = rfs.filter(x => x.no === 6);
      if (pf.length > 1 || (pf.length && pf[0].w !== 0)) throw Error('progress');
      const progress = pf.length ? Number(pf[0].v) : 0;
      if (!Number.isSafeInteger(progress)) throw Error('progress');

      const resPs = frames(res.body, header(res.headers, 'grpc-encoding'), unzip);
      if (resPs.length !== 1) return done({});
      fields(resPs[0]);

      const q = await querySegments(env, bv(aid), cid, ac, stage, () => finished);
      if (finished || q.failed) return done({});

      const rich = normalizeRich(q.rows, cid, ac);
      const begin = Number(index - 1n) * 360000;
      const end = begin + 360000;
      const items = buildDanmakuItems(rich.segments, client, ac, begin, end, progress);
      stage('filter', { filter: items.length });
      if (!items.length) return done({});

      const out = injectDanmaku(resPs[0], items, cid);
      if (out === resPs[0]) return done({});
      stage('dm-injected', { count: items.length });
      return finishGrpc(out);
    }

    return done({});
  } catch (_) {
    stage('fail-open');
    done({});
  } finally {
    try {
      if (watchdog !== null && watchdog !== undefined && env && typeof env.clearTimeout === 'function') {
        env.clearTimeout(watchdog);
      }
    } catch (_) {}
  }
}
