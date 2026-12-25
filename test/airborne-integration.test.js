const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const B = require('../dist/BiliSolo');

const join = (...parts) => Buffer.concat(parts.map(x => Buffer.from(x)));
const UA_924 = 'grpc-c++/1.66.2 bili-universal/92400100 os/ios model/iPhone 17 Pro Max mobi_app/iphone osVer/27.3.1 network/2 grpc-c/43.0.0 (ios; ignet_http)';
const UA_916 = 'grpc-c++/1.66.2 bili-universal/91600100 os/ios mobi_app/iphone';
const UA_PILINARA = 'Mozilla/5.0 BiliDroid/2.0.1 (bbcallen@gmail.com) os/android model/Mi mobi_app/android_hd build/2001100';

// Real Capture 964 record 7140 original ViewProgressReply (iOS 9.24.0)
const CAPTURE_964_VP_ORIG_B64 =
  'AQAAAW4fiwgAAAAAAAD/lNDPbtMwAIDxjWNOaCe0E+KKFjt2bSdIk1g7rV1MicpKN3FB8b/F2TI72CRtnoJn4MxDIiSQuO78Sd/hlxyd/HyRvM6JoTmECCohmSYSylpTJglmeaYlKk6qJkb/DgAL00aFR5FK1wFhAqi9PwuxjlYCqTVGGTIGSQkNYjXTM6UKLShSNYFU4UIUJKvTyfrTX8fX23Lae7r6tgHuPoPZJ+wWd1ffi27BezwsHBumOb4AN9pO7a0Cj8v1eg5dVe5QfjFXlUS8ZQNvfZzGzV39mX/gq060EC/M8gsxkV22s93e3ca8w283De3xtOL2oYhbuZYfjVrSgZeyoTL09PKwG9dkUqy7Km3PyJMuy4cbuK0O1/sWqPH89Mdxcv6XQLgQ/kMYrNIuNC76Iag/DWQUM8oIxbOvbMCKiVTYp5fJqwTxfwvb+ectziCEWdr6+/cY9umohX9z9DsAAP//xAcdC7wBAAA=';

function makeEnv({ url, method = 'POST', ua = UA_924, reqHeaders = {}, reqBody = null, response, store = {}, argument = {}, rows = [] }) {
  const done = [];
  const calls = [];
  const e = {
    $argument: argument,
    $request: { url, method, headers: { 'user-agent': ua, ...reqHeaders }, body: reqBody },
    $response: response,
    $persistentStore: {
      read: k => store[k],
      write: (v, k) => {
        store[k] = v;
        return true;
      },
    },
    $httpClient: {
      get: (o, cb) => {
        calls.push(o);
        cb(null, { status: 200 }, JSON.stringify(rows));
      },
      post: () => {
        throw Error('httpClient.post must never be called');
      },
    },
    $utils: { ungzip: b => new Uint8Array(zlib.gunzipSync(b)) },
    $done: o => done.push(o),
    setTimeout: () => 1,
    clearTimeout: () => {},
  };
  return { e, done, calls, store };
}

