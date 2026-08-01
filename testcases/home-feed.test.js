const {
  assert,
  feedItems,
  notifyingArgument,
  runPlugin,
  assertNotification,
  assertUnchangedResponse,
  test,
} = require("./test_context");

// Build a structured home-feed item carrying uid, duration, category, and vertical fields.
function structuredVideo({
  aid,
  upId,
  duration,
  tid,
  tname,
  title,
  up,
  goto = "av",
  uri,
  ad = false,
}) {
  const item = {
    card_goto: "av",
    card_type: "small_cover_v2",
    title,
    goto,
    uri,
    args: { aid, up_id: upId, up_name: up, tid, tname },
    player_args: { aid, title, duration },
  };
  if (ad) {
    item.card_type = "cm_v2";
    item.ad_info = {
      is_ad_loc: true,
      resource: 1890,
      source: 5887,
      creative_content: { title, video_id: aid },
    };
  }
  return item;
}

// Serialize a feed body from structured items.
function structuredFeedBody(...items) {
  return JSON.stringify({ code: 0, data: { items } });
}

test("首页推荐页：开启两个清理开关时，推广视频单独计入清理-首页推荐页推广视频", async () => {
  const result = await runPlugin();
  const items = feedItems(result.response.body);
  const notification = assertNotification(result, "保留 7 / 屏蔽 0 / 清理广告 0 / 清理推广 3");
  assert.equal(items.length, 7);
  assert.doesNotMatch(notification.message, /：无/);
  assert.match(notification.message, /清理-首页推荐页推广视频：\n1、标题：推广视频 A/);
  assert.match(notification.message, /2、标题：推广视频 B｜UP：横幅广告 A/);
  assert.match(notification.message, /3、标题：目标词推广视频｜UP：推广占位账号C/);
});

test("首页推荐页：响应缺少 items 时原样返回", async () => {
  const original = JSON.stringify({ code: -1, message: "upstream unavailable" });
  const result = await runPlugin({
    body: original,
    argument: notifyingArgument(),
  });

  assert.equal(result.response.body, original);
  assert.equal(result.notifications.length, 0);
});

test("首页推荐页通知：只有屏蔽命中时不会借用移除通知开关", async () => {
  const result = await runPlugin({
    argument: notifyingArgument({
      titleKeywords: "目标词",
      cleanFeedAds: false,
      cleanFeedPromotedVideos: false,
      notifyRemove: true,
      notifyFilter: false,
    }),
  });

  assert.equal(feedItems(result.response.body).length, 8);
  assert.equal(result.notifications.length, 0);
});

test("首页推荐页通知：只有清理命中时不会借用屏蔽通知开关", async () => {
  const result = await runPlugin({
    argument: notifyingArgument({
      notifyRemove: false,
      notifyFilter: true,
    }),
  });

  assert.equal(feedItems(result.response.body).length, 7);
  assert.equal(result.notifications.length, 0);
});

test("首页推荐页通知：同时命中时只展示已开启类别的结果", async () => {
  const result = await runPlugin({
    argument: notifyingArgument({
      titleKeywords: "目标词",
      notifyRemove: true,
      notifyFilter: false,
    }),
  });
  const notification = assertNotification(result, "保留 6 / 屏蔽 0 / 清理广告 0 / 清理推广 3");

  assert.equal(notification.title, "Bilibili 首页推荐页清理");
  assert.doesNotMatch(notification.message, /屏蔽视频/);
  assert.match(notification.message, /清理-首页推荐页推广视频/);
});

// ---- UID 黑名单 ----

test("UID 黑名单：数字 up_id 与配置完全匹配时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 98578520, title: "UID 屏蔽视频", up: "小闵做餐饮" }),
    structuredVideo({ aid: "9002", upId: 386719429, title: "普通视频", up: "UP-A" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedUids: "98578520" }) });
  assertNotification(result, "保留 1 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.up_id, 386719429);
  assert.match(result.notifications[0].message, /规则：屏蔽-UP 主（UID）/);
});

