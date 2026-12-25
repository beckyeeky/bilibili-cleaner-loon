# BiliSolo v2（`bilisolo-v2` 分支）

独立一体化哔哩哔哩净化与空降插件，用来彻底替代可莉（Kelee）B 站去广告插件。旧版代码完整保留在 `main` 分支（`aa6bbd4c`）。

## 核心原则

- **全纯 `response` gRPC 架构**：不代发任何 gRPC 请求，完整保留 HTTP/2 原生流与 `h2_trailers`。
- **严格客户端隔离**：每条路由先校验官方 iOS/iPadOS User-Agent，**PiliNara / PiliPlus / BiliDroid / Flutter / 未知客户端原样放行**。
- **无全局域名封锁**：不 `REJECT` `api.biliapi.*` / `app.biliapi.*`，确保第三方播放器不受干扰。
- **不伪造会员或权限**：不修改 `vip`、`vip_type`、`payment`、`privacy` 或播放画质。
- **9.17.0+ 安全空降**：`bili-universal >= 91700000` 强制保留官方 Chronos 与 RSA 签名，走**原生进度条章节 + 原生可点击空降弹幕**双通道；`< 9.17.0` / HD / 国际版按白名单支持自动跳转。

## 开关说明

### 默认开启（核心去广告 + 播放器纯净 + 空降）

| 开关 | 说明 |
|---|---|
| `splash` | 开屏去广告 |
| `feedAd` | 首页与竖屏广告 |
| `popularAd` | 热门广告 |
| `dynamicAd` | 动态广告 |
| `searchAd` | 搜索广告 |
| `relatedAd` | 视频详情与相关推荐广告 |
| `liveAd` | 直播广告与活动横幅 |
| `pgcAd` | 番剧与影视推广 |
| `playerPurify` | 播放器纯净（暂停/完播/TFInfo 广告、青少年弹窗、互动指令弹幕） |
| `airborne` | 九类别空降助手（`bsb.prts.cc`） |
| `chapters` | 空降进度条章节标记 |
| `airborneDanmaku` | 空降可点击/自动弹幕注入 |
| `sponsor` / `intro` / `outro` / `selfpromo` | 默认启用的空降类别 |
| `showCreatorHub` | 精简个人中心时是否保留创作中心 |

### 默认关闭（可按需自主开启）

| 开关 | 说明 |
|---|---|
| `feedPureVideo` | 首页纯净视频模式（仅保留普通视频卡片） |
| `cleanTopTabs` | 首页顶部 Tab 精简 |
| `cleanBottomBar` | 底栏精简（仅首页 / 动态 / 我的） |
| `cleanMinePage` | 个人中心精简 |
| `cleanSkin` | 移除启动装扮推广 |
| `hideSearchTrending` | 隐藏搜索热搜与默认搜索词 |
| `liveNoShopping` | 直播间去带货小黄车 |
| `dynamicUpList` | 动态顶部最常访问 UP 主栏（`show` / `liveOnly` / `hide`） |
| `commentAd` | 评论区广告卡片过滤 |
| `purifyTopComment` | 置顶评论商业推广过滤（仅匹配 `b23.tv/cm`、`b23.tv/mall` 或商业 App 跳转元数据，不按普通关键词误杀） |
| `preview` / `interaction` / `filler` / `padding` / `music_offtopic` | 其余五种空降类别 |
| `diagnostics` | 安全诊断日志（不输出用户隐私与视频 ID） |

## 构建与测试

```bash
npm run build
npm test
```

## 许可

本分支新增构建逻辑使用 MIT 协议；旧版历史位于 `main` 分支。