test('Capture 964 ViewProgress preserves Chronos+RSA sign & VideoShot, shares cache with DmSegMobile', async () => {
  const origBytes = new Uint8Array(Buffer.from(CAPTURE_964_VP_ORIG_B64, 'base64'));
  const origPayload = B.frames(origBytes, 'gzip', b => new Uint8Array(zlib.gunzipSync(b)))[0];
  const origTop = B.fields(origPayload);
  const origChronosRaw = origTop.find(x => x.no === 2).raw;
  const origVideoShotRaw = origTop.find(x => x.no === 3).raw;
  const trailers = { 'bili-status-code': '0', 'grpc-status': '0' };
  const store = {};

  const vp = makeEnv({
    url: 'https://grpc.biliapi.net/bilibili.app.viewunite.v1.View/ViewProgress',
    reqHeaders: { 'grpc-encoding': 'gzip' }, // header claims gzip while flag=0
    reqBody: B.frame(join(B.f(1, 1656258969), B.f(2, 1637675634))),
    response: { status: 200, headers: { 'content-type': 'application/grpc', 'grpc-encoding': 'gzip' }, h2_trailers: trailers, body: origBytes },
    store,
    argument: { airborne: true, chapters: true, airborneDanmaku: true, sponsor: true, padding: true },
    rows: [{ actionType: 'skip', category: 'sponsor', cid: '1637675634', segment: [39.798, 54.808], videoDuration: 307 }],
  });
  await B.run(vp.e);
  assert.equal(vp.calls.length, 1);
  assert.ok(vp.calls[0].url.startsWith('https://bsb.prts.cc/api/skipSegments?'));
  assert.deepEqual(vp.done[0].h2_trailers, trailers);

  const outTop = B.fields(B.frames(vp.done[0].body, 'identity')[0]);
  assert.deepEqual(Buffer.from(outTop.find(x => x.no === 2).raw), Buffer.from(origChronosRaw));
  assert.deepEqual(Buffer.from(outTop.find(x => x.no === 3).raw), Buffer.from(origVideoShotRaw));
  const vpField = B.fields(B.fields(outTop.find(x => x.no === 1).v).find(x => x.no === 2).v);
  assert.equal(Number(vpField.find(x => x.no === 3).v), 1);
  const pts = vpField.filter(x => x.no === 1).map(x => {
    const pfs = B.fields(x.v);
    return {
      from: Number(pfs.find(y => y.no === 2).v),
      to: Number(pfs.find(y => y.no === 3).v),
      content: new TextDecoder().decode(pfs.find(y => y.no === 4).v),
    };
  });
  assert.deepEqual(pts, [
    { from: 0, to: 39, content: '正片' },
    { from: 39, to: 55, content: '赞助广告' },
    { from: 55, to: 307, content: '正片' },
  ]);

  // DmSegMobile hits shared cache with zero second HTTP GET
  const dm = makeEnv({
    url: 'https://grpc.biliapi.net/bilibili.community.service.dm.v1.DM/DmSegMobile',
    reqBody: B.frame(join(B.f(1, 1656258969), B.f(2, 1637675634), B.f(3, 1), B.f(4, 1))),
    response: { status: 200, headers: { 'content-type': 'application/grpc' }, h2_trailers: trailers, body: B.frame(B.f(99, 'keep')) },
    store,
    argument: { airborne: true, airborneDanmaku: true, sponsor: true, padding: true },
  });
  await B.run(dm.e);
  assert.equal(dm.calls.length, 0);
  const dmElem = B.fields(B.fields(B.frames(dm.done[0].body, 'identity')[0]).find(x => x.no === 1).v);
  assert.equal(Number(dmElem.find(x => x.no === 2).v), 39798);
  assert.equal(new TextDecoder().decode(dmElem.find(x => x.no === 7).v), '空降 00:55 · 赞助广告');
  assert.equal(new TextDecoder().decode(dmElem.find(x => x.no === 10).v), 'airborne:54808');
  assert.deepEqual(dm.done[0].h2_trailers, trailers);
});

