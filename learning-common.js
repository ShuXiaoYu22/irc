/* ============================================================
 * 萌宠学堂 · 学习中心公共模块
 * 功能：错题本 / 错题重做 / 学习报告 / 宠物互动 / 成就系统
 * 兼容：pet_users_v1、pet_session_v1、pet_bag_v1 旧存档
 * 说明：本文件以 IIFE 包裹，不污染页面已有变量；可直接内联到各 HTML。
 * ============================================================ */
(function () {
  'use strict';

  var LS_USERS = 'pet_users_v1';
  var LS_SESSION = 'pet_session_v1';
  var LS_BAG = 'pet_bag_v1';

  var SUBJECTS = {
    math: { name: '数学', icon: '🔢' },
    chinese: { name: '语文', icon: '📖' },
    english: { name: '英语', icon: '🔤' }
  };
  var SUBJECT_KEYS = ['math', 'chinese', 'english'];

  /* ---------- 基础工具 ---------- */
  function loadUsers() {
    try { return JSON.parse(localStorage.getItem(LS_USERS) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveUsers(users) {
    try { localStorage.setItem(LS_USERS, JSON.stringify(users)); } catch (e) {}
  }
  function currentUsername() {
    try { return localStorage.getItem(LS_SESSION) || ''; } catch (e) { return ''; }
  }
  function me() {
    var u = currentUsername();
    var users = loadUsers();
    return users[u] || null;
  }
  function commit(u) {
    var users = loadUsers();
    users[u.username || currentUsername()] = u;
    saveUsers(users);
  }
  // 数值字段统一做非负整数规范化；其余字段（碎片、肥料、药水等）原样保留，避免覆盖丢失
  var BAG_NUM_FIELDS = ['dogFood', 'jerky', 'fruit', 'moodCandy',
    'tvFragment', 'phoneFragment', 'tvTicket', 'phoneTicket',
    'fertilizer', 'speedPotion', 'waterBottle', 'harvestGloves',
    'tvFrag', 'phoneFrag', 'waterCan', 'gloves'];
  function normalizeBag(b) {
    var out = {};
    if (b && typeof b === 'object') {
      Object.keys(b).forEach(function (k) { out[k] = b[k]; });
    }
    BAG_NUM_FIELDS.forEach(function (k) {
      var n = Number(out[k]);
      out[k] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    });
    return out;
  }
  function getBag() {
    var name = currentUsername();
    try {
      var all = JSON.parse(localStorage.getItem(LS_BAG) || '{}') || {};
      return normalizeBag(all[name] || {});
    } catch (e) {
      return normalizeBag({});
    }
  }
  var FARM_ITEM_KEYS = ['fertilizer', 'speedPotion', 'waterBottle', 'harvestGloves'];
  var LEGACY_BAG_ALIASES = {
    fragment: 'tvFragment',
    rareFragment: 'phoneFragment',
    tvFrag: 'tvFragment',
    phoneFrag: 'phoneFragment',
    waterCan: 'waterBottle',
    gloves: 'harvestGloves'
  };
  var DEPRECATED_BAG_KEYS = ['renameCard'];

  function saveBag(bag) {
    var name = currentUsername();
    try {
      var all = JSON.parse(localStorage.getItem(LS_BAG) || '{}') || {};
      // 合并写回：保留背包里的其它字段，只更新本次改动的键
      all[name] = Object.assign({}, all[name] || {}, bag);
      // 旧别名即使值为 0 或已迁移，也不能在合并写回时重新残留。
      Object.keys(LEGACY_BAG_ALIASES).forEach(function (oldKey) {
        delete all[name][oldKey];
      });
      // 改名卡已下线，不再作为背包道具保留。
      DEPRECATED_BAG_KEYS.forEach(function (oldKey) {
        delete all[name][oldKey];
      });
      localStorage.setItem(LS_BAG, JSON.stringify(all));
    } catch (e) {}
  }

  // 旧背包键一次性迁移；其它未识别字段继续保留。
  function migrateLegacyBag(u) {
    u = u || me();
    if (!u) return false;
    var L = ensureLearning(u);
    var bag = getBag();
    var changed = false;
    Object.keys(LEGACY_BAG_ALIASES).forEach(function (oldKey) {
      if (Object.prototype.hasOwnProperty.call(bag, oldKey)) {
        var n = Number(bag[oldKey]);
        if (Number.isFinite(n) && n > 0) {
          var target = LEGACY_BAG_ALIASES[oldKey];
          bag[target] = (Number(bag[target]) || 0) + Math.floor(n);
        }
        delete bag[oldKey];
        changed = true;
      }
    });
    DEPRECATED_BAG_KEYS.forEach(function (oldKey) {
      if (Object.prototype.hasOwnProperty.call(bag, oldKey)) {
        delete bag[oldKey];
        changed = true;
      }
    });
    if (changed) saveBag(bag);
    L.migration.bag = true;
    commit(u);
    return changed;
  }

  // 旧农场存档中的道具迁移到 pet_bag_v1；只迁移一次，避免重复扣减。
  function migrateFarmItems(u) {
    u = u || me();
    if (!u) return false;
    var L = ensureLearning(u);
    if (L.migration.farmItems) return false;
    var bag = getBag();
    var changed = false;
    var sources = [];
    if (u.farm && typeof u.farm === 'object') sources.push(u.farm);
    var rawFarm = null;
    try {
      rawFarm = JSON.parse(localStorage.getItem('pet_farm_v1') || '{}');
      if (rawFarm && typeof rawFarm === 'object') {
        var name = currentUsername();
        if (name && rawFarm[name] && typeof rawFarm[name] === 'object') sources.push(rawFarm[name]);
        var hasGlobalFarmItem = FARM_ITEM_KEYS.some(function (k) { return Number(rawFarm[k]) > 0; });
        if (hasGlobalFarmItem) sources.push(rawFarm);
      }
    } catch (e) {}
    var migratedItems = {};
    var deletedAny = false;
    sources.forEach(function (src) {
      FARM_ITEM_KEYS.forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) return;
        // 按来源优先级只取一次有效数量；同一键在其它旧来源中再出现时不再累加。
        if (!migratedItems[k]) {
          var n = Number(src[k]);
          if (Number.isFinite(n) && n > 0) {
            bag[k] = (Number(bag[k]) || 0) + Math.floor(n);
            migratedItems[k] = true;
            changed = true;
          }
        }
        // 农场存档不再持有道具数量；迁移后删除，避免后续重复读取或重复扣减。
        delete src[k];
        deletedAny = true;
      });
    });
    if (changed) saveBag(bag);
    if (rawFarm && deletedAny) {
      try { localStorage.setItem('pet_farm_v1', JSON.stringify(rawFarm)); } catch (e) {}
    }
    L.migration.farmItems = true;
    commit(u);
    return changed;
  }

  function getLegacyFarmRecord() {
    try {
      var raw = JSON.parse(localStorage.getItem('pet_farm_v1') || '{}');
      if (!raw || typeof raw !== 'object') return null;
      var name = currentUsername();
      if (name && raw[name] && typeof raw[name] === 'object') return raw[name];
      if (Array.isArray(raw.plots) || Number.isFinite(Number(raw.coins))) return raw;
    } catch (e) {}
    return null;
  }

  // 仅在当前账号缺少有效金币字段时，把旧农场独立金币补入 pet.coins。
  // 已有有效 pet.coins（包括 0）时不自动相加，避免重复入账。
  function migrateLegacyFarmCoins(u) {
    u = u || me();
    if (!u) return false;
    var L = ensureLearning(u);
    if (L.migration.legacyFarmCoins) return false;
    var rec = getLegacyFarmRecord();
    var legacyCoins = rec ? Number(rec.coins) : NaN;
    var accountFarmCoins = u.farm ? Number(u.farm.coins) : NaN;
    // 当前账号 farm 字段优先；旧 pet_farm_v1 仅作为兜底迁移来源。
    var oldCoins = Number.isFinite(accountFarmCoins) && accountFarmCoins > 0
      ? accountFarmCoins
      : legacyCoins;
    var currentCoins = u.pet ? Number(u.pet.coins) : NaN;
    var changed = false;
    if (Number.isFinite(oldCoins) && oldCoins > 0 && (!Number.isFinite(currentCoins) || currentCoins < 0)) {
      u.pet = u.pet || {};
      u.pet.coins = oldCoins;
      changed = true;
    }
    // 无论是否补值，农场存档都不再作为金币权威来源。
    if (u.farm && Object.prototype.hasOwnProperty.call(u.farm, 'coins')) {
      delete u.farm.coins;
      changed = true;
    }
    L.migration.legacyFarmCoins = true;
    if (changed) commit(u);
    return changed;
  }
function enterFarm(){
  const u = me();

  if(!u || !u.pet){
    toast("请先登录");
    return;
  }

  if(Number(u.pet.level) < 50){
    toast("宠物达到 50 级才能进入农场，当前 Lv." + u.pet.level);
    return;
  }

  location.href = "farm.html";
}
  // 旧版完整农场状态（经验、等级、地块、仓库）只在当前账号没有有效地块时迁移。
  function migrateLegacyFarmState(u) {
    u = u || me();
    if (!u) return false;
    var L = ensureLearning(u);
    if (L.migration.legacyFarmState) return false;
    var rec = getLegacyFarmRecord();
    var currentFarm = u.farm && typeof u.farm === 'object' ? u.farm : {};
    var hasCurrentPlots = Array.isArray(currentFarm.plots) && currentFarm.plots.length > 0;
    var changed = false;
    if (rec && !hasCurrentPlots && Array.isArray(rec.plots) && rec.plots.length > 0) {
      // 保留当前账号 farm 中已有的其它字段；仅补入缺失或无效的旧农场数据。
      if (!Number.isFinite(Number(currentFarm.exp)) && Number.isFinite(Number(rec.exp))) {
        currentFarm.exp = Number(rec.exp) || 0;
        changed = true;
      }
      if (!Number.isFinite(Number(currentFarm.level)) && Number.isFinite(Number(rec.level))) {
        currentFarm.level = Math.max(1, Math.floor(Number(rec.level) || 1));
        changed = true;
      }
      if (!Number.isFinite(Number(currentFarm.selectedCrop)) && Number.isFinite(Number(rec.selectedCrop))) {
        currentFarm.selectedCrop = Number(rec.selectedCrop) || 1;
        changed = true;
      }
      var currentWarehouse = currentFarm.warehouse && typeof currentFarm.warehouse === 'object' ? currentFarm.warehouse : null;
      if (!currentWarehouse || Object.keys(currentWarehouse).length === 0) {
        currentFarm.warehouse = rec.warehouse && typeof rec.warehouse === 'object' ? rec.warehouse : {};
        changed = true;
      }
      currentFarm.plots = rec.plots;
      changed = true;
      u.farm = currentFarm;
    }
    L.migration.legacyFarmState = true;
    if (changed) commit(u);
    return changed;
  }

  function migrateAll() {
    var u = me();
    if (!u) return;
    migrateLegacyBag(u);
    // 先迁移农场道具，避免旧农场状态合并时覆盖当前账号 farm 中尚未迁出的道具键。
    migrateFarmItems(u);
    migrateLegacyFarmCoins(u);
    migrateLegacyFarmState(u);
  }

  function getBagCount(type) {
    migrateAll();
    return Number(getBag()[type]) || 0;
  }

  // 所有页面的道具消耗统一走 pet_bag_v1；调用方应先完成业务校验。
  function consumeBagItem(type, count) {
    count = Math.max(1, Math.floor(Number(count) || 1));
    migrateAll();
    var bag = getBag();
    if ((Number(bag[type]) || 0) < count) return false;
    bag[type] = (Number(bag[type]) || 0) - count;
    saveBag(bag);
    return true;
  }

  function clamp100(v) { return Math.max(0, Math.min(100, Number(v) || 0)); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return dateStr(new Date()); }
  function yesterdayStr() { var d = new Date(); d.setDate(d.getDate() - 1); return dateStr(d); }
  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { alert(msg); return; }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  /* 饥饿度随时间自然下降（与主页一致：6 小时掉完） */
  function normalizeHunger(pet) {
    if (!pet) return;
    if (pet.hungerUpdatedAt) {
      var elapsed = Date.now() - pet.hungerUpdatedAt;
      var drop = elapsed / (6 * 60 * 60 * 1000) * 100;
      pet.hunger = clamp100((pet.hunger || 0) - drop);
      if (pet.hunger <= 0) pet.hunger = 0;
    }
  }

  /* ---------- 学习数据结构（旧账号自动补默认值） ---------- */
  function ensureLearning(u) {
    if (!u) return null;
    if (!u.learning) u.learning = {};
    var L = u.learning;
    if (!L.stats) L.stats = {};
    SUBJECT_KEYS.forEach(function (k) {
      if (!L.stats[k]) L.stats[k] = { total: 0, correct: 0, streak: 0, best: 0, lastDate: '', days: 0 };
    });
    if (!L.daily) L.daily = {};
    if (!L.wrong) L.wrong = {};
    SUBJECT_KEYS.forEach(function (k) { if (!Array.isArray(L.wrong[k])) L.wrong[k] = []; });
    if (!L.achievements) L.achievements = {};
    if (!L.mastered) L.mastered = { math: 0, chinese: 0, english: 0 };
    if (!L.petInteract) L.petInteract = { feed: 0, play: 0, candy: 0, lastPlay: 0 };
    if (!L.events) L.events = { wheel: 0, plant: 0, harvest: 0, sell: 0, itemUse: 0 };
    if (!L.migration) L.migration = { bag: false, farmItems: false, legacyFragments: false, legacyFarmCoins: false, legacyFarmState: false };
    return L;
  }

  function totalCorrect(u) {
    var L = ensureLearning(u);
    return SUBJECT_KEYS.reduce(function (s, k) { return s + (L.stats[k].correct || 0); }, 0);
  }
  function totalAnswered(u) {
    var L = ensureLearning(u);
    return SUBJECT_KEYS.reduce(function (s, k) { return s + (L.stats[k].total || 0); }, 0);
  }
  function masteredTotal(u) {
    var L = ensureLearning(u);
    return SUBJECT_KEYS.reduce(function (s, k) { return s + (L.mastered[k] || 0); }, 0);
  }
  function wrongTotal(u, subject) {
    var L = ensureLearning(u);
    if (subject) return (L.wrong[subject] || []).length;
    return SUBJECT_KEYS.reduce(function (s, k) { return s + L.wrong[k].length; }, 0);
  }

  /* 题目去重签名：保留数学可视化字段与英语朗读字段 */
  function qSig(subject, q) {
    var extra = '';
    if (q.clock) extra += '|clock' + JSON.stringify(q.clock);
    if (q.money) extra += '|money' + JSON.stringify(q.money);
    if (q.shapeOptions) extra += '|shape' + q.shapeOptions.join(',');
    if (q.speak) extra += '|speak' + q.speak;
    return subject + '|' + String(q.q) + '|' + String(q.ans) + extra;
  }

  /* ---------- 成就定义 ---------- */
  var ACHIEVEMENTS = [
    { id: 'first_correct', icon: '🌱', name: '初露锋芒', desc: '答对第 1 道题',
      test: function (u) { return totalCorrect(u) >= 1; },
      prog: function (u) { return [Math.min(totalCorrect(u), 1), 1]; } },
    { id: 'correct_50', icon: '📚', name: '小有所成', desc: '累计答对 50 道题',
      test: function (u) { return totalCorrect(u) >= 50; },
      prog: function (u) { return [Math.min(totalCorrect(u), 50), 50]; } },
    { id: 'correct_200', icon: '🎓', name: '答题达人', desc: '累计答对 200 道题',
      test: function (u) { return totalCorrect(u) >= 200; },
      prog: function (u) { return [Math.min(totalCorrect(u), 200), 200]; } },
    { id: 'total_100', icon: '✍️', name: '百题斩', desc: '累计答题 100 道',
      test: function (u) { return totalAnswered(u) >= 100; },
      prog: function (u) { return [Math.min(totalAnswered(u), 100), 100]; } },
    { id: 'streak_10', icon: '🔥', name: '连对十题', desc: '一次连续答对 10 题',
      test: function (u, c) { return (c.streak || 0) >= 10; },
      prog: function (u, c) { return [Math.min(c.streak || 0, 10), 10]; } },
    { id: 'all_subjects', icon: '🌈', name: '全科小能手', desc: '语数英三科都答对过',
      test: function (u) { var L = ensureLearning(u); return SUBJECT_KEYS.every(function (k) { return L.stats[k].correct > 0; }); },
      prog: function (u) { var L = ensureLearning(u); var n = SUBJECT_KEYS.filter(function (k) { return L.stats[k].correct > 0; }).length; return [n, 3]; } },
    { id: 'math_50', icon: '🔢', name: '数学小能手', desc: '数学累计答对 50 题',
      test: function (u) { return ensureLearning(u).stats.math.correct >= 50; },
      prog: function (u) { return [Math.min(ensureLearning(u).stats.math.correct, 50), 50]; } },
    { id: 'chinese_50', icon: '📖', name: '语文小能手', desc: '语文累计答对 50 题',
      test: function (u) { return ensureLearning(u).stats.chinese.correct >= 50; },
      prog: function (u) { return [Math.min(ensureLearning(u).stats.chinese.correct, 50), 50]; } },
    { id: 'english_50', icon: '🔤', name: '英语小能手', desc: '英语累计答对 50 题',
      test: function (u) { return ensureLearning(u).stats.english.correct >= 50; },
      prog: function (u) { return [Math.min(ensureLearning(u).stats.english.correct, 50), 50]; } },
    { id: 'wrong_master_10', icon: '📕', name: '错题克星', desc: '累计攻克 10 道错题',
      test: function (u) { return masteredTotal(u) >= 10; },
      prog: function (u) { return [Math.min(masteredTotal(u), 10), 10]; } },
    { id: 'checkin_7', icon: '📅', name: '坚持一周', desc: '连续签到 7 天',
      test: function (u) { return u.checkin && (u.checkin.streak || 0) >= 7; },
      prog: function (u) { return [Math.min((u.checkin && u.checkin.streak) || 0, 7), 7]; } },
    { id: 'feed_10', icon: '🍖', name: '贴心饲养员', desc: '累计喂食 10 次',
      test: function (u) { return ensureLearning(u).petInteract.feed >= 10; },
      prog: function (u) { return [Math.min(ensureLearning(u).petInteract.feed, 10), 10]; } },
    { id: 'play_10', icon: '🎾', name: '最佳玩伴', desc: '累计陪宠物玩耍 10 次',
      test: function (u) { return ensureLearning(u).petInteract.play >= 10; },
      prog: function (u) { return [Math.min(ensureLearning(u).petInteract.play, 10), 10]; } },
    { id: 'level_5', icon: '⭐', name: '成长之星', desc: '宠物达到 5 级',
      test: function (u) { return u.pet && (u.pet.level || 1) >= 5; },
      prog: function (u) { return [Math.min((u.pet && u.pet.level) || 1, 5), 5]; } },
    { id: 'coins_500', icon: '🪙', name: '小小富翁', desc: '同时拥有 500 金币',
      test: function (u) { return u.pet && (u.pet.coins || 0) >= 500; },
      prog: function (u) { return [Math.min((u.pet && u.pet.coins) || 0, 500), 500]; } },
    { id: 'wheel_10', icon: '🎡', name: '幸运转盘', desc: '累计转动转盘 10 次',
      test: function (u) { return ensureLearning(u).events.wheel >= 10; },
      prog: function (u) { return [Math.min(ensureLearning(u).events.wheel, 10), 10]; } },
    { id: 'plant_20', icon: '🌱', name: '勤劳播种', desc: '累计种植 20 次',
      test: function (u) { return ensureLearning(u).events.plant >= 20; },
      prog: function (u) { return [Math.min(ensureLearning(u).events.plant, 20), 20]; } },
    { id: 'harvest_20', icon: '🧺', name: '丰收时刻', desc: '累计收获 20 次',
      test: function (u) { return ensureLearning(u).events.harvest >= 20; },
      prog: function (u) { return [Math.min(ensureLearning(u).events.harvest, 20), 20]; } },
    { id: 'sell_50', icon: '💰', name: '农场商人', desc: '累计出售 50 次作物',
      test: function (u) { return ensureLearning(u).events.sell >= 50; },
      prog: function (u) { return [Math.min(ensureLearning(u).events.sell, 50), 50]; } },
    { id: 'item_use_10', icon: '🧪', name: '道具达人', desc: '累计使用 10 次道具',
      test: function (u) { return ensureLearning(u).events.itemUse >= 10; },
      prog: function (u) { return [Math.min(ensureLearning(u).events.itemUse, 10), 10]; } }
  ];

  function checkAchievements(u, ctx) {
    var L = ensureLearning(u);
    ctx = ctx || {};
    var newly = [];
    ACHIEVEMENTS.forEach(function (a) {
      if (L.achievements[a.id]) return;
      var ok = false;
      try { ok = !!a.test(u, ctx); } catch (e) { ok = false; }
      if (ok) {
        L.achievements[a.id] = Date.now();
        newly.push(a);
      }
    });
    if (newly.length) commit(u);
    return newly;
  }

  function notifyAchievements(list) {
    (list || []).forEach(function (a, i) {
      setTimeout(function () {
        toast('🏆 解锁成就：' + a.icon + ' ' + a.name);
      }, 250 + i * 450);
    });
  }

  // 转盘、种植、收获、出售、道具使用等真实成功动作统一埋点。
  function recordEvent(type, count, u) {
    u = u || me();
    if (!u || !type) return [];
    var L = ensureLearning(u);
    L.events[type] = (Number(L.events[type]) || 0) + Math.max(1, Math.floor(Number(count) || 1));
    var newly = checkAchievements(u, { event: type });
    commit(u);
    updateBadge();
    refreshPetStatus();
    notifyAchievements(newly);
    return newly;
  }

  /* ---------- 答题记录（统计 / 错题 / 成就） ---------- */
  function recordAnswer(subject, q, correct, ctx, u) {
    ctx = ctx || {};
    // 优先使用页面传入的当前用户对象，避免页面随后 commit 旧对象时覆盖刚写入的 learning
    u = u || me();
    if (!u || !u.pet || !q) return { unlocked: [], removedId: null };
    var L = ensureLearning(u);
    var st = L.stats[subject];
    st.total++;
    if (correct) st.correct++;

    var d = todayStr();
    if (!L.daily[d]) L.daily[d] = { math: { t: 0, c: 0 }, chinese: { t: 0, c: 0 }, english: { t: 0, c: 0 } };
    if (!L.daily[d][subject]) L.daily[d][subject] = { t: 0, c: 0 };
    L.daily[d][subject].t++;
    if (correct) L.daily[d][subject].c++;

    if (st.lastDate !== d) {
      st.streak = (st.lastDate === yesterdayStr()) ? (st.streak || 0) + 1 : 1;
      st.days = (st.days || 0) + 1;
      st.lastDate = d;
    }
    if (correct) st.best = Math.max(st.best || 0, ctx.streak || 0);

    var removedId = null;
    var sig = qSig(subject, q);
    var list = L.wrong[subject];
    if (correct) {
      var idx = -1;
      for (var i = 0; i < list.length; i++) { if (list[i].sig === sig) { idx = i; break; } }
      if (idx >= 0) {
        removedId = list[idx].id;
        list.splice(idx, 1);
        L.mastered[subject] = (L.mastered[subject] || 0) + 1;
        if (typeof quiz !== 'undefined' && quiz && quiz.mode === 'wrong') {
          quiz.wrongMasteredThisRound = (Number(quiz.wrongMasteredThisRound) || 0) + 1;
        }
      }
    } else {
      var ex = null;
      for (var j = 0; j < list.length; j++) { if (list[j].sig === sig) { ex = list[j]; break; } }
      if (ex) {
        ex.wrongCount = (ex.wrongCount || 1) + 1;
        ex.lastWrongAt = Date.now();
      } else {
        list.unshift({
          id: 'w_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
          sig: sig,
          subject: subject,
          q: JSON.parse(JSON.stringify(q)),
          ans: q.ans,
          addedAt: Date.now(),
          lastWrongAt: Date.now(),
          wrongCount: 1
        });
      }
    }

    var unlocked = checkAchievements(u, ctx);
    commit(u);
    updateBadge();
    return { unlocked: unlocked, removedId: removedId };
  }

  /* ---------- 错题本 ---------- */
  function removeWrong(subject, id) {
    var u = me();
    if (!u) return;
    var L = ensureLearning(u);
    var list = L.wrong[subject] || [];
    L.wrong[subject] = list.filter(function (it) { return it.id !== id; });
    commit(u);
    updateBadge();
    rerender();
  }

  function startWrong(subject, singleId) {
    var u = me();
    if (!u) return;
    var L = ensureLearning(u);
    var list = (L.wrong[subject] || []).slice();
    if (singleId) list = list.filter(function (it) { return it.id === singleId; });
    if (!list.length) { toast('🎉 这一科暂时没有错题'); setMode('wrong'); return; }

    // 学习中心等没有答题引擎的页面：跳转回对应学科页重做
    if (typeof quiz === 'undefined' || typeof nextQuestion !== 'function') {
      var url = subject + '.html?redo=1';
      if (singleId) url += '&id=' + encodeURIComponent(singleId);
      location.href = url;
      return;
    }
    quiz.mode = 'wrong';
    quiz.wrongQueue = list.map(function (it) { return { id: it.id, q: it.q, done: false }; });
    quiz.wrongIndex = 0;
    quiz.wrongMasteredThisRound = 0;
    quiz.wrongTotalRound = list.length;
    syncModeUI('wrong');
    if (typeof nextQuestion === 'function') nextQuestion();
  }

  function showWrongFinished() {
    var card = document.getElementById('quizCard');
    if (!card) return;
    var u = me();
    var L = ensureLearning(u);
    var subj = currentSubject();
    var left = subj ? (L.wrong[subj] || []).length : wrongTotal(u);
    var mastered = subj ? (L.mastered[subj] || 0) : masteredTotal(u);
    var round = (typeof quiz !== 'undefined' && quiz && Number(quiz.wrongMasteredThisRound)) || 0;
    var roundTotal = (typeof quiz !== 'undefined' && quiz && Number(quiz.wrongTotalRound)) || 0;
    card.innerHTML =
      '<div class="ln-done">' +
      '<div class="big">🎉</div>' +
      '<h3>本轮错题重做完成！</h3>' +
      '<p>本轮攻克 <b>' + round + '</b>' + (roundTotal ? ' / ' + roundTotal : '') + ' 道错题；累计已攻克 <b>' + mastered + '</b> 道，还剩 <b>' + left + '</b> 道。</p>' +
      '<div class="ln-actions" style="justify-content:center;margin-top:16px">' +
      '<button class="ln-btn" onclick="Learn.setMode(\'wrong\')">📕 返回错题本</button>' +
      '<button class="ln-btn ghost" onclick="Learn.setMode(\'quiz\')">✏️ 继续练习</button>' +
      '</div></div>';
  }

  /* ---------- 宠物互动 ---------- */
  function afterPetUI(u) {
    // 优先调用页面自己的整页渲染（主页/学习中心）；否则按当前模式重绘面板，避免嵌套重复卡片
    if (typeof render === 'function') { try { render(); } catch (e) {} }
    else if (typeof rerender === 'function') { try { rerender(); } catch (e) {} }
    else {
      var panel = document.getElementById('petPanel');
      if (panel) renderPet(panel);
    }
    if (typeof refreshHeader === 'function') { try { refreshHeader(); } catch (e) {} }
  }

  function petAction(type) {
    var u = me();
    if (!u || !u.pet) return;
    migrateAll();
    u = me();
    var L = ensureLearning(u);
    var bag = getBag();
    normalizeHunger(u.pet);

    if (type === 'play') {
      if (u.pet.hunger < 10) { toast('宠物饿坏啦，先喂点东西吧🍖'); return; }
      if ((u.pet.mood || 0) >= 100) { toast('宠物现在心情超好，不用再玩啦'); return; }
      u.pet.mood = clamp100((u.pet.mood || 0) + 8);
      u.pet.hunger = clamp100((u.pet.hunger || 0) - 4);
      u.pet.hungerUpdatedAt = Date.now();
      L.petInteract.play++;
      L.petInteract.lastPlay = Date.now();
      toast('🎾 陪' + u.pet.name + '玩了一会儿，心情 +8');
    } else if (type === 'candy') {
      if ((bag.moodCandy || 0) <= 0) { toast('没有心情糖了，去转盘或仓库看看吧'); return; }
      if ((u.pet.mood || 0) >= 100) { toast('心情已经满啦'); return; }
      bag.moodCandy--;
      saveBag(bag);
      u.pet.mood = clamp100((u.pet.mood || 0) + 20);
      L.petInteract.candy++;
      toast('🍬 喂了一颗心情糖，心情 +20');
    } else if (type === 'dogFood' || type === 'jerky' || type === 'fruit') {
      var foods = { dogFood: { name: '狗粮', v: 35 }, jerky: { name: '肉干', v: 60 }, fruit: { name: '水果', v: 25 } };
      var f = foods[type];
      if ((bag[type] || 0) <= 0) { toast('没有' + f.name + '了'); return; }
      if (u.pet.hunger >= 100) { toast('宠物已经吃饱啦'); return; }
      bag[type]--;
      saveBag(bag);
      u.pet.hunger = clamp100((u.pet.hunger || 0) + f.v);
      u.pet.hungerUpdatedAt = Date.now();
      L.petInteract.feed++;
      toast('🍖 喂了' + f.name + '，饱食 +' + f.v);
    } else {
      return;
    }

    var unlocked = checkAchievements(u, { pet: true });
    commit(u);
    afterPetUI(u);
    updateBadge();
    refreshPetStatus();
    unlocked.forEach(function (a) { setTimeout(function () { toast('🏆 成就解锁：' + a.icon + ' ' + a.name); }, 600); });
  }

  /* 主页已有喂食/签到逻辑的轻量挂钩（不重复扣道具） */
  function afterPetAction(type, u) {
    if (!u) u = me();
    if (!u) return;
    var L = ensureLearning(u);
    if (type === 'feed') L.petInteract.feed++;
    if (type === 'candy') L.petInteract.candy++;
    var unlocked = checkAchievements(u, { pet: true });
    commit(u);
    updateBadge();
    refreshPetStatus();
    unlocked.forEach(function (a) { setTimeout(function () { toast('🏆 成就解锁：' + a.icon + ' ' + a.name); }, 600); });
  }
  function afterCheckin(u) {
    if (!u) u = me();
    if (!u) return;
    ensureLearning(u);
    var unlocked = checkAchievements(u, { checkin: true });
    commit(u);
    unlocked.forEach(function (a) { setTimeout(function () { toast('🏆 成就解锁：' + a.icon + ' ' + a.name); }, 600); });
  }

  /* ---------- 面板：错题本 ---------- */
  function renderWrongBook(container, subject) {
    var u = me();
    if (!u) { container.innerHTML = ''; return; }
    var L = ensureLearning(u);
    var subs = subject ? [subject] : SUBJECT_KEYS;
    var total = 0, mastered = 0;
    subs.forEach(function (k) { total += L.wrong[k].length; mastered += L.mastered[k] || 0; });

    var html = '<div class="ln-card" style="margin-bottom:16px">' +
      '<h4>📕 错题本' + (subject ? ' · ' + SUBJECTS[subject].name : '（全部学科）') + '</h4>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin:10px 0 4px">' +
      '<span class="ln-stat" style="flex:1;min-width:130px;margin:0">待攻克 <b>' + total + '</b></span>' +
      '<span class="ln-stat" style="flex:1;min-width:130px;margin:0">已攻克 <b>' + mastered + '</b></span>' +
      '</div>';
    if (subject) {
      html += '<div class="ln-actions" style="margin-top:12px">' +
        '<button class="ln-btn" ' + (total ? '' : 'disabled') + ' onclick="Learn.startWrong(\'' + subject + '\')">🔁 开始全部重做</button>' +
        '</div>';
    }
    html += '</div>';

    if (!total) {
      html += '<div class="ln-empty">🎉 还没有错题，继续保持！<br>答错的题目会自动收录到这里。</div>';
      container.innerHTML = html;
      return;
    }

    subs.forEach(function (k) {
      var list = L.wrong[k];
      if (!list.length) return;
      html += '<h4 style="margin:18px 0 10px">' + SUBJECTS[k].icon + ' ' + SUBJECTS[k].name + '（' + list.length + '）</h4>';
      list.forEach(function (it) {
        html += '<div class="ln-wrong-item">' +
          '<div class="ln-wrong-q">' + esc(it.q && it.q.q) + '</div>' +
          '<div class="ln-wrong-meta">' +
          '<span class="ln-tag">' + SUBJECTS[k].icon + SUBJECTS[k].name + '</span>' +
          '<span>正确答案：<span class="ln-ans">' + esc(it.ans) + '</span></span>' +
          '<span>错 ' + (it.wrongCount || 1) + ' 次</span>' +
          '<span>' + fmtTime(it.lastWrongAt || it.addedAt) + '</span>' +
          '</div>' +
          '<div class="ln-actions">' +
          '<button class="ln-btn" onclick="Learn.startWrong(\'' + k + '\',\'' + it.id + '\')">🔁 重做此题</button>' +
          '<button class="ln-btn danger" onclick="Learn.removeWrong(\'' + k + '\',\'' + it.id + '\')">移除</button>' +
          '</div></div>';
      });
    });
    container.innerHTML = html;
  }

  /* ---------- 面板：学习报告 ---------- */
  function renderReport(container, subject) {
    var u = me();
    if (!u) { container.innerHTML = ''; return; }
    var L = ensureLearning(u);
    var subs = subject ? [subject] : SUBJECT_KEYS;
    var T = 0, C = 0;
    subs.forEach(function (k) { T += L.stats[k].total; C += L.stats[k].correct; });
    var acc = T ? Math.round(C / T * 100) : 0;
    var wrong = subs.reduce(function (s, k) { return s + L.wrong[k].length; }, 0);
    var mastered = subs.reduce(function (s, k) { return s + (L.mastered[k] || 0); }, 0);

    var html = '<div class="ln-grid" style="margin-bottom:16px">' +
      statCard('答题总数', T, '✍️') +
      statCard('答对题数', C, '✅') +
      statCard('正确率', acc + '%', '🎯') +
      statCard('待攻克错题', wrong, '📕') +
      statCard('已攻克错题', mastered, '🏆') +
      '</div>';

    // 近 7 天趋势
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      var key = dateStr(d);
      var rec = L.daily[key] || {};
      var t = 0, c = 0;
      subs.forEach(function (k) { t += (rec[k] && rec[k].t) || 0; c += (rec[k] && rec[k].c) || 0; });
      days.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), t: t, c: c });
    }
    var maxT = Math.max(1, Math.max.apply(null, days.map(function (x) { return x.t; })));
    html += '<div class="ln-card" style="margin-bottom:16px"><h4>📈 近 7 天答题趋势</h4><div class="ln-chart">';
    days.forEach(function (x) {
      var h1 = Math.round(x.t / maxT * 100);
      var h2 = Math.round(x.c / maxT * 100);
      html += '<div class="ln-col"><div class="bars">' +
        '<div class="b" style="height:' + h1 + '%" title="答题 ' + x.t + '"></div>' +
        '<div class="b c" style="height:' + h2 + '%" title="答对 ' + x.c + '"></div>' +
        '</div><div class="lb">' + x.label + '</div></div>';
    });
    html += '</div><div style="font-size:12px;color:#8a92b2;margin-top:8px">浅色柱＝答题数，绿色柱＝答对数</div></div>';

    // 分学科
    html += '<div class="ln-card"><h4>📚 分学科统计</h4>';
    subs.forEach(function (k) {
      var st = L.stats[k];
      var a = st.total ? Math.round(st.correct / st.total * 100) : 0;
      html += '<div style="margin-bottom:14px">' +
        '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px">' +
        '<span>' + SUBJECTS[k].icon + ' ' + SUBJECTS[k].name + '</span>' +
        '<span style="color:#8a92b2">答对 ' + st.correct + '/' + st.total + ' · 正确率 ' + a + '% · 连续学习 ' + (st.days || 0) + ' 天 · 最佳连对 ' + (st.best || 0) + '</span>' +
        '</div>' +
        '<div class="ln-bar"><i style="width:' + a + '%"></i></div>' +
        '<div style="font-size:12px;color:#8a92b2">错题 ' + (L.wrong[k] || []).length + ' 道 · 已攻克 ' + (L.mastered[k] || 0) + ' 道</div>' +
        '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
  }
  function statCard(label, value, icon) {
    return '<div class="ln-card"><div style="font-size:12px;color:#8a92b2">' + icon + ' ' + label + '</div>' +
      '<div style="font-size:26px;font-weight:900;color:#4f6fe0;margin-top:4px">' + value + '</div></div>';
  }

  /* ---------- 面板：宠物互动 ---------- */
  function renderPet(container) {
    var u = me();
    if (!u || !u.pet) { container.innerHTML = ''; return; }
    var L = ensureLearning(u);
    var p = u.pet;
    normalizeHunger(p);
    var bag = getBag();
    var mood = clamp100(p.mood);
    var hunger = Math.round(clamp100(p.hunger));
    var emoji = (typeof petEmoji === 'function') ? petEmoji(p) : (p.species || '🐾');

    function foodBtn(type, name, v, count) {
      return '<button class="ln-btn" ' + (count <= 0 ? 'disabled' : '') + ' onclick="Learn.petAction(\'' + type + '\')">' +
        name + ' +' + v + '（' + count + '）</button>';
    }

    container.innerHTML =
      '<div class="ln-card" id="petPanel">' +
      '<div class="ln-pet-stage"><div class="ln-pet-emoji">' + emoji + '</div>' +
      '<div style="font-weight:900;font-size:18px;margin-top:6px">' + esc(p.name || '宠物') + ' · Lv.' + (p.level || 1) + '</div>' +
      '<div style="color:#8a92b2;font-size:13px">🪙 ' + (p.coins || 0) + ' 金币 · 经验 ' + (p.exp || 0) + '</div></div>' +
      '<div style="margin:14px 0"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700"><span>😊 心情</span><span>' + mood + '</span></div>' +
      '<div class="ln-bar"><i style="width:' + mood + '%;background:linear-gradient(90deg,#ff8fb1,#ff5b7a)"></i></div></div>' +
      '<div style="margin:14px 0"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700"><span>🍖 饱食</span><span>' + hunger + '</span></div>' +
      '<div class="ln-bar"><i style="width:' + hunger + '%;background:linear-gradient(90deg,#ffc36b,#ff9f43)"></i></div></div>' +
      '<div class="ln-actions" style="margin-top:16px">' +
      foodBtn('dogFood', '狗粮', 35, bag.dogFood) +
      foodBtn('jerky', '肉干', 60, bag.jerky) +
      foodBtn('fruit', '水果', 25, bag.fruit) +
      '<button class="ln-btn" ' + (bag.moodCandy <= 0 ? 'disabled' : '') + ' onclick="Learn.petAction(\'candy\')">🍬 心情糖 +20（' + bag.moodCandy + '）</button>' +
      '<button class="ln-btn ghost" onclick="Learn.petAction(\'play\')">🎾 陪玩 +8 心情</button>' +
      '</div>' +
      '<div style="font-size:12px;color:#8a92b2;margin-top:14px">累计：喂食 ' + L.petInteract.feed + ' 次 · 陪玩 ' + L.petInteract.play + ' 次 · 心情糖 ' + L.petInteract.candy + ' 颗</div>' +
      '</div>';
  }

  /* ---------- 面板：成就 ---------- */
  function renderAch(container) {
    var u = me();
    if (!u) { container.innerHTML = ''; return; }
    var L = ensureLearning(u);
    var unlockedCount = Object.keys(L.achievements).length;
    var html = '<div class="ln-card" style="margin-bottom:16px"><h4>🏆 成就墙（' + unlockedCount + '/' + ACHIEVEMENTS.length + '）</h4>' +
      '<div class="ln-bar"><i style="width:' + Math.round(unlockedCount / ACHIEVEMENTS.length * 100) + '%"></i></div></div>';
    html += '<div class="ln-grid">';
    ACHIEVEMENTS.forEach(function (a) {
      var got = !!L.achievements[a.id];
      var prog = [0, 1];
      try { prog = a.prog(u, { streak: 0 }); } catch (e) {}
      var pct = Math.max(0, Math.min(100, Math.round(prog[0] / prog[1] * 100)));
      html += '<div class="ln-ach ' + (got ? '' : 'locked') + '">' +
        '<div class="ico">' + a.icon + '</div>' +
        '<div style="flex:1"><div class="nm">' + a.name + '</div>' +
        '<div class="ds">' + a.desc + '</div>' +
        (got ? '<div class="prog">✅ 已解锁 · ' + fmtTime(L.achievements[a.id]) + '</div>'
             : '<div class="prog">进度 ' + prog[0] + '/' + prog[1] + '（' + pct + '%）</div>') +
        '</div></div>';
    });
    html += '</div>';
    container.innerHTML = html;
  }

  /* ---------- 模式切换（学科页） ---------- */
  function currentSubject() {
    var f = (location.pathname.split('/').pop() || '').toLowerCase();
    if (f.indexOf('math') === 0) return 'math';
    if (f.indexOf('chinese') === 0) return 'chinese';
    if (f.indexOf('english') === 0) return 'english';
    return null;
  }
  function syncModeUI(mode) {
    var btns = document.querySelectorAll('.tool-btn');
    btns.forEach(function (b) {
      b.classList.toggle('active', b.id === 'mode' + cap(mode));
    });
    var cat = document.getElementById('categoryBar');
    if (cat) cat.style.display = (mode === 'quiz') ? '' : 'none';
  }
  function setMode(mode) {
    var subj = currentSubject();
    syncModeUI(mode);
    if (typeof quiz !== 'undefined') {
      quiz.mode = mode;
      if (mode === 'wrong') {
        quiz.wrongQueue = [];
        quiz.wrongIndex = 0;
      }
      if (mode === 'quiz') {
        quiz.wrongQueue = [];
        quiz.wrongIndex = 0;
      }
    }
    var card = document.getElementById('quizCard');
    if (!card) return;
    Learn._last = { type: mode, subject: subj };
    if (mode === 'quiz') {
      if (typeof nextQuestion === 'function') nextQuestion();
    } else if (mode === 'wrong') {
      renderWrongBook(card, subj);
    } else if (mode === 'report') {
      renderReport(card, subj);
    } else if (mode === 'pet') {
      renderPet(card);
    } else if (mode === 'ach') {
      renderAch(card);
    }
  }
  function rerender() {
    var v = Learn._last;
    if (!v) return;
    var card = document.getElementById('quizCard') || document.getElementById('learnMain');
    if (!card) return;
    if (v.type === 'wrong') renderWrongBook(card, v.subject);
    else if (v.type === 'report') renderReport(card, v.subject);
    else if (v.type === 'pet') renderPet(card);
    else if (v.type === 'ach') renderAch(card);
  }

  /* ---------- 导航角标 ---------- */
  function updateBadge() {
    var el = document.getElementById('learnBadge');
    if (!el) return;
    var u = me();
    if (!u) { el.textContent = ''; return; }
    var n = wrongTotal(u);
    el.textContent = n ? String(n) : '';
    el.style.cssText = 'margin-left:auto;background:#ff5b7a;color:#fff;border-radius:999px;font-size:11px;font-weight:800;padding:1px 8px;line-height:1.6';
  }
  function injectNav() {
    var side = document.querySelector('.sidebar');
    if (!side) return;
    var existing = side.querySelector('[data-learn-nav]') || side.querySelector('a[href="learning.html"]');
    if (existing) {
      existing.setAttribute('data-learn-nav', '1');
      if (!existing.querySelector('#learnBadge')) {
        var badge = document.createElement('span');
        badge.id = 'learnBadge';
        existing.appendChild(badge);
      }
      if (currentSubject() === null && /learning\.html/.test(location.pathname)) existing.classList.add('active');
      updateBadge();
      return;
    }
    var a = document.createElement('a');
    a.className = 'nav-item';
    a.setAttribute('data-learn-nav', '1');
    a.href = 'learning.html';
    if (currentSubject() === null && /learning\.html/.test(location.pathname)) a.classList.add('active');
    a.innerHTML = '<span class="ic">📚</span>学习中心<span id="learnBadge"></span>';
    var ref = side.querySelector('a[href="english.html"]') || side.querySelector('a[href="warehouse.html"]');
    if (ref && ref.parentNode) ref.after(a);
    else side.appendChild(a);
    updateBadge();
  }

  function injectFarmEntry() {
    if (currentSubject() !== null) return;
    if (document.querySelector('.sidebar')) return;
    var toolbar = document.querySelector('.toolbar');
    if (!toolbar || document.getElementById('learnFarmNav')) return;
    var a = document.createElement('a');
    a.id = 'learnFarmNav';
    a.className = 'btn gray';
    a.href = 'learning.html';
    a.style.textDecoration = 'none';
    a.innerHTML = '📚 学习中心<span id="learnBadge"></span>';
    toolbar.appendChild(a);
    updateBadge();
  }

  function injectModeBar() {
    if (currentSubject() === null) return;
    var bar = document.getElementById('categoryBar');
    if (!bar || document.getElementById('learnModeBar')) return;
    var row = document.createElement('div');
    row.id = 'learnModeBar';
    row.className = 'tool-row';
    row.innerHTML =
      '<button class="tool-btn active" id="modeQuiz" onclick="Learn.setMode(\'quiz\')">✏️ 普通练习</button>' +
      '<button class="tool-btn" id="modeWrong" onclick="Learn.setMode(\'wrong\')">📕 错题重做</button>' +
      '<button class="tool-btn" id="modeReport" onclick="Learn.setMode(\'report\')">📊 学习报告</button>' +
      '<button class="tool-btn" id="modePet" onclick="Learn.setMode(\'pet\')">🐶 宠物互动</button>' +
      '<button class="tool-btn" id="modeAch" onclick="Learn.setMode(\'ach\')">🏆 成就</button>';
    bar.parentNode.insertBefore(row, bar);
    syncModeUI('quiz');
  }

  function refreshPetStatus() {
    var u = me();
    var coinText = u && u.pet ? Math.floor(Number(u.pet.coins) || 0) : '0';
    var coinEls = document.querySelectorAll('#coinShow,#coins');
    for (var i = 0; i < coinEls.length; i++) coinEls[i].textContent = coinText;

    var el = document.getElementById('learnPetStatus');
    if (!el) return;
    if (!u || !u.pet) { el.textContent = '未登录'; return; }
    normalizeHunger(u.pet);
    el.textContent = 'Lv.' + (u.pet.level || 1) +
      ' 😊' + Math.round(clamp100(u.pet.mood)) +
      ' 🍖' + Math.round(clamp100(u.pet.hunger)) +
      ' 🪙' + coinText;
  }

  function injectPetStatus() {
    var host = document.querySelector('.stats') || document.querySelector('.side-user');
    if (!host || host.querySelector('[data-learn-pet]')) return;
    var div = document.createElement('div');
    div.setAttribute('data-learn-pet', '1');
    if (host.classList.contains('stats')) {
      div.className = 'stat';
      div.innerHTML = '<span>宠物状态</span><b id="learnPetStatus">—</b>';
    } else {
      div.className = 'learn-pet-line';
      div.innerHTML = '<span>宠物状态</span><b id="learnPetStatus">—</b>';
    }
    host.appendChild(div);
    refreshPetStatus();
  }

  /* ---------- 注入样式 ---------- */
  var CSS =
    '.tool-row{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 4px}' +
    '.tool-btn{border:2px solid #e6ebf7;background:#fff;color:#4f6fe0;border-radius:12px;padding:8px 14px;font-size:13px;font-weight:800;cursor:pointer;transition:.15s}' +
    '.tool-btn:hover{border-color:#9db4ff}' +
    '.tool-btn.active{background:#6c8cff;border-color:#6c8cff;color:#fff}' +
    '.ln-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}' +
    '.ln-card{background:#fff;border-radius:18px;padding:18px;box-shadow:0 10px 30px rgba(108,140,255,.12)}' +
    '.ln-card h4{margin:0 0 10px;font-size:15px;color:#2b3350}' +
    '.ln-stat{display:flex;justify-content:space-between;align-items:center;background:#f6f8ff;border-radius:12px;padding:10px 14px;margin-bottom:8px;font-size:13px;color:#6b7390}' +
    '.ln-stat b{font-size:18px;color:#4f6fe0}' +
    '.ln-bar{height:10px;background:#eef2ff;border-radius:999px;overflow:hidden;margin:6px 0 12px}' +
    '.ln-bar>i{display:block;height:100%;background:linear-gradient(90deg,#6c8cff,#9db4ff);border-radius:999px;transition:width .4s}' +
    '.ln-wrong-item{background:#fff;border:1.5px solid #e6ebf7;border-radius:16px;padding:14px 16px;margin-bottom:12px}' +
    '.ln-wrong-q{font-weight:700;margin-bottom:6px;line-height:1.55;color:#2b3350}' +
    '.ln-wrong-meta{font-size:12px;color:#8a92b2;margin:6px 0 10px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}' +
    '.ln-tag{display:inline-block;background:#eef2ff;color:#4f6fe0;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:800}' +
    '.ln-ans{color:#2f9e63;font-weight:800}' +
    '.ln-actions{display:flex;gap:8px;flex-wrap:wrap}' +
    '.ln-btn{border:none;border-radius:10px;padding:8px 14px;font-size:13px;font-weight:800;cursor:pointer;background:#6c8cff;color:#fff;transition:.15s}' +
    '.ln-btn:hover{filter:brightness(1.05)}' +
    '.ln-btn.ghost{background:#eef2ff;color:#4f6fe0}' +
    '.ln-btn.danger{background:#fff0f3;color:#ff5b7a}' +
    '.ln-btn:disabled{opacity:.5;cursor:not-allowed}' +
    '.ln-ach{display:flex;gap:12px;align-items:center;background:#fff;border:2px solid #e6ebf7;border-radius:16px;padding:14px}' +
    '.ln-ach.locked{opacity:.55;filter:grayscale(.6)}' +
    '.ln-ach .ico{font-size:30px;flex:none}' +
    '.ln-ach .nm{font-weight:800;font-size:14px;color:#2b3350}' +
    '.ln-ach .ds{font-size:12px;color:#8a92b2;margin-top:2px}' +
    '.ln-ach .prog{font-size:12px;color:#4f6fe0;margin-top:4px;font-weight:700}' +
    '.ln-chart{display:flex;align-items:flex-end;gap:10px;height:150px;padding:10px 4px 0;border-bottom:2px solid #e6ebf7}' +
    '.ln-col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:6px;min-width:0}' +
    '.ln-col .bars{display:flex;align-items:flex-end;gap:3px;height:110px;width:100%;justify-content:center}' +
    '.ln-col .b{width:12px;border-radius:6px 6px 0 0;background:#c9d6ff;min-height:2px}' +
    '.ln-col .b.c{background:#5fc98a}' +
    '.ln-col .lb{font-size:11px;color:#8a92b2}' +
    '.ln-pet-stage{text-align:center;padding:10px 0}' +
    '.ln-pet-emoji{font-size:72px;line-height:1.2}' +
    '.ln-empty{text-align:center;color:#8a92b2;padding:40px 10px;font-size:14px;line-height:1.8}' +
    '.learn-pet-line{margin-top:10px;padding-top:10px;border-top:1px dashed #e6ebf7;font-size:12px;color:#6b7390;line-height:1.7;display:flex;justify-content:space-between;gap:8px;align-items:center}' +
    '.learn-pet-line b{color:#4f6fe0;font-weight:800;text-align:right}' +
    '.ln-done{text-align:center;padding:40px 20px;color:#2b3350}' +
    '.ln-done .big{font-size:46px}' +
    '.ln-tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px}' +
    '.ln-tab{background:#fff;border:2px solid #e6ebf7;color:#4f6fe0;border-radius:14px;padding:9px 16px;font-size:14px;font-weight:800;cursor:pointer}' +
    '.ln-tab.active{background:#6c8cff;border-color:#6c8cff;color:#fff}';
  function injectCSS() {
    if (document.getElementById('learnCommonCSS')) return;
    var s = document.createElement('style');
    s.id = 'learnCommonCSS';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------- 启动 ---------- */
  function init() {
    injectCSS();
    migrateAll();
    injectNav();
    injectFarmEntry();
    injectModeBar();
    injectPetStatus();
    updateBadge();
    refreshPetStatus();
    // 从学习中心跳转过来的错题重做
    var p = new URLSearchParams(location.search);
    if (p.get('redo') === '1' && typeof quiz !== 'undefined') {
      var id = p.get('id');
      var subj = currentSubject();
      setTimeout(function () {
        // 直接进入错题队列；无错题时 startWrong 内部会回退到错题本列表
        if (subj) startWrong(subj, id);
      }, 150);
    }
    window.addEventListener('storage', function (e) {
      if (e.key === LS_USERS || e.key === LS_BAG || e.key === LS_SESSION) {
        migrateAll();
        updateBadge();
        refreshPetStatus();
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ---------- 对外接口 ---------- */
  var Learn = {
    ensureLearning: ensureLearning,
    recordAnswer: recordAnswer,
    setMode: setMode,
    syncModeUI: syncModeUI,
    startWrong: startWrong,
    removeWrong: removeWrong,
    showWrongFinished: showWrongFinished,
    petAction: petAction,
    afterPetAction: afterPetAction,
    afterCheckin: afterCheckin,
    renderWrongBook: renderWrongBook,
    renderReport: renderReport,
    renderPet: renderPet,
    renderAch: renderAch,
    updateBadge: updateBadge,
    refreshPetStatus: refreshPetStatus,
    currentSubject: currentSubject,
    checkAchievements: checkAchievements,
    notifyAchievements: notifyAchievements,
    recordEvent: recordEvent,
    migrateAll: migrateAll,
    migrateLegacyBag: migrateLegacyBag,
    migrateFarmItems: migrateFarmItems,
    migrateLegacyFarmCoins: migrateLegacyFarmCoins,
    migrateLegacyFarmState: migrateLegacyFarmState,
    getLegacyFarmRecord: getLegacyFarmRecord,
    getBagCount: getBagCount,
    consumeBagItem: consumeBagItem,
    _last: null
  };
  window.Learn = Learn;
  window.setMode = setMode;
  window.startWrong = startWrong;
})();