test("UID 黑名单：多个 UID 支持逗号竖线分号分隔", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 111, title: "视频一", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 222, title: "视频二", up: "UP-2" }),
    structuredVideo({ aid: "9003", upId: 333, title: "视频三", up: "UP-3" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ blockedUids: "111,222|333;444" }),
  });
  assertNotification(result, "保留 0 / 屏蔽 3 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("UID 黑名单：未命中时保留卡片", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 111, title: "视频一", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedUids: "999" }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("UID 黑名单：字符串 up_id 同样命中", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: "98578520", title: "字符串 UID 视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedUids: "98578520" }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("UID 黑名单：缺少 args 的卡片不报错且保留", async () => {
  const body = JSON.stringify({
    code: 0,
    data: { items: [{ card_goto: "av", card_type: "small_cover_v2", title: "无结构视频" }] },
  });
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedUids: "98578520" }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("UID 黑名单：全部命中时不发起 Tag 请求", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 111, title: "视频一", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 222, title: "视频二", up: "UP-2" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({
      blockedUids: "111,222",
      deepFilter: true,
      videoTagKeywords: "^某Tag$",
    }),
  });
  assertNotification(result, "保留 0 / 屏蔽 2 / 清理广告 0 / 清理推广 0");
  assert.equal(result.httpCalls.length, 0);
});

test("UID 黑名单：非数字配置被忽略且不影响其余卡片", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 111, title: "视频一", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 222, title: "视频二", up: "UP-2" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedUids: "abc,111" }) });
  assertNotification(result, "保留 1 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.up_id, 222);
});

// ---- 竖屏 / Story ----

test("竖屏过滤：goto=vertical_av 时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, title: "竖屏视频", up: "UP-1", goto: "vertical_av" }),
    structuredVideo({ aid: "9002", upId: 2, title: "横屏视频", up: "UP-2" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ cleanVerticalVideos: true }) });
  assertNotification(result, "保留 1 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.aid, "9002");
  assert.match(result.notifications[0].message, /规则：屏蔽-竖屏与 Story 视频/);
});

test("竖屏过滤：uri 为 bilibili://story 时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({
      aid: "9001",
      upId: 1,
      title: "Story 视频",
      up: "UP-1",
      uri: "bilibili://story/117002240789142",
    })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ cleanVerticalVideos: true }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("竖屏过滤：普通 goto=av 卡片保留", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, title: "普通视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ cleanVerticalVideos: true }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("竖屏过滤：标题含竖屏但结构普通时不删除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, title: "竖屏拍摄技巧分享", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ cleanVerticalVideos: true }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("竖屏过滤：开关关闭时保留 Story 视频", async () => {
  const body = structuredFeedBody(
    structuredVideo({
      aid: "9001",
      upId: 1,
      title: "Story 视频",
      up: "UP-1",
      goto: "vertical_av",
      uri: "bilibili://story/117002240789142",
    })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ cleanVerticalVideos: false }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("竖屏过滤：带广告标记的 Story 按推广清理优先", async () => {
  const body = structuredFeedBody(
    structuredVideo({
      aid: "9001",
      upId: 1,
      title: "Story 推广",
      up: "UP-1",
      goto: "vertical_av",
      uri: "bilibili://story/117002240789142",
      ad: true,
    })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ cleanVerticalVideos: true, cleanFeedPromotedVideos: true }),
  });
  assertNotification(result, "保留 0 / 屏蔽 0 / 清理广告 0 / 清理推广 1");
  assert.match(result.notifications[0].message, /清理-首页推荐页推广视频/);
});

test("竖屏过滤：命中后不发起 Tag 请求", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, title: "竖屏视频", up: "UP-1", goto: "vertical_av" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({
      cleanVerticalVideos: true,
      deepFilter: true,
      videoTagKeywords: "^某Tag$",
    }),
  });
  assert.equal(feedItems(result.response.body).length, 0);
  assert.equal(result.httpCalls.length, 0);
});

// ---- 时长过滤 ----

test("时长过滤：短于最短时长时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, title: "短视频", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 2, duration: 120, title: "正常视频", up: "UP-2" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ minVideoDuration: 60 }),
  });
  assertNotification(result, "保留 1 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.aid, "9002");
  assert.match(result.notifications[0].message, /规则：屏蔽-最短视频时长（秒）/);
});

test("时长过滤：等于最短时长时保留", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 60, title: "临界视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ minVideoDuration: 60 }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：长于最长时长时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 7200, title: "超长视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ maxVideoDuration: 3600 }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.match(result.notifications[0].message, /规则：屏蔽-最长视频时长（秒）/);
});