test('0:00 intro on 9.24.0 sets clickable progress to 500ms and <9.17.0 uses auto-skip content', async () => {
  const v924 = makeEnv({
    url: 'https://grpc.biliapi.net/bilibili.community.service.dm.v1.DM/DmSegMobile',
    ua: UA_924,
    reqBody: B.frame(join(B.f(1, 51105976), B.f(2, 89475708), B.f(3, 1), B.f(4, 1))),
    response: { status: 200, headers: {}, body: B.frame(B.f(99, 'keep')) },
    argument: { airborne: true, airborneDanmaku: true, intro: true },
    rows: [{ actionType: 'skip', category: 'intro', cid: '89475708', segment: [0, 19.4], videoDuration: 1086.92 }],
  });
  await B.run(v924.e);
  const e1 = B.fields(B.fields(B.frames(v924.done[0].body, 'identity')[0]).find(x => x.no === 1).v);
  assert.equal(Number(e1.find(x => x.no === 2).v), 500);
  assert.equal(new TextDecoder().decode(e1.find(x => x.no === 7).v), '空降 00:19 · 片头');

  const v916 = makeEnv({
    url: 'https://grpc.biliapi.net/bilibili.community.service.dm.v1.DM/DmSegMobile',
    ua: UA_916,
    reqBody: B.frame(join(B.f(1, 1656258969), B.f(2, 1637675634), B.f(3, 1), B.f(4, 1))),
    response: { status: 200, headers: {}, body: B.frame(B.f(99, 'keep')) },
    argument: { airborne: true, airborneDanmaku: true, sponsor: true, offset: 2 },
    rows: [{ actionType: 'skip', category: 'sponsor', cid: '1637675634', segment: [39.798, 54.808], videoDuration: 307 }],
  });
  await B.run(v916.e);
  const e2 = B.fields(B.fields(B.frames(v916.done[0].body, 'identity')[0]).find(x => x.no === 1).v);
  assert.equal(Number(e2.find(x => x.no === 2).v), 41798);
  assert.equal(new TextDecoder().decode(e2.find(x => x.no === 7).v), '空指部已就位');
});

test('PiliNara UA is passed through untouched with zero HTTP calls on every route', async () => {
  const routes = [
    { method: 'GET', url: 'https://app.bilibili.com/x/v2/splash/list', body: '{"code":0,"data":{"show":[1]}}' },
    { method: 'GET', url: 'https://app.bilibili.com/x/v2/feed/index', body: '{"code":0,"data":{"items":[{"is_ad":1}]}}' },
    { method: 'POST', url: 'https://app.bilibili.com/bilibili.main.community.reply.v1.Reply/MainList', body: B.frame(B.f(11, 'cm')) },
    { method: 'POST', url: 'https://grpc.biliapi.net/bilibili.community.service.dm.v1.DM/DmView', body: B.frame(B.f(18, 'act')) },
    { method: 'POST', url: 'https://grpc.biliapi.net/bilibili.app.viewunite.v1.View/ViewProgress', body: B.frame(B.f(1, new Uint8Array())) },
    { method: 'POST', url: 'https://grpc.biliapi.net/bilibili.community.service.dm.v1.DM/DmSegMobile', body: B.frame(B.f(99, 'orig')) },
  ];
  for (const r of routes) {
    const v = makeEnv({
      url: r.url,
      method: r.method,
      ua: UA_PILINARA,
      reqBody: B.frame(join(B.f(1, 1656258969), B.f(2, 1637675634), B.f(3, 1), B.f(4, 1))),
      response: { status: 200, headers: {}, body: r.body },
      argument: { splash: true, feedAd: true, commentAd: true, playerPurify: true, airborne: true, sponsor: true },
      rows: [{ actionType: 'skip', category: 'sponsor', cid: '1637675634', segment: [10, 30], videoDuration: 100 }],
    });
    await B.run(v.e);
    assert.deepEqual(v.done, [{}], r.url);
    assert.equal(v.calls.length, 0, r.url);
  }
});

test('BiliSolo.lpx invariants: zero global biliapi REJECT, zero request scripts, valid bsb.prts.cc rule', () => {
  const lpx = fs.readFileSync(path.join(__dirname, '..', 'BiliSolo.lpx'), 'utf8');
  assert.doesNotMatch(lpx, /biliapi\.(?:com|net),REJECT/i);
  assert.doesNotMatch(lpx, /^request if /m);
  assert.match(lpx, /^DOMAIN,bsb\.prts\.cc,PROXY$/m);
  assert.match(lpx, /^DOMAIN,raw\.githubusercontent\.com,PROXY$/m);
  const scripts = lpx.split(/\r?\n/).filter(l => /^response if /.test(l));
  assert.ok(scripts.length >= 15);
  assert.ok(scripts.every(l => l.includes('bilisolo-v2/dist/BiliSolo.js')));
  assert.match(lpx, /playerPurify = switch,true/);
  assert.match(lpx, /feedPureVideo = switch,false/);
  assert.match(lpx, /cleanBottomBar = switch,false/);
});
