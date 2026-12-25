const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../dist/BiliSolo');

test('splash clears show/event_list/list and sets long intervals', () => {
  const doc = {
    code: 0,
    data: {
      max_time: 5,
      min_interval: 60,
      pull_interval: 300,
      show: [{ id: 1 }],
      event_list: [{ id: 2 }],
      list: [{ id: 3 }],
      preload: [{ id: 4 }],
      keep_ids: [1, 2],
      splash_request_id: 'keep',
    },
  };
  assert.equal(B.cleanPage('/x/v2/splash/list', doc, { splash: false }), false);
  assert.equal(B.cleanPage('/x/v2/splash/list', doc, { splash: true }), true);
  assert.deepEqual(doc.data.show, []);
  assert.deepEqual(doc.data.list, []);
  assert.deepEqual(doc.data.preload, []);
  assert.deepEqual(doc.data.keep_ids, []);
  assert.equal(doc.data.max_time, 0);
  assert.equal(doc.data.min_interval, 31536000);
  assert.equal(doc.data.pull_interval, 31536000);
  assert.equal(doc.data.splash_request_id, 'keep');
  assert.equal(B.cleanPage('/x/v2/splash/list', doc, { splash: true }), false);
});

test('feedAd vs feedPureVideo and story overlay cleanup', () => {
  const sample = () => ({
    code: 0,
    data: {
      items: [
        { ad_info: { id: 1 }, card_goto: 'av' },
        { card_type: 'cm_v2' },
        { card_goto: 'av', title: '普通视频' },
        { card_goto: 'live', room_id: 9 },
        { card_goto: 'banner', banner_item: [{ is_ad: 1 }, { title: 'editorial' }] },
        { card_goto: 'banner', banner_item: [{ is_ad: true }] },
      ],
    },
  });

  const d1 = sample();
  assert.equal(B.cleanPage('/x/v2/feed/index', d1, { feedAd: true, feedPureVideo: false }), true);
  assert.equal(d1.data.items.length, 3);
  assert.equal(d1.data.items[1].card_goto, 'live');
  assert.equal(d1.data.items[2].banner_item.length, 1);

  const d2 = sample();
  assert.equal(B.cleanPage('/x/v2/feed/index', d2, { feedAd: true, feedPureVideo: true }), true);
  assert.equal(d2.data.items.length, 1);
  assert.equal(d2.data.items[0].title, '普通视频');

  const story = {
    code: 0,
    data: {
      items: [
        { card_goto: 'vertical_ad_live' },
        { card_goto: 'vertical_av', story_cart_icon: { id: 1 }, free_flow_toast: { text: 'x' } },
      ],
    },
  };
  assert.equal(B.cleanPage('/x/v2/feed/index/story', story, { feedAd: true }), true);
  assert.equal(story.data.items.length, 1);
  assert.equal('story_cart_icon' in story.data.items[0], false);
  assert.equal('free_flow_toast' in story.data.items[0], false);
});

test('cleanTopTabs and cleanBottomBar work independently', () => {
  const doc = {
    code: 0,
    data: {
      tab: [
        { uri: 'bilibili://live/home', name: '直播' },
        { uri: 'bilibili://pegasus/promo', default_selected: 1, name: '推荐' },
        { uri: 'bilibili://following/home_activity_tab/48', name: '活动' },
        { uri: 'bilibili://mall/home', name: '会员购' },
      ],
      top: [
        { uri: 'bilibili://link/im_home', name: '消息' },
        { uri: 'bilibili://game_center', name: '游戏' },
      ],
      bottom: [
        { uri: 'bilibili://main/home/' },
        { uri: 'bilibili://following/home/' },
        { uri: 'bilibili://uper/homevc' },
        { uri: 'bilibili://mall/home' },
        { uri: 'bilibili://user_center/' },
      ],
    },
  };
  assert.equal(B.cleanPage('/x/resource/show/tab/v2', doc, { cleanTopTabs: true, cleanBottomBar: false }), true);
  assert.deepEqual(doc.data.tab.map(x => x.name), ['直播', '推荐']);
  assert.deepEqual(doc.data.top.map(x => x.name), ['消息']);
  assert.equal(doc.data.bottom.length, 5);

  assert.equal(B.cleanPage('/x/resource/show/tab/v2', doc, { cleanTopTabs: false, cleanBottomBar: true }), true);
  assert.deepEqual(doc.data.bottom.map(x => x.uri), [
    'bilibili://main/home/',
    'bilibili://following/home/',
    'bilibili://user_center/',
  ]);
});

