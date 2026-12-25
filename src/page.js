// Pure JSON page cleaner. Never mutates vip, vip_type, payment, privacy, or playback rights.
function cleanPage(path, doc, cfg) {
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
  if (!isObj(doc) || !isObj(cfg) || !own(doc, 'data') || (own(doc, 'code') && doc.code !== 0)) {
    return false;
  }
  const d = doc.data;
  const on = k => own(cfg, k) && (cfg[k] === true || cfg[k] === 'true');
  const isAd = v => isObj(v) && (v.is_ad === true || v.is_ad === 1 || isObj(v.ad_info));
  let changed = false;

  function prune(parent, key, remove) {
    if (!isObj(parent) || !Array.isArray(parent[key])) return false;
    const list = parent[key];
    const kept = list.filter(v => !isObj(v) || !remove(v));
    if (kept.length === list.length) return false;
    parent[key] = kept;
    changed = true;
    return true;
  }
  function clearArr(parent, key) {
    if (isObj(parent) && Array.isArray(parent[key]) && parent[key].length) {
      parent[key] = [];
      changed = true;
    }
  }
  function discard(parent, key) {
    if (isObj(parent) && own(parent, key) && (isObj(parent[key]) || Array.isArray(parent[key]))) {
      delete parent[key];
      changed = true;
    }
  }
  function setVal(parent, key, val) {
    if (isObj(parent) && own(parent, key) && parent[key] !== val) {
      parent[key] = val;
      changed = true;
    }
  }
  function nullOutValues(target) {
    if (!isObj(target)) return;
    for (const k of Object.keys(target)) {
      if (target[k] !== null) {
        target[k] = null;
        changed = true;
      }
    }
  }

  if (path === '/x/v2/search/square') {
    const cleanAd = on('searchAd');
    const hideTrend = on('hideSearchTrending');
    if (!cleanAd && !hideTrend) return false;
    prune(doc, 'data', m => {
      if (m.type === 'history') return false;
      if (hideTrend && ['trending', 'recommend', 'hot_search', 'find'].includes(m.type)) {
        return true;
      }
      if (cleanAd && (m.type === 'ad' || isAd(m))) return true;
      if (cleanAd && (m.type === 'trending' || m.type === 'recommend')) {
        prune(m.data, 'list', isAd);
      }
      return false;
    });
    return changed;
  }

  if (!isObj(d)) return false;

  switch (path) {
    case '/x/v2/splash/show':
    case '/x/v2/splash/event/list2':
    case '/x/v2/splash/list':
      if (!on('splash')) return false;
      clearArr(d, 'show');
      clearArr(d, 'event_list');
      if (path === '/x/v2/splash/list') {
        [
          'list',
          'ad_list',
          'preload',
          'keep_ids',
          'query_list',
          'splash_list',
          'force_list',
          'brand_list',
          'material_list',
          'card_list',
          'topview_list',
          'top_view_list',
        ].forEach(k => clearArr(d, k));
        setVal(d, 'max_time', 0);
        setVal(d, 'min_interval', 31536000);
        setVal(d, 'pull_interval', 31536000);
      }
      break;

    case '/x/v2/feed/index': {
      const cleanAd = on('feedAd');
      const pureVideo = on('feedPureVideo');
      if (!cleanAd && !pureVideo) return false;
      prune(d, 'items', card => {
        if (
          cleanAd &&
          (isAd(card) ||
            ['cm_v1', 'cm_v2'].includes(card.card_type) ||
            ['ad_av', 'ad_web_s', 'vertical_ad_live', 'vertical_ad_av', 'vertical_ad_picture'].includes(
              card.card_goto
            ))
        ) {
          return true;
        }
        if (pureVideo) {
          if (card.card_goto !== 'av' || Array.isArray(card.banner_item)) return true;
        } else if (cleanAd) {
          return (
            prune(card, 'banner_item', isAd) &&
            !card.banner_item.length &&
            card.card_goto === 'banner'
          );
        }
        return false;
      });
      break;
    }

    case '/x/v2/feed/index/story':
      if (!on('feedAd')) return false;
      prune(d, 'items', card => {
        if (
          isAd(card) ||
          ['cm_v1', 'cm_v2'].includes(card.card_type) ||
          ['ad_av', 'ad_web_s', 'vertical_ad_live', 'vertical_ad_av', 'vertical_ad_picture'].includes(
            card.card_goto
          )
        ) {
          return true;
        }
        discard(card, 'story_cart_icon');
        discard(card, 'free_flow_toast');
        return false;
      });
      break;

    case '/x/resource/show/tab/v2': {
      const cleanTop = on('cleanTopTabs');
      const cleanBot = on('cleanBottomBar');
      if (!cleanTop && !cleanBot) return false;
      if (cleanTop) {
        const coreTabPrefixes = [
          'bilibili://live/home',
          'bilibili://pegasus/promo',
          'bilibili://pegasus/hottopic',
          'bilibili://pgc/bangumi',
          'bilibili://pgc/cinema',
          'bilibili://pgc/home',
        ];
        prune(d, 'tab', t => {
          if (isAd(t)) return true;
          if (t.default_selected === 1) return false;
          const uri = typeof t.uri === 'string' ? t.uri : '';
          if (uri.startsWith('bilibili://following/home_activity_tab/')) return true;
          if (/mall|game|promo_activity|blackboard\/era/i.test(uri)) return true;
          return uri !== '' && !coreTabPrefixes.some(p => uri.startsWith(p));
        });
        prune(d, 'top', t => {
          const uri = typeof t.uri === 'string' ? t.uri : '';
          return isAd(t) || uri !== 'bilibili://link/im_home';
        });
        clearArr(d.top_left, 'bubbles');
      }
      if (cleanBot) {
        const allowedBottom = new Set([
          'bilibili://main/home/',
          'bilibili://following/home/',
          'bilibili://user_center/',
        ]);
        prune(d, 'bottom', b => {
          const uri = typeof b.uri === 'string' ? b.uri : '';
          return !allowedBottom.has(uri);
        });
      }
      break;
    }

    case '/x/v2/account/mine':
    case '/x/v2/account/mine/ipad': {
      if (!on('cleanMinePage')) return false;
      const showCreator =
        !own(cfg, 'showCreatorHub') || (cfg.showCreatorHub !== false && cfg.showCreatorHub !== 'false');
      const promoUriRe =
        /mall|vip|game_center|:\/\/game\/|free_traffic|smallapp|cheese\/mine|blackboard\/era|reward-activity|b23\.tv\/|miniapp\.bilibili\.com/i;
      const isCreatorSection = s => {
        const title = typeof s.title === 'string' ? s.title : '';
        return title.includes('创作中心') || s.type === 'up_archive';
      };
      const isPromoItem = item => {
        if (isAd(item)) return true;
        const uri = typeof item.uri === 'string' ? item.uri : '';
        if (uri.includes('mine_wallet')) return false;
        return promoUriRe.test(uri);
      };
      const filterSectionList = key => {
        if (!Array.isArray(d[key])) return;
        prune(d, key, s => {
          if (isAd(s)) return true;
          if (!showCreator && isCreatorSection(s)) return true;
          if (Array.isArray(s.items)) {
            prune(s, 'items', isPromoItem);
            if (!s.items.length && !isCreatorSection(s)) return true;
          }
          return false;
        });
      };
      if (path === '/x/v2/account/mine') {
        filterSectionList('sections_v2');
      } else {
        ['ipad_sections', 'ipad_more_sections', 'ipad_recommend_sections', 'ipad_upper_sections'].forEach(
          filterSectionList
        );
      }
      ['mall_home', 'bubbles', 'vip_section', 'vip_section_v2', 'modular_vip_section', 'live_tip', 'answer'].forEach(k => {
        if (own(d, k) && d[k] !== undefined && d[k] !== null) {
          delete d[k];
          changed = true;
        }
      });
      setVal(d, 'use_modular_vip_section', false);
      break;
    }

    case '/x/resource/show/skin':
      if (!on('cleanSkin')) return false;
      discard(d, 'common_equip');
      break;

    case '/xlive/app-interface/v2/index/feed':
      if (!on('liveAd')) return false;
      ['card_list', 'list', 'rooms', 'items'].forEach(k =>
        prune(d, k, c =>
          isAd(c) ||
          ['ad', 'banner_card', 'banner_v2', 'activity_card_v1', 'cm_v2'].includes(
            String(c.card_type || c.type || '').toLowerCase()
          )
        )
      );
      break;

    case '/xlive/app-room/v1/index/getInfoByRoom':
    case '/xlive/app-room/v1/index/getInfoByUser': {
      const cleanAd = on('liveAd');
      const noShop = on('liveNoShopping');
      if (!cleanAd && !noShop) return false;
      if (cleanAd) {
        discard(d, 'ad_banner_info');
        discard(d, 'activity_banner_info');
        if (isAd(d.banner_info)) discard(d, 'banner_info');
      }
      if (noShop) {
        if (isObj(d.shopping_info)) setVal(d.shopping_info, 'is_show', 0);
        discard(d, 'shopping_card_info');
        if (own(d, 'big_card_info') && d.big_card_info !== null) {
          d.big_card_info = null;
          changed = true;
        }
        discard(d, 'play_together_info');
        discard(d, 'play_together_info_v2');
        nullOutValues(d.function_card);
      }
      break;
    }

    case '/xlive/e-commerce-interface/v1/ecommerce-user/get_shopping_info':
      if (!on('liveNoShopping')) return false;
      if (Object.keys(d).length) {
        doc.data = {};
        changed = true;
      }
      break;

    case '/pgc/page/channel':
    case '/ogv/page/v2/bangumi':
    case '/ogv/page/v2/cinema':
      if (!on('pgcAd')) return false;
      prune(d, 'modules', m => {
        if (m.type === 'TIP' || m.type === 'TIP_V2') return true;
        if (m.type !== 'BANNER') return false;
        return (
          prune(
            m.module_data,
            'items',
            i =>
              isAd(i) ||
              (typeof i.url === 'string' &&
                i.url.startsWith('https://www.bilibili.com/blackboard/era/'))
          ) && !m.module_data.items.length
        );
      });
      break;
  }

  return changed;
}
