const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../dist/BiliSolo');

const join = (...parts) => Buffer.concat(parts.map(x => Buffer.from(x)));

test('Popular/Index removes SmallCoverV5Ad and ad_info cards while preserving normal videos', () => {
  const normal = join(B.f(1, join(B.f(1, B.f(1, 'normal')))));
  const adBase = join(B.f(1, join(B.f(1, B.f(12, 'ad-meta')))));
  const adCard = join(B.f(11, 'small-cover-v5-ad'));
  const payload = join(B.f(1, normal), B.f(1, adBase), B.f(1, adCard), B.f(99, 'unknown'));

  assert.equal(B.cleanProto('/bilibili.app.show.v1.Popular/Index', payload, { popularAd: false }), null);
  const out = B.cleanProto('/bilibili.app.show.v1.Popular/Index', payload, { popularAd: true });
  const top = B.fields(out);
  assert.equal(top.filter(x => x.no === 1).length, 1);
  assert.equal(new TextDecoder().decode(top.find(x => x.no === 99).v), 'unknown');
});

test('Dynamic/DynAll filters ad cards and handles dynamicUpList show/liveOnly/hide', () => {
  const dynList = join(B.f(1, B.f(1, 2)), B.f(1, B.f(1, 15)));
  const upNoLive = join(B.f(2, 'up1'), B.f(4, 0));
  const upWithLive = join(B.f(2, 'normalUp'), B.f(4, 2), B.f(10, 'liveUp'));

  const pNoLive = join(B.f(1, dynList), B.f(2, upNoLive));
  const outShow = B.cleanProto('/bilibili.app.dynamic.v2.Dynamic/DynAll', pNoLive, {
    dynamicAd: true,
    dynamicUpList: 'show',
  });
  const fsShow = B.fields(outShow);
  assert.equal(B.fields(fsShow.find(x => x.no === 1).v).length, 1);
  assert.ok(fsShow.some(x => x.no === 2));

  const outHide = B.cleanProto('/bilibili.app.dynamic.v2.Dynamic/DynAll', pNoLive, {
    dynamicAd: true,
    dynamicUpList: 'hide',
  });
  assert.equal(B.fields(outHide).some(x => x.no === 2), false);

  const outLiveDrop = B.cleanProto('/bilibili.app.dynamic.v2.Dynamic/DynAll', pNoLive, {
    dynamicAd: true,
    dynamicUpList: 'liveOnly',
  });
  assert.equal(B.fields(outLiveDrop).some(x => x.no === 2), false);

  const pLive = join(B.f(1, dynList), B.f(2, upWithLive));
  const outLiveKeep = B.cleanProto('/bilibili.app.dynamic.v2.Dynamic/DynAll', pLive, {
    dynamicAd: true,
    dynamicUpList: 'liveOnly',
  });
  const upOut = B.fields(B.fields(outLiveKeep).find(x => x.no === 2).v);
  assert.equal(upOut.some(x => x.no === 2), false);
  assert.equal(new TextDecoder().decode(upOut.find(x => x.no === 10).v), 'liveUp');
});

test('SearchAll removes ad linktypes and DefaultWords returns neutral prompt', () => {
  const payload = join(B.f(4, B.f(4, 'ad')), B.f(4, B.f(4, 'video')));
  const out = B.cleanProto('/bilibili.polymer.app.search.v1.Search/SearchAll', payload, { searchAd: true });
  assert.equal(B.fields(out).length, 1);

  const dw = B.cleanProto('/bilibili.app.interface.v1.Search/DefaultWords', B.f(1, '热搜'), {
    hideSearchTrending: true,
  });
  assert.ok(dw.length > 0);
  assert.ok(new TextDecoder().decode(dw).includes('搜索视频'));
});

test('playerPurify cleans DmView command_dms/qoe/activity_meta while keeping normal danmaku fields', () => {
  const dmView = join(
    B.f(1, 'closed-false-normal-config'),
    B.f(18, 'activity-meta'),
    B.f(22, join(B.f(1, 'cmd-dm-vote'), B.f(2, 'keep-command-meta'))),
    B.f(25, 'qoe-popup'),
    B.f(99, 'unknown-keep')
  );
  const out = B.cleanProto('/bilibili.community.service.dm.v1.DM/DmView', dmView, { playerPurify: true });
  const fs = B.fields(out);
  assert.equal(fs.some(x => x.no === 18), false);
  assert.equal(fs.some(x => x.no === 25), false);
  assert.equal(new TextDecoder().decode(fs.find(x => x.no === 1).v), 'closed-false-normal-config');
  assert.equal(new TextDecoder().decode(fs.find(x => x.no === 99).v), 'unknown-keep');
  const cmdFs = B.fields(fs.find(x => x.no === 22).v);
  assert.equal(cmdFs.some(x => x.no === 1), false);
  assert.equal(new TextDecoder().decode(cmdFs.find(x => x.no === 2).v), 'keep-command-meta');

  for (const p of [
    '/bilibili.app.viewunite.v1.View/PlayPause',
    '/bilibili.app.viewunite.v1.View/ViewEndPage',
    '/bilibili.app.view.v1.View/TFInfo',
  ]) {
    assert.equal(B.cleanProto(p, B.f(1, 'ad'), { playerPurify: true }).length, 0);
  }
  const teen = B.cleanProto('/bilibili.app.interface.v1.Teenagers/ModeStatus', B.f(1, 'orig'), { playerPurify: true });
  assert.ok(teen.length > 0);
});

test('Reply/MainList removes CM/OPERATION cards and commercial top replies without blunt keyword deletion', () => {
  const normalReply = B.f(12, B.f(1, '淘宝京东买东西避坑心得'));
  const cmUrlReply = B.f(
    12,
    join(B.f(1, '好物推荐'), B.f(5, join(B.f(1, 'https://b23.tv/cm-123'), B.f(2, B.f(1, 'link')))))
  );
  const appJumpReply = B.f(
    12,
    join(B.f(1, '看看'), B.f(5, join(B.f(1, 'https://example.com'), B.f(2, B.f(6, 'com.shop.app')))))
  );
  const payload = join(
    B.f(11, 'cm-field'),
    B.f(14, normalReply),
    B.f(14, cmUrlReply),
    B.f(14, appJumpReply),
    B.f(28, B.f(1, 3)),
    B.f(28, B.f(1, 5)),
    B.f(28, B.f(1, 4))
  );
  const out = B.cleanProto('/bilibili.main.community.reply.v1.Reply/MainList', payload, {
    commentAd: true,
    purifyTopComment: true,
  });
  const fs = B.fields(out);
  assert.equal(fs.some(x => x.no === 11), false);
  assert.equal(fs.filter(x => x.no === 14).length, 1);
  assert.equal(fs.filter(x => x.no === 28).length, 1);
  assert.equal(Number(B.fields(fs.find(x => x.no === 28).v).find(x => x.no === 1).v), 4);
});