test('cleanMinePage respects showCreatorHub and preserves VIP/payment/privacy', () => {
  const make = () => ({
    code: 0,
    data: {
      mid: 99342347885627033,
      vip: { status: 1, type: 2 },
      vip_type: 2,
      vip_section_v2: { title: '会员推广' },
      live_tip: { text: 'tip' },
      answer: { id: 1 },
      sections_v2: [
        { title: '创作中心', type: 'up_archive', items: [{ title: '投稿', uri: 'bilibili://uper/upload' }] },
        { title: '推荐服务', items: [{ title: '我的钱包', uri: 'bilibili://wallet' }, { title: '会员购', uri: 'bilibili://mall/home' }] },
        { title: '推广区', items: [{ title: '游戏', uri: 'bilibili://game/home' }] },
      ],
    },
  });

  const keepCreator = make();
  assert.equal(B.cleanPage('/x/v2/account/mine', keepCreator, { cleanMinePage: true, showCreatorHub: true }), true);
  assert.equal(keepCreator.data.sections_v2.length, 2);
  assert.equal(keepCreator.data.sections_v2[0].title, '创作中心');
  assert.deepEqual(keepCreator.data.sections_v2[1].items.map(x => x.title), ['我的钱包']);
  assert.deepEqual(keepCreator.data.vip, { status: 1, type: 2 });
  assert.equal(keepCreator.data.vip_type, 2);
  assert.equal('vip_section_v2' in keepCreator.data, false);
  assert.equal('live_tip' in keepCreator.data, false);

  const dropCreator = make();
  assert.equal(B.cleanPage('/x/v2/account/mine', dropCreator, { cleanMinePage: true, showCreatorHub: false }), true);
  assert.equal(dropCreator.data.sections_v2.length, 1);
  assert.equal(dropCreator.data.sections_v2[0].title, '推荐服务');
});

test('plainJSON preserves large integer IDs verbatim', () => {
  const raw = '{"code":0,"data":{"mid":99342347885627033,"common_equip":{"id":22},"skin_colors":[1]}}';
  const out = B.plainJSON(raw, '/x/resource/show/skin', { cleanSkin: true });
  assert.equal(out, '{"code":0,"data":{"mid":99342347885627033,"skin_colors":[1]}}');
});

test('search square, live room shopping, and PGC cleanup', () => {
  const sq = {
    code: 0,
    data: [
      { type: 'history', data: { list: [{ title: 'hist' }] } },
      { type: 'ad', data: {} },
      { type: 'trending', data: { list: [{ is_ad: 1 }, { title: '热搜' }] } },
      { type: 'recommend', data: { list: [{ title: '发现' }] } },
    ],
  };
  assert.equal(B.cleanPage('/x/v2/search/square', sq, { searchAd: true, hideSearchTrending: false }), true);
  assert.equal(sq.data.length, 3);
  assert.equal(sq.data[1].data.list.length, 1);
  assert.equal(B.cleanPage('/x/v2/search/square', sq, { searchAd: true, hideSearchTrending: true }), true);
  assert.deepEqual(sq.data.map(x => x.type), ['history']);

  const room = {
    code: 0,
    data: {
      ad_banner_info: { a: 1 },
      activity_banner_info: { b: 2 },
      banner_info: { title: 'normal' },
      shopping_info: { is_show: 1 },
      shopping_card_info: { id: 9 },
      big_card_info: { id: 10 },
      function_card: { gift: 'yes' },
    },
  };
  assert.equal(B.cleanPage('/xlive/app-room/v1/index/getInfoByRoom', room, { liveAd: true, liveNoShopping: true }), true);
  assert.equal('ad_banner_info' in room.data, false);
  assert.equal('banner_info' in room.data, true);
  assert.equal(room.data.shopping_info.is_show, 0);
  assert.equal('shopping_card_info' in room.data, false);
  assert.equal(room.data.big_card_info, null);
  assert.equal(room.data.function_card.gift, null);

  const shop = { code: 0, data: { items: [1, 2] } };
  assert.equal(B.cleanPage('/xlive/e-commerce-interface/v1/ecommerce-user/get_shopping_info', shop, { liveNoShopping: true }), true);
  assert.deepEqual(shop.data, {});

  const pgc = {
    code: 0,
    data: {
      modules: [
        { type: 'TIP', title: 'promo' },
        { type: 'TIP_V2', title: 'paid' },
        { type: 'BANNER', module_data: { items: [{ url: 'https://www.bilibili.com/blackboard/era/x.html' }] } },
        { type: 'RANK', title: 'keep' },
      ],
    },
  };
  assert.equal(B.cleanPage('/pgc/page/channel', pgc, { pgcAd: true }), true);
  assert.deepEqual(pgc.data.modules.map(m => m.type), ['RANK']);
});

