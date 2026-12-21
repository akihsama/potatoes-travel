/* ============================================================
 * i18n.js — 中英双语引擎（English localization engine）
 * - 默认跟随浏览器语言：中文浏览器 → 中文；其他 → English
 * - URL 参数 ?lang=zh / ?lang=en 可强制指定；标题页右上角按钮可切换
 * - 不改动任何游戏数值/存档；仅翻译「显示文本」
 * - 中文模式为直通（所有函数原样返回），保证中文版回归零影响
 * ============================================================ */
(function () {
  var LS_KEY = 'pt-lang';
  var CJK = /[\u4e00-\u9fff]/;

  function detectLang() {
    try {
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'zh') return q;
      var saved = localStorage.getItem(LS_KEY);
      if (saved === 'en' || saved === 'zh') return saved;
    } catch (e) { /* file:// 或隐私模式 */ }
    var nav = (navigator.language || 'zh-CN').toLowerCase();
    return nav.indexOf('zh') === 0 ? 'zh' : 'en';
  }

  var I = {
    lang: 'zh',
    T: function (s) {
      if (I.lang !== 'en' || typeof s !== 'string') return s;
      return translate(s);
    },
    tr: function (s) { return translate(s); },
    applyDom: function (root) { if (I.lang === 'en') applyDom(root); },
    setLang: function (next) {
      try { localStorage.setItem(LS_KEY, next); } catch (e) { /* ignore */ }
      try {
        var u = new URL(location.href);
        u.searchParams.set('lang', next);
        location.href = u.toString();
      } catch (e) { location.reload(); }
    },
    toggle: function () { I.setLang(I.lang === 'en' ? 'zh' : 'en'); }
  };
  PT.I18N = I;

  function tr(s) {
    var map = PT.EN || {};
    if (Object.prototype.hasOwnProperty.call(map, s)) return map[s];
    if (!CJK.test(s)) return s;
    var m;
    /* ---------- 局域网联机（net.js / main.js） ---------- */
    m = /^正在点亮灯芯…… (\d+)%$/.exec(s);
    if (m) return 'Lighting the wick... ' + m[1] + '%';
    m = /^正在加入房间 ([A-Z0-9]{4}) ……$/.exec(s);
    if (m) return 'Joining room ' + m[1] + '...';
    m = /^已加入房间 ([A-Z0-9]{4})，等待房主开始……$/.exec(s);
    if (m) return 'Joined room ' + m[1] + '. Waiting for the host to start...';
    m = /^已加入房间 ([A-Z0-9]{4})，房主暂时离线……$/.exec(s);
    if (m) return 'Joined room ' + m[1] + '. The host is temporarily offline...';
    m = /^加入失败：(.+)$/.exec(s);
    if (m) return 'Failed to join: ' + tr(m[1]);
    m = /^创建房间失败：(.+)$/.exec(s);
    if (m) return 'Failed to create the room: ' + tr(m[1]);
    m = /^无法创建联机连接：(.+)$/.exec(s);
    if (m) return 'Could not open the connection: ' + m[1];
    m = /^🏮 局域网联机 · (房主|访客) · 房间 ([A-Z0-9·]+) · (已连接|重连中…|等待对方…)$/.exec(s);
    if (m) return '🏮 LAN Co-op · ' + (m[1] === '房主' ? 'Host' : 'Guest') + ' · Room ' + m[2] + ' · ' + tr(m[3]);
    m = /^本机地址：(.+?)  ·  同一局域网的设备请用 http:\/\/<房主IP>:(\d+)\/ 打开$/.exec(s);
    if (m) return 'This device: ' + m[1] + ' · On other devices in the same LAN, open http://<host-IP>:' + m[2] + '/';
    m = /^等待玩家加入（(\d+)\/(\d+)）$/.exec(s);
    if (m) return 'Waiting for a player (' + m[1] + '/' + m[2] + ')';
    m = /^玩家已加入（(\d+)\/(\d+)）$/.exec(s);
    if (m) return 'Player joined (' + m[1] + '/' + m[2] + ')';
    m = /^玩家已加入，可以开始冒险！$/.exec(s);
    if (m) return 'Player joined — ready to begin!';
    /* 日记对白：【标题】\n\n正文 */
    m = /^【([\s\S]+)】\n\n([\s\S]+)$/.exec(s);
    if (m) return '[' + tr(m[1]) + ']\n\n' + tr(m[2]);
    /* 炼制成功 */
    m = /^炼制成功：(.+) ×1$/.exec(s);
    if (m) return 'Brewed: ' + tr(m[1]) + ' ×1';
    /* 获得炼金部件 */
    m = /^获得炼金部件：(.+?)——炼金台解锁了新配方$/.exec(s);
    if (m) return 'Alchemy part obtained: ' + tr(m[1]) + ' — new recipes unlocked at the fountain';
    /* 图鉴解锁 */
    m = /^图鉴解锁：(.+)$/.exec(s);
    if (m) return 'Bestiary entry unlocked: ' + tr(m[1]);
    /* Boss 阶段与瘫痪 */
    m = /^第 (\d+) 形态！$/.exec(s);
    if (m) return 'Form ' + m[1] + '!';
    m = /^瘫痪 (\d+)s · 攻击力 \+30%$/.exec(s);
    if (m) return 'Paralyzed ' + m[1] + 's · Attack +30%';
    /* 驯化影鼠提示 */
    m = /^影鼠伙伴（(\d+)\/3）会追随你，并在 Boss 战撕咬敌人（每次 -2 HP）$/.exec(s);
    if (m) return 'Shade rat companions (' + m[1] + '/3) follow you and bite bosses (2 damage per nip)';
    /* 睡眠结算 */
    m = /^(小憩了 8 小时|一觉睡到清晨)。体力恢复了。(.+)$/.exec(s);
    if (m) {
      var head = m[1] === '小憩了 8 小时' ? 'Napped for 8 hours' : 'Slept until dawn';
      var t = /^炉火还剩 (\d+) 小时$/.exec(m[2]);
      var tail = t ? 'Hearth: ' + t[1] + ' hours of fuel left' : 'The hearth is out';
      return head + '. Stamina restored. ' + tail;
    }
    m = /^炉火还剩 (\d+) 小时 · 睡到清晨约耗 (\d+) 小时 · 小憩固定 8 小时$/.exec(s);
    if (m) return 'Hearth: ' + m[1] + 'h left · Sleeping until dawn uses about ' + m[2] + 'h · A nap always uses 8h';
    /* 炉火合成 */
    m = /^合成炉火需要苔藓和木头（现有 苔藓×(\d+) 木头×(\d+)）——去院子和密林采集$/.exec(s);
    if (m) return 'Stoking the hearth needs Moss and Wood (you have Moss ×' + m[1] + ', Wood ×' + m[2] + ') — gather them in the Yard and Deep Woods';
    m = /^合成炉火 ×(\d+)（苔藓×(\d+) \+ 木头×(\d+)）· 炉火剩余 (\d+) 小时$/.exec(s);
    if (m) return 'Stoked hearth ×' + m[1] + ' (Moss ×' + m[2] + ' + Wood ×' + m[3] + ') · ' + m[4] + ' hours of fire remaining';
    m = /^炉火 (\d+)\/10 小时$/.exec(s);
    if (m) return 'Hearth ' + m[1] + '/10 h';
    /* 交互提示 */
    m = /^按 (.+) (休息|炼金|开宝箱|查看|合成炉火|进入木屋|炼金 · 回心)$/.exec(s);
    if (m) return 'Press ' + m[1] + ' ' + tr(m[2]);
    m = /^按 R 驯化影鼠（(\d+)\/3）$/.exec(s);
    if (m) return 'Press R to tame shade rat (' + m[1] + '/3)';
    /* 资源计数：名称 × 数量 */
    m = /^(.+?) × (\d+)$/.exec(s);
    if (m && PT.EN && Object.prototype.hasOwnProperty.call(PT.EN, m[1])) return PT.EN[m[1]] + ' × ' + m[2];
    /* 配方未解锁 */
    m = /^(.+)（未解锁）$/.exec(s);
    if (m && PT.EN && Object.prototype.hasOwnProperty.call(PT.EN, m[1])) return PT.EN[m[1]] + ' (Locked)';
    /* 配方消耗：　—　描述 */
    m = /^　—　([\s\S]+)$/.exec(s);
    if (m) return ' — ' + tr(m[1]);
    /* 资源栏分隔：　·　名称 */
    m = /^　·　(.+)$/.exec(s);
    if (m) return ' · ' + tr(m[1]);
    /* 配方消耗：名称现有/需要 */
    m = /^(.+?)(\d+)\/(\d+)$/.exec(s);
    if (m && PT.EN && Object.prototype.hasOwnProperty.call(PT.EN, m[1])) return PT.EN[m[1]] + ' ' + m[2] + '/' + m[3];
    /* 指引：名称｜说明 */
    m = /^(.+)｜(.+)$/.exec(s);
    if (m) return tr(m[1]) + ' | ' + tr(m[2]);
    /* 拾取飘字：+名称 */
    m = /^\+(.+)$/.exec(s);
    if (m && PT.EN && Object.prototype.hasOwnProperty.call(PT.EN, m[1])) return '+' + PT.EN[m[1]];
    return s;
  }

  function translate(s) { return tr(s); }

  /* ---------- DOM 静态/动态文本翻译 ---------- */
  function trText(node) {
    var v = node.nodeValue;
    if (!v || !CJK.test(v)) return;
    var m = /^([ \t\r\n]*)([\s\S]*?)([ \t\r\n]*)$/.exec(v);
    if (!m) return;
    var core = m[2];
    if (!core) return;
    var t = tr(core);
    if (t !== core) node.nodeValue = m[1] + t + m[3];
  }

  function trAttrs(el) {
    ['title', 'aria-label', 'placeholder'].forEach(function (a) {
      var v = el.getAttribute && el.getAttribute(a);
      if (v && CJK.test(v)) {
        var t = tr(v);
        if (t !== v) el.setAttribute(a, t);
      }
    });
  }

  function applyDom(root) {
    if (!root) return;
    if (root.nodeType === 3) { trText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE' || root.id === 'btn-lang') return;
      trAttrs(root);
    }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentElement;
        if (p && (p.tagName === 'SCRIPT' || p.tagName === 'STYLE' || p.id === 'btn-lang')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(trText);
    if (root.querySelectorAll) {
      root.querySelectorAll('[title],[aria-label],[placeholder]').forEach(trAttrs);
    }
  }

  /* ---------- 包装显示函数（只在英文模式生效） ---------- */
  function wrapAfter(obj, name, targetFn) {
    if (!obj || typeof obj[name] !== 'function') return;
    var orig = obj[name];
    obj[name] = function () {
      var r = orig.apply(this, arguments);
      if (I.lang === 'en') {
        try { targetFn.call(this); } catch (e) { /* 显示层失败不影响玩法 */ }
      }
      return r;
    };
  }

  I.install = function () {
    I.lang = detectLang();
    try { document.documentElement.lang = I.lang === 'en' ? 'en' : 'zh-CN'; } catch (e) { /* ignore */ }

    if (I.lang !== 'en') return;   // 中文模式：不包装、不翻译，保持原样

    /* 1) 文本入口：toast / dialog / 飘字 */
    if (PT.ui && typeof PT.ui.toast === 'function') {
      var oToast = PT.ui.toast;
      PT.ui.toast = function (text) { return oToast.call(this, I.T(text)); };
    }
    if (PT.ui && typeof PT.ui.dialog === 'function') {
      var oDialog = PT.ui.dialog;
      PT.ui.dialog = function (text) { return oDialog.call(this, I.T(text)); };
    }
    if (PT.ents && typeof PT.ents.pop === 'function') {
      var oPop = PT.ents.pop;
      PT.ents.pop = function (x, y, text, color) { return oPop.call(this, x, y, I.T(text), color); };
    }

    /* 2) 动态面板渲染后翻译其 DOM */
    if (PT.ui) {
      wrapAfter(PT.ui, 'refreshCraft', function () { applyDom(this.$('craft')); });
      wrapAfter(PT.ui, 'openDiary', function () { applyDom(this.$('diary')); });
      wrapAfter(PT.ui, 'openTutorial', function () { applyDom(this.$('tutorial')); });
      wrapAfter(PT.ui, 'openBestiary', function () { applyDom(this.$('bestiary')); });
      wrapAfter(PT.ui, 'openSleepChoice', function () { applyDom(this.$('sleep-choice')); });
      wrapAfter(PT.ui, 'startEnding', function () { applyDom(this.$('ending')); });
      wrapAfter(PT.ui, '_endingAdvance', function () { applyDom(this.$('ending')); });
      wrapAfter(PT.ui, 'openLetter', function () { applyDom(this.$('letter-view')); });
      wrapAfter(PT.ui, 'openCraft', function () { applyDom(this.$('craft')); });
    }

    /* 3) Canvas 文本（HUD / 场景提示 / 加载文案） */
    if (window.CanvasRenderingContext2D) {
      var proto = CanvasRenderingContext2D.prototype;
      var oFill = proto.fillText;
      proto.fillText = function (text, x, y, mw) {
        var t = I.T(String(text));
        if (arguments.length > 3) return oFill.call(this, t, x, y, mw);
        return oFill.call(this, t, x, y);
      };
      var oStroke = proto.strokeText;
      if (oStroke) {
        proto.strokeText = function (text, x, y, mw) {
          var t = I.T(String(text));
          if (arguments.length > 3) return oStroke.call(this, t, x, y, mw);
          return oStroke.call(this, t, x, y);
        };
      }
      var oMeasure = proto.measureText;
      proto.measureText = function (text) { return oMeasure.call(this, I.T(String(text))); };
    }

    /* 4) 静态 DOM + 后续动态 DOM（如全屏按钮文字） */
    applyDom(document.body);
    var obs = new MutationObserver(function (muts) {
      if (I.lang !== 'en') return;
      for (var i = 0; i < muts.length; i++) {
        var mu = muts[i];
        if (mu.type === 'characterData') trText(mu.target);
        else if (mu.type === 'childList') {
          mu.addedNodes.forEach(function (n) {
            if (n.nodeType === 3) trText(n);
            else if (n.nodeType === 1) applyDom(n);
          });
        }
      }
    });
    obs.observe(document.body, { childList: true, characterData: true, subtree: true });
  };

  /* 初始化：在其它脚本的 DOMContentLoaded 之后执行（本脚本最后加载） */
  window.addEventListener('DOMContentLoaded', function () {
    I.install();
    var btn = document.getElementById('btn-lang');
    if (btn) {
      btn.textContent = I.lang === 'en' ? '中文' : 'EN';
      btn.setAttribute('title', I.lang === 'en' ? 'Switch to Chinese / 切换中文' : 'Switch to English');
      btn.setAttribute('aria-label', I.lang === 'en' ? 'Switch to Chinese' : 'Switch to English');
      btn.addEventListener('click', function (e) { e.stopPropagation(); I.toggle(); });
    }
  });
})();