test("时长过滤：等于最长时长时保留", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 3600, title: "临界视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ maxVideoDuration: 3600 }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：默认关闭时不因时长短而移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, title: "短视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument() });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：缺少 duration 时保留", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, title: "无时长视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ minVideoDuration: 60 }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：数字字符串 duration 生效", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: "30", title: "短视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ minVideoDuration: 60 }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("时长过滤：非法字符串 duration 保留", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: "未知时长", title: "异常视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ minVideoDuration: 60 }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：负数配置归零并关闭", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, title: "短视频", up: "UP-1" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ minVideoDuration: -5 }),
  });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("时长过滤：最短大于最长时安全停用", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, title: "短视频", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 2, duration: 7200, title: "长视频", up: "UP-2" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ minVideoDuration: 3600, maxVideoDuration: 60 }),
  });
  assertNotification(result, "保留 2 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 2);
});

test("时长过滤：命中后不发起 Tag 请求", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, title: "短视频", up: "UP-1" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({
      minVideoDuration: 60,
      deepFilter: true,
      videoTagKeywords: "^某Tag$",
    }),
  });
  assert.equal(feedItems(result.response.body).length, 0);
  assert.equal(result.httpCalls.length, 0);
});

// ---- 分区过滤 ----

test("分区过滤：TID 数字命中时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tid: 128384, tname: "创业", title: "创业视频", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 2, tid: 792, tname: "吐槽", title: "吐槽视频", up: "UP-2" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedTids: "128384" }) });
  assertNotification(result, "保留 1 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.aid, "9002");
  assert.match(result.notifications[0].message, /规则：屏蔽-视频分区（TID）/);
});

test("分区过滤：TID 字符串命中时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tid: "128384", tname: "创业", title: "创业视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedTids: "128384" }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("分区过滤：多个 TID 分隔解析", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tid: 128384, title: "视频一", up: "UP-1" }),
    structuredVideo({ aid: "9002", upId: 2, tid: 792, title: "视频二", up: "UP-2" }),
    structuredVideo({ aid: "9003", upId: 3, tid: 999, title: "视频三", up: "UP-3" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedTids: "128384,792|631576" }) });
  assertNotification(result, "保留 1 / 屏蔽 2 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("分区过滤：分区名称完全匹配时移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tname: "创业", title: "创业视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedCategories: "创业" }) });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.match(result.notifications[0].message, /规则：屏蔽-视频分区（名称）/);
});

test("分区过滤：名称子串不误匹配", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tname: "创业", title: "创业视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument({ blockedCategories: "创" }) });
  assertNotification(result, "保留 1 / 屏蔽 0 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 1);
});

test("分区过滤：TID 与名称同时命中只移除一次", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tid: 128384, tname: "创业", title: "创业视频", up: "UP-1" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({ blockedTids: "128384", blockedCategories: "创业" }),
  });
  assertNotification(result, "保留 0 / 屏蔽 1 / 清理广告 0 / 清理推广 0");
  assert.equal(feedItems(result.response.body).length, 0);
});

test("分区过滤：命中后不发起 Tag 请求", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, tname: "创业", title: "创业视频", up: "UP-1" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({
      blockedCategories: "创业",
      deepFilter: true,
      videoTagKeywords: "^某Tag$",
    }),
  });
  assert.equal(feedItems(result.response.body).length, 0);
  assert.equal(result.httpCalls.length, 0);
});

// ---- 组合与回归 ----

test("多规则组合：每张卡片只按优先级首个规则移除", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 111, duration: 30, tid: 128384, title: "目标词视频", up: "UP-1", goto: "vertical_av" }),
    structuredVideo({ aid: "9002", upId: 222, duration: 30, tid: 128384, title: "目标词视频", up: "UP-2" }),
    structuredVideo({ aid: "9003", upId: 333, duration: 30, tid: 128384, title: "目标词视频", up: "UP-3" }),
    structuredVideo({ aid: "9004", upId: 444, duration: 120, tid: 999, title: "保留视频", up: "UP-4" })
  );
  const result = await runPlugin({
    body,
    argument: notifyingArgument({
      blockedUids: "111",
      cleanVerticalVideos: true,
      minVideoDuration: 60,
      blockedTids: "128384",
      blockedCategories: "创业",
      titleKeywords: "目标词",
    }),
  });
  assertNotification(result, "保留 1 / 屏蔽 3 / 清理广告 0 / 清理推广 0");
  const items = feedItems(result.response.body);
  assert.equal(items.length, 1);
  assert.equal(items[0].args.aid, "9004");
});

test("回归：所有新规则关闭且无广告时原样放行", async () => {
  const body = structuredFeedBody(
    structuredVideo({ aid: "9001", upId: 1, duration: 30, tid: 128384, tname: "创业", title: "普通视频", up: "UP-1" })
  );
  const result = await runPlugin({ body, argument: notifyingArgument() });
  assertUnchangedResponse(result);
});