test('Capture 966 regression: gzipped JSON tab/v2 and account/mine run end-to-end on 9.25.0', async () => {
  const UA_925 = 'bili-universal/92500100 CFNetwork/1.0 Darwin/27.3.0 os/ios model/iPhone 17 Pro Max mobi_app/iphone build/92500100';

  const tabBody = JSON.stringify({
    code: 0,
    data: {
      tab: [
        { id: 39, name: '直播', uri: 'bilibili://live/home' },
        { id: 40, name: '推荐', uri: 'bilibili://pegasus/promo', default_selected: 1 },
        { id: 41, name: '热门', uri: 'bilibili://pegasus/hottopic' },
        { id: 3502, name: '追番', uri: 'bilibili://pgc/bangumi_v2' },
        { id: 3503, name: '影视', uri: 'bilibili://pgc/cinema_v2' },
        { id: 4197, name: '跨年晚会', uri: 'bilibili://browser/?url=https%3A%2F%2Fwww.bilibili.com%2Fblackboard%2Ftab%2FPlw8Lu0WzwYlgotk.html' },
        { id: 136117, name: '新征程', uri: 'bilibili://following/home_activity_tab/136117' },
      ],
      top: [
        { id: 3500, name: '游戏中心', uri: 'bilibili://game_center/home' },
        { id: 3510, name: '消息', uri: 'bilibili://link/im_home' },
      ],
      bottom: [
        { id: 177, name: '首页', uri: 'bilibili://main/home/' },
        { id: 179, name: '关注', uri: 'bilibili://following/home/' },
        { id: 670, name: '发布', uri: 'bilibili://uper/center_plus?relation_from=center_plus' },
        { id: 3609, name: '会员购', uri: 'bilibili://mall/abhome' },
        { id: 181, name: '我的', uri: 'bilibili://user_center/' },
      ],
      top_left: {
        has_recent_tab: 1,
        bubbles: [{ id: 10000, text: '刚玩过的小游戏在这里' }],
      },
    },
  });

  const tabDone = [];
  await B.run({
    $argument: { cleanTopTabs: 'true', cleanBottomBar: 'true' },
    $request: { url: 'https://app.bilibili.com/x/resource/show/tab/v2', method: 'GET', headers: { 'user-agent': UA_925 } },
    $response: {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip' },
      body: tabBody,
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    $done: o => tabDone.push(o),
  });
  assert.ok(tabDone[0].body);
  const tabOut = JSON.parse(tabDone[0].body).data;
  assert.deepEqual(tabOut.tab.map(x => x.name), ['直播', '推荐', '热门', '追番', '影视']);
  assert.deepEqual(tabOut.top.map(x => x.name), ['消息']);
  assert.deepEqual(tabOut.bottom.map(x => x.name), ['首页', '关注', '我的']);
  assert.deepEqual(tabOut.top_left.bubbles, []);

  const mineBody = JSON.stringify({
    code: 0,
    data: {
      mid: 99342347885627033,
      vip_type: 2,
      vip: { type: 2, status: 1 },
      use_modular_vip_section: true,
      modular_vip_section: { button: { text: '会员中心' } },
      mall_home: { uri: 'bilibili://mall/home' },
      live_tip: { mod: 1 },
      sections_v2: [
        {
          title: '创作中心',
          type: 1,
          items: [
            { title: '创作中心', uri: 'bilibili://uper/homevc' },
            { title: '有奖活动', uri: 'https://www.bilibili.com/blackboard/era/reward-activity-list-page.html#/' },
            { title: '开播福利', uri: 'https://b23.tv/P9lRJ1' },
          ],
        },
        {
          title: '我的服务',
          type: 4,
          items: [
            { title: '看视频免流量', uri: 'bilibili://user_center/free_traffic' },
            { title: '我的钱包', uri: 'bilibili://bilipay/mine_wallet' },
            { title: '游戏中心', uri: 'bilibili://game_center/user?sourceFrom=100003' },
            { title: '会员购订单', uri: 'bilibili://mall/abhome?bizType=mine' },
          ],
        },
      ],
    },
  });

  const mineDone = [];
  await B.run({
    $argument: { cleanMinePage: true, showCreatorHub: true },
    $request: { url: 'https://app.bilibili.com/x/v2/account/mine', method: 'GET', headers: { 'user-agent': UA_925 } },
    $response: {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip' },
      body: mineBody,
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    $done: o => mineDone.push(o),
  });
  assert.ok(mineDone[0].body);
  const mineOut = JSON.parse(mineDone[0].body).data;
  assert.equal(mineOut.use_modular_vip_section, false);
  assert.equal('modular_vip_section' in mineOut, false);
  assert.equal('mall_home' in mineOut, false);
  assert.equal('live_tip' in mineOut, false);
  assert.deepEqual(mineOut.vip, { type: 2, status: 1 });
  assert.equal(mineOut.vip_type, 2);
  assert.deepEqual(mineOut.sections_v2[0].items.map(x => x.title), ['创作中心']);
  assert.deepEqual(mineOut.sections_v2[1].items.map(x => x.title), ['我的钱包']);
});
