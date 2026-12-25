// Wire-preserving protobuf cleaner. Unknown fields stay byte-identical.
const TEENAGERS_DISABLED_PAYLOAD = Uint8Array.from([
  0x0a, 0x11, 0x08, 0x02, 0x12, 0x09, 0x74, 0x65, 0x65, 0x6e,
  0x61, 0x67, 0x65, 0x72, 0x73, 0x20, 0x00, 0x2a, 0x00,
]);

// Neutral Search/DefaultWords payload: "搜索视频、番剧或up主"
const DEFAULT_WORDS_NEUTRAL_PAYLOAD = Uint8Array.from([
  0x1a, 0x1d, 0xe6, 0x90, 0x9c, 0xe7, 0xb4, 0xa2, 0xe8, 0xa7,
  0x86, 0xe9, 0xa2, 0x91, 0xe3, 0x80, 0x81, 0xe7, 0x95, 0xaa,
  0xe5, 0x89, 0xa7, 0xe6, 0x88, 0x96, 0x75, 0x70, 0xe4, 0xb8,
  0xbb, 0x28, 0x01,
]);

function cleanProto(path, payload, cfg) {
  function rewrite(buf, plan) {
    const rows = fields(buf);
    if (plan.type !== undefined) {
      const kind = last(rows, 1, 0);
      if (kind !== undefined && kind !== plan.type) return null;
    }
    const out = [];
    let changed = false;
    for (const r of rows) {
      const rule = r.w === 2 && plan[r.no];
      if (rule === true || (typeof rule === 'function' && rule(fields(r.v)))) {
        changed = true;
        continue;
      }
      if (typeof rule === 'object') {
        const next = rewrite(r.v, rule);
        if (next !== null) {
          out.push(f(r.no, next));
          changed = true;
          continue;
        }
      }
      out.push(r.raw);
    }
    return changed ? join(out) : null;
  }

  function popularAd(rows) {
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      if (r.w !== 2) continue;
      if (r.no === 11) return true;
      if (r.no === 10 || r.no === 12) return false;
      if (r.no === 1) {
        const base = last(fields(r.v), 1, 2);
        return Boolean(base && last(fields(base), 12, 2)?.length > 0);
      }
    }
    return false;
  }

  function searchAd(rows) {
    const link = last(rows, 4, 2);
    return Boolean(
      link &&
        link.length <= 16 &&
        ['ad', 'ads', 'cm', 'commercial', 'picture_ad', 'video_ad', 'banner_ad', 'cm_ad'].includes(
          utf8Decode(link)
        )
    );
  }

  function isCommercialTopReply(rows) {
    // Only remove pinned comments carrying explicit commercial redirect or app-jump metadata.
    const contentRaw = last(rows, 12, 2);
    if (!contentRaw || !contentRaw.length) return false;
    const contentRows = fields(contentRaw);
    for (const entry of contentRows) {
      if (entry.no !== 5 || entry.w !== 2) continue;
      const kv = fields(entry.v);
      const keyRaw = last(kv, 1, 2);
      if (keyRaw && /^https:\/\/b23\.tv\/(?:cm|mall)/i.test(utf8Decode(keyRaw))) {
        return true;
      }
      const valRaw = last(kv, 2, 2);
      if (valRaw && valRaw.length) {
        const urlFields = fields(valRaw);
        const appName = last(urlFields, 5, 2);
        const pkgName = last(urlFields, 6, 2);
        if ((appName && appName.length > 0) || (pkgName && pkgName.length > 0)) {
          return true;
        }
      }
    }
    return false;
  }

  const cmCard = rows => last(rows, 1, 0) === 5n || Boolean(last(rows, 11, 2)?.length > 0);
  const legacyAd = rows => Boolean(last(rows, 28, 2)?.length > 0);
  const relates = { 1: cmCard };
  const relatedModule = { type: 28n, 22: relates };

  switch (path) {
    case '/bilibili.app.show.v1.Popular/Index':
      return cfg.popularAd === true ? rewrite(payload, { 1: popularAd }) : null;

    case '/bilibili.app.dynamic.v2.Dynamic/DynAll': {
      const plan = {};
      if (cfg.dynamicAd === true) {
        plan[1] = { 1: rows => last(rows, 1, 0) === 15n };
      }
      if (cfg.dynamicUpList === 'hide') {
        plan[2] = true;
      } else if (cfg.dynamicUpList === 'liveOnly') {
        plan[2] = upRows => {
          const liveNum = last(upRows, 4, 0);
          return liveNum === undefined || liveNum === 0n;
        };
      }
      if (!Object.keys(plan).length) return null;
      let out = rewrite(payload, plan);
      if (cfg.dynamicUpList === 'liveOnly') {
        const base = out !== null ? out : payload;
        const rows = fields(base);
        const upIdx = rows.findIndex(r => r.no === 2 && r.w === 2);
        if (upIdx !== -1) {
          const upRows = fields(rows[upIdx].v);
          const liveNum = last(upRows, 4, 0);
          if (liveNum !== undefined && liveNum > 0n) {
            const prunedUp = upRows.filter(r => r.no !== 2);
            if (prunedUp.length !== upRows.length) {
              const nextRows = rows.map((r, i) => (i === upIdx ? f(2, join(prunedUp.map(x => x.raw))) : r.raw));
              out = join(nextRows);
            }
          }
        }
      }
      return out;
    }

    case '/bilibili.polymer.app.search.v1.Search/SearchAll':
      return cfg.searchAd === true ? rewrite(payload, { 4: searchAd }) : null;

    case '/bilibili.app.viewunite.v1.View/View':
      return cfg.relatedAd === true
        ? rewrite(payload, { 7: true, 5: { 1: { type: 1n, 2: { 2: relatedModule } } } })
        : null;

    case '/bilibili.app.viewunite.v1.View/RelatesFeed':
      return cfg.relatedAd === true ? rewrite(payload, relates) : null;

    case '/bilibili.app.viewunite.v1.View/AIRelateAsync':
      return cfg.relatedAd === true ? rewrite(payload, { 1: true, 2: { 1: relatedModule } }) : null;

    case '/bilibili.app.view.v1.View/View':
      return cfg.relatedAd === true ? rewrite(payload, { 10: legacyAd, 30: true, 31: true, 41: true }) : null;

    case '/bilibili.app.view.v1.View/RelatesFeed':
      return cfg.relatedAd === true ? rewrite(payload, { 1: legacyAd }) : null;

    case '/bilibili.community.service.dm.v1.DM/DmView':
      // Drop activity_meta (18), qoe (25), and command.command_dms (22 -> 1); keep all normal danmaku settings.
      return cfg.playerPurify === true ? rewrite(payload, { 18: true, 25: true, 22: { 1: true } }) : null;

    case '/bilibili.app.interface.v1.Teenagers/ModeStatus':
      return cfg.playerPurify === true ? TEENAGERS_DISABLED_PAYLOAD : null;

    case '/bilibili.app.viewunite.v1.View/PlayPause':
    case '/bilibili.app.viewunite.v1.View/ViewEndPage':
    case '/bilibili.app.view.v1.View/TFInfo':
      return cfg.playerPurify === true ? new Uint8Array(0) : null;

    case '/bilibili.app.interface.v1.Search/DefaultWords':
      return cfg.hideSearchTrending === true ? DEFAULT_WORDS_NEUTRAL_PAYLOAD : null;

    case '/bilibili.main.community.reply.v1.Reply/MainList': {
      const plan = {};
      if (cfg.commentAd === true) {
        plan[11] = true;
        plan[28] = rows => {
          const t = last(rows, 1, 0);
          return t === 3n || t === 5n;
        };
      }
      if (cfg.purifyTopComment === true) {
        plan[14] = isCommercialTopReply;
      }
      return Object.keys(plan).length ? rewrite(payload, plan) : null;
    }
  }
  return null;
}
