/* ============================================================
 * net.js — 局域网联机（N1 房间握手 / N2 主机权威状态同步 / N3 断线重连）
 * ------------------------------------------------------------
 * 拓扑： 主机浏览器(权威模拟) ⇄ 局域网中继 relay.cjs（WS 转发） ⇄ 访客浏览器(渲染+输入)
 * - 主机：本地正常跑完整游戏循环（双人模式），把访客的按键注入 Input.down2/pressed2，
 *         每 50ms 广播一次快照（G / 玩家 / 实体 / 场景 / 面板状态）。
 * - 访客：不跑模拟；发送输入；收到快照后覆盖本地 PT.G / PT.players / PT.ents / world 状态并渲染。
 * - 重连：两端都用 sessionStorage 里的 token；WS 断开后每 2s 重试，房间保留 90s。
 * - 联机期间不写 localStorage 存档（避免覆盖单人进度）。
 * ============================================================ */
PT.Net = {
  state: 'offline',          // offline | hosting | joining | online
  role: null,                // 'host' | 'guest'
  code: '',
  token: '',
  ws: null,
  connected: false,
  hostOnline: false,
  peerConnected: false,
  inputSeq: 0,
  snapSeq: 0,
  rtt: 0,
  lastMsgAt: 0,
  lastSnapAt: 0,
  snapMs: 50,
  lastInputAt: 0,
  lastKeysStr: '',
  reconnectTries: 0,
  reconnectTimer: null,
  hbTimer: null,
  paused: false,
  _orig: null,
  _lastCraftKey: '',
  _wasOnline: false,

  $: id => document.getElementById(id),
  active() { return this.state === 'hosting' || this.state === 'joining' || this.state === 'online'; },
  isHost() { return this.active() && this.role === 'host'; },
  isGuest() { return this.active() && this.role === 'guest'; },
  inGame() { return this.state === 'online'; },
  pausedNow() {
    if (this.state !== 'online') return false;
    if (!this.connected) return true;
    if (this.role === 'host') return !this.peerConnected;
    return !this.hostOnline;
  },

  /* ---------------- 基础 ---------------- */
  init() {
    if (this._inited) return;
    this._inited = true;
    try {
      let tk = sessionStorage.getItem('pt-net-token');
      if (!tk) { tk = this.randId(); sessionStorage.setItem('pt-net-token', tk); }
      this.token = tk;
    } catch (e) { this.token = this.randId(); }
    const o = this._orig = {};
    for (const k of ['dialog', 'advanceDialog', 'closeDialog', 'openCraft', 'closeCraft', 'craft', 'chooseSleep', 'openSleepChoice', 'closeSleepChoice', 'openLetter', 'closeLetter', 'endingAnyKey', 'toast', 'refreshCraft', 'closeTutorial', 'closeDiary', 'closeBestiary']) {
      o[k] = PT.ui[k];
    }
    o.useItem = PT.main.useItem;
    o.tryTameRat = PT.main.tryTameRat;
    this._bindUi();
    this._bindDom();
  },
  randId() {
    const a = new Uint8Array(12);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a); else for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 256) | 0;
    return Array.from(a).map(x => x.toString(16).padStart(2, '0')).join('');
  },
  wsUrl() {
    try {
      const q = new URLSearchParams(location.search).get('ws');
      if (q) return q;
    } catch (e) {}
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return '';
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  },
  send(obj) {
    try { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); } catch (e) {}
  },
  toPeer(d) { this.send({ t: 'to', d }); },

  /* ---------------- 连接 ---------------- */
  connect() {
    const url = this.wsUrl();
    if (!url) { this.lobbyError('请通过局域网启动器打开游戏（当前不是 http 页面，无法连接联机服务）'); this.reset(); return; }
    let ws;
    try { ws = new WebSocket(url); } catch (e) { this.lobbyError('无法创建联机连接：' + e.message); this.reset(); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this.lastMsgAt = performance.now();
      if (this.role === 'host') this.send({ t: 'host', token: this.token, code: this.code || undefined });
      else this.send({ t: 'join', token: this.token, code: this.code });
    };
    ws.onmessage = ev => {
      if (this.ws !== ws) return;
      this.lastMsgAt = performance.now();
      let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      this.onMessage(msg);
    };
    ws.onclose = () => { if (this.ws === ws) this.onClose(); };
    ws.onerror = () => { /* onclose follows */ };
  },
  onClose() {
    const wasConnected = this.connected;
    this.connected = false;
    this.ws = null;
    if (!this.active()) return;
    if (this.state === 'online') {
      this.showNotice(this.role === 'host' ? '与联机服务的连接中断，正在重新连接…' : '与房主的连接中断，正在重新连接…', false);
    }
    if (wasConnected || this.reconnectTries === 0) this.scheduleReconnect();
  },
  scheduleReconnect() {
    if (this.reconnectTimer) return;
    if (!this.active()) return;
    if (this.reconnectTries >= 30) {
      this.showNotice(this.role === 'guest' ? '无法重新连接到房间（房间可能已关闭）' : '无法重新连接到联机服务', true);
      return;
    }
    this.reconnectTries++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.active()) return;
      if (this.ws) return;
      this.connect();
      this.scheduleReconnect();
    }, 2000);
  },
  reset() {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.ws) { try { this.ws.onclose = null; this.ws.close(); } catch (e) {} }
    this.ws = null; this.connected = false; this.peerConnected = false; this.hostOnline = false;
    this.state = 'offline'; this.role = null; this.code = '';
    this.reconnectTries = 0; this.lastKeysStr = ''; this.inputSeq = 0; this.snapSeq = 0;
    this.hideNotice(); this.hideLobby(); this.hideStatus();
  },

  /* ---------------- 房间动作（按钮） ---------------- */
  createRoom() {
    this.init();
    this.role = 'host'; this.state = 'hosting'; this.code = ''; this.peerConnected = false; this.reconnectTries = 0;
    this.showLobby('host'); this.lobbyStatus('正在创建房间……');
    this.connect();
  },
  joinRoom(codeRaw) {
    this.init();
    const code = String(codeRaw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length < 4) { this.lobbyError('请输入 4 位房间码'); return; }
    this.role = 'guest'; this.state = 'joining'; this.code = code; this.reconnectTries = 0;
    this.showLobby('guest'); this.lobbyStatus('正在加入房间 ' + code + ' ……');
    this.connect();
  },
  startGame() {
    if (this.state !== 'hosting' || !this.peerConnected) return;
    this.state = 'online';
    this.reconnectTries = 0;
    this.toPeer({ t: 'start' });
    this.hideLobby();
    this.showStatus();
    PT.main.newGame(true);
  },
  leave(silent) {
    if (this.active()) {
      if (this.role === 'host') this.send({ t: 'close' }); else this.send({ t: 'leave' });
    }
    const was = this.state;
    this.reset();
    if (!silent && was === 'online' && PT.main && PT.main.state !== 'title') PT.main.backToTitle();
  },

  /* ---------------- 消息分发 ---------------- */
  onMessage(msg) {
    switch (msg.t) {
      case 'room': {
        this.connected = true;
        this.code = msg.code;
        this.peerConnected = !!msg.peer;
        this.reconnectTries = 0;
        if (this.state === 'hosting') {
          this.lobbyStatus(this.peerConnected ? '玩家已加入，可以开始冒险！' : '等待朋友加入……');
          this.renderHostRoom();
        } else if (this.state === 'online') {
          this.hideNotice();
          if (this.peerConnected) { this.paused = false; PT.ui.toast('已重新连接到联机服务'); }
          else this.showNotice('等待朋友重新连接……', false);
          this.showStatus();
        }
        break;
      }
      case 'joined': {
        this.connected = true;
        this.reconnectTries = 0;
        this.hostOnline = msg.hostOnline !== false;
        if (this.state === 'joining') {
          this.lobbyStatus(this.hostOnline ? '已加入房间 ' + this.code + '，等待房主开始……' : '已加入房间 ' + this.code + '，房主暂时离线……');
        } else if (this.state === 'online') {
          if (this.hostOnline) { this.hideNotice(); PT.ui.toast('已重新加入房间'); }
          else this.showNotice('等待房主重新连接……', false);
        }
        break;
      }
      case 'peer': {
        this.peerConnected = !!msg.connected;
        if (this.state === 'hosting') {
          this.lobbyStatus(this.peerConnected ? '玩家已加入，可以开始冒险！' : '等待朋友加入……');
          this.renderHostRoom();
        } else if (this.state === 'online') {
          if (this.peerConnected) { this.hideNotice(); PT.ui.toast('玩家已重新加入'); }
          else { this.showNotice('玩家已断开，等待重新加入……（游戏已暂停）', false); }
        }
        break;
      }
      case 'hostoffline': {
        this.hostOnline = false;
        if (this.state === 'online') this.showNotice('房主连接中断，等待房主重新连接……', false);
        else if (this.state === 'joining') this.lobbyStatus('房主暂时离线，等待房主重新连接……');
        break;
      }
      case 'hostback': {
        this.hostOnline = true;
        if (this.state === 'online') { this.hideNotice(); PT.ui.toast('房主已重新连接'); }
        break;
      }
      case 'closed': {
        if (this.state === 'online' || this.state === 'joining') {
          this.reset();
          PT.main.backToTitle();
          this.showNotice('房主已关闭房间', true);
        }
        break;
      }
      case 'left': break;
      case 'err': {
        if (this.state === 'online') {
          if (msg.code === 'noroom') {
            // 房间已不存在：继续重试几次，之后提示
            if (this.reconnectTries >= 6) { this.showNotice('房间已关闭', true); }
          }
          break;
        }
        if (this.state === 'joining') {
          const m = msg.code === 'noroom' ? '没有找到这个房间，请检查房间码' : msg.code === 'full' ? '房间已满（最多 2 人）' : '加入失败：' + (msg.msg || msg.code);
          this.reset(); this.showLobby('guest'); this.lobbyError(m);
        } else if (this.state === 'hosting') {
          this.lobbyError('创建房间失败：' + (msg.msg || msg.code));
        }
        break;
      }
      case 'from': {
        const d = msg.d;
        if (!d || typeof d.t !== 'string') break;
        if (this.role === 'host') this.onGuestMsg(d); else this.onHostMsg(d);
        break;
      }
    }
  },

  /* ---------------- 主机：处理访客消息 ---------------- */
  onGuestMsg(d) {
    if (d.t === 'inp') {
      if (d.seq <= this.inputSeq) return;
      this.inputSeq = d.seq;
      const I = PT.Input, k = d.k || {};
      for (const key of ['left', 'right', 'up', 'down', 'jump', 'dash', 'squash', 'glow', 'action']) {
        const now = !!k[key], was = !!I.down2[key];
        // 边沿只置位不清除（由主循环 endFrame 消费），避免连续两包把 pressed2 冲掉
        if (now && !was) I.pressed2[key] = true;
        I.down2[key] = now;
      }
    } else if (d.t === 'op') {
      this.onOp(d);
    }
  },
  onOp(d) {
    const P = PT.players[1] || PT.players[0];
    try {
      switch (d.op) {
        case 'useItem': PT.main.useItem(d.id, P); break;
        case 'tame': PT.main.tryTameRat(P); break;
        case 'advanceDialog': PT.ui.advanceDialog(); break;
        case 'craft': PT.ui.craft(d.id); break;
        case 'sleepChoose': PT.ui.chooseSleep(d.mode); break;
        case 'closeCraft': PT.ui.closeCraft(); break;
        case 'closeSleep': PT.ui.closeSleepChoice(); break;
        case 'closeLetter': PT.ui.closeLetter(); break;
        case 'endingAnyKey': PT.ui.endingAnyKey(); break;
        case 'clickProp': {
          const pr = PT.world.props[d.idx];
          // 访客点击的道具可能离房主自己的角色很远：以访客自己的 2P 位置做距离校验
          if (!pr || PT.world.transition || PT.world.freeze) break;
          const reach = (pr.reach || 130) + 90;
          const gp = PT.players[1];
          if (!gp || Math.hypot(pr.x - gp.x, pr.y - gp.feetY) > reach) break;
          PT.world.interact(pr);
          break;
        }
      }
    } catch (e) { console.warn('net op failed', d.op, e); }
  },

  /* ---------------- 访客：处理主机消息 ---------------- */
  onHostMsg(d) {
    if (d.t === 'start') {
      if (this.state === 'joining' || this.state === 'online') {
        this.state = 'online';
        this.reconnectTries = 0;
        this.hideLobby();
        this.showStatus();
        PT.main.newGame(true);
      }
    } else if (d.t === 'snap') {
      this.applySnap(d);
    } else if (d.t === 'ev') {
      if (d.kind === 'toast') PT.ui.toast(d.text);
      else if (d.kind === 'sfx') { /* reserved */ }
    }
  },

  applySnap(s) {
    const o = this._orig;
    const G = JSON.parse(JSON.stringify(s.g));
    PT.G = G;
    // 场景切换（先切场景底图/地形，再覆盖实体）
    if (PT.world.current !== s.sc) {
      PT.world.load(s.sc);
      PT.G = G;
    }
    // 玩家
    if (Array.isArray(s.pl)) {
      for (let i = 0; i < s.pl.length && i < PT.players.length; i++) {
        const src = s.pl[i], p = PT.players[i];
        for (const k in src) { if (k !== 'slot' && k !== 'sprout' && k !== 'w' && k !== 'h' && k !== 'h0') p[k] = src[k]; }
      }
    }
    // 实体
    PT.ents.list = s.en;
    // 世界状态
    PT.world.transition = s.tr ? { t: s.tr.t, dur: s.tr.dur, after: () => {}, done: s.tr.t >= s.tr.dur / 2 } : null;
    PT.world.freeze = !!s.fr;
    if (s.sh) { PT.world.shakeT = s.sh[0]; PT.world.shakeMag = s.sh[1]; }
    PT.world.nearProp = (s.np >= 0 && PT.world.props[s.np]) ? PT.world.props[s.np] : null;
    PT.world.nearWho = (s.nw && PT.players[s.nw - 1]) ? PT.players[s.nw - 1] : null;

    // 主状态机
    if (s.ms === 'ending' && PT.main.state !== 'ending') {
      PT.main.toEnding();
    } else if (s.ms === 'play' && PT.main.state === 'ending') {
      PT.main.afterEnding();
    }
    if (PT.ui.ending && s.ei != null) {
      const e = PT.ui.ending;
      if (e.idx !== s.ei || !!e.done !== !!s.ed) {
        e.idx = s.ei; e.done = !!s.ed; e.t = 0;
        PT.ui.$('ending-next').classList.toggle('hidden', !e.done);
      }
      if (typeof s.et === 'string') PT.ui.$('ending-text').textContent = s.et;
    }

    // 共享面板（dialog / craft / sleep / letter）
    const shared = ['dialog', 'craft', 'sleep', 'letter'];
    const hostOpen = s.ui && shared.includes(s.ui.open) ? s.ui.open : null;
    const localOpen = PT.ui.open;
    if (hostOpen) {
      if (hostOpen === 'dialog') {
        const raw = s.ui.dialogText || '';
        if (localOpen !== 'dialog' || this._dialogRaw !== raw) { this._dialogRaw = raw; PT.ui.dialog(raw); }
      } else if (localOpen !== hostOpen) {
        if (hostOpen === 'craft') PT.ui.openCraft();
        else if (hostOpen === 'sleep') PT.ui.openSleepChoice();
        else if (hostOpen === 'letter') PT.ui.openLetter();
      }
      if (hostOpen === 'craft') {
        const key = JSON.stringify([PT.G.res, PT.G.items, PT.G.parts]);
        if (key !== this._lastCraftKey) { this._lastCraftKey = key; PT.ui.refreshCraft(); }
      }
    } else if (localOpen && shared.includes(localOpen)) {
      this._dialogRaw = null;
      if (localOpen === 'dialog') o.closeDialog.call(PT.ui);
      else if (localOpen === 'craft') o.closeCraft.call(PT.ui);
      else if (localOpen === 'sleep') o.closeSleepChoice.call(PT.ui);
      else if (localOpen === 'letter') o.closeLetter.call(PT.ui);
    }
    // 睡眠过渡镜像
    if (s.sl) {
      if (!PT.ui.sleep) PT.ui.sleep = { phase: s.sl.phase, t: s.sl.t };
      PT.ui.sleep.phase = s.sl.phase; PT.ui.sleep.t = s.sl.t; PT.ui.sleepMode = s.sl.mode;
    } else if (PT.ui.sleep) PT.ui.sleep = null;
    // 壁炉遗书掉落提示
    const drop = this.$('letter-drop');
    if (drop) drop.classList.toggle('hidden', !s.drop);
  },

  /* ---------------- 每帧 tick（main.loop 调用） ---------------- */
  tick(dt, ts) {
    if (!this.active()) return;
    if (this.hbTimer == null) this._startHeartbeat();
    if (this.state === 'online' && this.role === 'host' && this.connected && this.peerConnected) {
      if (ts - this.lastSnapAt >= this.snapMs) {
        this.lastSnapAt = ts;
        this.sendSnap();
      }
    }
    // 访客：每帧上报按键（有变化立即发，按住期间每 100ms 保活重发）
    if (this.state === 'online' && this.role === 'guest' && this.connected && this.hostOnline) {
      this.sendGuestInput();
    }
    // 状态胶囊
    if (this.state === 'online' && ts - (this._statusT || 0) > 500) { this._statusT = ts; this.updateStatus(); }
  },
  sendSnap() {
    const pl = PT.players.map(p => ({
      x: p.x, feetY: p.feetY, vx: p.vx, vy: p.vy, facing: p.facing, onGround: p.onGround, wasGround: p.wasGround,
      state: p.state, animT: p.animT, iframe: p.iframe, dashT: p.dashT, dashCD: p.dashCD, rollT: p.rollT, squashT: p.squashT,
      coyote: p.coyote, jumpBuf: p.jumpBuf, glowStamDelay: p.glowStamDelay, glowing: p.glowing, dead: p.dead,
      buffs: { bounce: p.buffs.bounce, shell: p.buffs.shell, incense: p.buffs.incense }, stam: p.stam, _bossHit: !!p._bossHit,
    }));
    const shared = ['dialog', 'craft', 'sleep', 'letter'];
    const open = shared.includes(PT.ui.open) ? PT.ui.open : null;
    this.toPeer({
      t: 'snap', seq: ++this.snapSeq,
      g: PT.G,
      pl,
      en: PT.ents.list,
      sc: PT.world.current,
      tr: PT.world.transition ? { t: PT.world.transition.t, dur: PT.world.transition.dur } : null,
      fr: !!PT.world.freeze,
      sh: [PT.world.shakeT, PT.world.shakeMag],
      np: PT.world.nearProp ? PT.world.props.indexOf(PT.world.nearProp) : -1,
      nw: PT.world.nearWho ? PT.world.nearWho.slot : 0,
      ui: { open, dialogText: PT.ui.type ? PT.ui.type.full : null },
      sl: PT.ui.sleep ? { phase: PT.ui.sleep.phase, t: PT.ui.sleep.t, mode: PT.ui.sleepMode } : null,
      ms: PT.main.state,
      et: this.$('ending-text') ? this.$('ending-text').textContent : '',
      ei: PT.ui.ending ? PT.ui.ending.idx : 0,
      ed: PT.ui.ending ? !!PT.ui.ending.done : false,
      drop: (() => { const d = this.$('letter-drop'); return !!(d && !d.classList.contains('hidden')); })(),
    });
  },
  sendGuestInput() {
    const I = PT.Input;
    const k = {
      left: !!(I.isDown('left') || I.isDown2('left')), right: !!(I.isDown('right') || I.isDown2('right')),
      up: !!(I.isDown('up') || I.isDown2('up')), down: !!(I.isDown('down') || I.isDown2('down')),
      jump: !!(I.isDown('jump') || I.isDown2('jump')), dash: !!(I.isDown('dash') || I.isDown2('dash')),
      squash: !!(I.isDown('squash') || I.isDown2('squash')), glow: !!(I.isDown('glow') || I.isDown2('glow')),
      // 交互键：按住上报 + 捕获快速点按的边缘（keydown/keyup 落在同一帧之间也不会丢）
      action: (I.isDown('action') || I.isDown2('action') || I.justPressed('action') || I.justPressed2('action')) && !PT.ui.open && PT.main.state === 'play',
    };
    const str = JSON.stringify(k);
    const now = performance.now();
    if (str !== this.lastKeysStr || now - this.lastInputAt > 100) {
      this.lastKeysStr = str; this.lastInputAt = now;
      this.send({ t: 'to', d: { t: 'inp', seq: ++this.inputSeq, k } });
    }
  },
  _startHeartbeat() {
    if (this.hbTimer) return;
    this.hbTimer = setInterval(() => {
      if (!this.active()) { clearInterval(this.hbTimer); this.hbTimer = null; return; }
      if (!this.connected || !this.ws) return;
      const now = performance.now();
      // 断流检测：8 秒没有任何消息 → 主动关闭触发重连
      if (this.lastMsgAt && now - this.lastMsgAt > 8000) {
        try { this.ws.close(); } catch (e) {}
        return;
      }
      this._pingAt = now;
      this.send({ t: 'ping', ts: now });
    }, 2000);
  },

  /* ---------------- 访客请求 ---------------- */
  request(op, extra) { this.toPeer(Object.assign({ t: 'op', op }, extra || {})); },

  /* ---------------- 包装 ui / main（访客拦截写操作） ---------------- */
  _bindUi() {
    const o = this._orig, N = this;
    const ui = PT.ui, main = PT.main;
    ui.advanceDialog = function () {
      if (N.isGuest()) {
        if (N.state !== 'online' || N.pausedNow()) return;
        if (this.open !== 'dialog' || !this.type) return;
        // 访客本地先把打字机补全，同时请房主推进（房主的打字机可能还没走完 → 先跳过；已走完 → 关闭）
        if (this.type.shown < this.type.full.length) this.type.shown = this.type.full.length;
        N.request('advanceDialog'); return;
      }
      return o.advanceDialog.apply(this, arguments);
    };
    ui.craft = function (id) {
      if (N.isGuest()) { if (N.state === 'online' && !N.pausedNow()) N.request('craft', { id }); return; }
      return o.craft.apply(this, arguments);
    };
    ui.chooseSleep = function (mode) {
      if (N.isGuest()) { if (N.state === 'online' && !N.pausedNow()) N.request('sleepChoose', { mode }); return; }
      return o.chooseSleep.apply(this, arguments);
    };
    ui.closeCraft = function () {
      if (N.isGuest()) { if (N.state === 'online') N.request('closeCraft'); return; }
      return o.closeCraft.apply(this, arguments);
    };
    ui.closeSleepChoice = function () {
      if (N.isGuest()) { if (N.state === 'online') N.request('closeSleep'); return; }
      return o.closeSleepChoice.apply(this, arguments);
    };
    ui.closeLetter = function () {
      if (N.isGuest()) { if (N.state === 'online') N.request('closeLetter'); return; }
      return o.closeLetter.apply(this, arguments);
    };
    ui.endingAnyKey = function () {
      if (N.isGuest()) { if (N.state === 'online' && !N.pausedNow()) N.request('endingAnyKey'); return; }
      return o.endingAnyKey.apply(this, arguments);
    };
    ui.toast = function (text) {
      const r = o.toast.apply(this, arguments);
      if (N.isHost() && N.state === 'online' && N.peerConnected) N.toPeer({ t: 'ev', kind: 'toast', text: this.$('toast').textContent });
      return r;
    };
    main.useItem = function (id, who) {
      if (N.isGuest()) { if (N.state === 'online' && !N.pausedNow()) N.request('useItem', { id }); return; }
      return o.useItem.apply(this, arguments);
    };
    main.tryTameRat = function (who) {
      if (N.isGuest()) { if (N.state === 'online' && !N.pausedNow()) N.request('tame'); return; }
      return o.tryTameRat.apply(this, arguments);
    };
  },

  /* ---------------- DOM ---------------- */
  _bindDom() {
    const N = this, $ = id => document.getElementById(id);
    if (!$('btn-lan')) return;
    $('btn-lan').onclick = () => { N.init(); N.openLobby(); };
    $('btn-lan-mode-host').onclick = () => N.createRoom();
    $('btn-lan-mode-guest').onclick = () => { N.showLobby('guest'); const inp = $('lan-code'); if (inp) { inp.value = ''; setTimeout(() => { try { inp.focus(); } catch (e) {} }, 30); } };
    $('btn-lan-back').onclick = () => { if (N.state === 'joining') N.reset(); N.openLobby(); };
    $('btn-lan-join').onclick = () => N.joinRoom($('lan-code').value);
    $('lan-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); N.joinRoom($('lan-code').value); } });
    $('btn-lan-start').onclick = () => N.startGame();
    $('btn-lan-leave').onclick = () => { N.leave(false); };
    $('btn-lan-close').onclick = () => { if (N.state === 'hosting') { N.send({ t: 'close' }); } else if (N.state === 'joining') { N.send({ t: 'leave' }); } N.reset(); };
    $('lan-notice-btn').onclick = () => { N.leave(true); PT.main.backToTitle(); };
    $('lan-leave-btn').onclick = () => { if (confirm(N.role === 'host' ? '结束联机并返回标题？朋友会被断开。' : '离开房间并返回标题？')) { N.leave(false); } };
  },
  openLobby() {
    const $ = id => document.getElementById(id);
    this.hideNotice();
    $('lan-lobby').classList.remove('hidden');
    this.showLobby('choose');
    const info = this.$('lan-url-hint');
    if (info) info.textContent = '本机地址：' + location.origin + '  ·  同一局域网的设备请用 http://<房主IP>:' + (location.port || '8899') + '/ 打开';
  },
  hideLobby() { const el = this.$('lan-lobby'); if (el) el.classList.add('hidden'); },
  showLobby(mode) {
    const $ = id => document.getElementById(id);
    $('lan-lobby').classList.remove('hidden');
    $('lan-step-choose').classList.toggle('hidden', mode !== 'choose');
    $('lan-step-host').classList.toggle('hidden', mode !== 'host');
    $('lan-step-guest').classList.toggle('hidden', mode !== 'guest');
    $('lan-err').textContent = '';
    if (mode === 'host') { $('lan-code-big').textContent = '····'; $('btn-lan-start').disabled = true; $('lan-host-status').textContent = '正在创建房间……'; $('lan-guest-count').textContent = '等待玩家加入（0/1）'; }
    if (mode === 'guest') { $('lan-guest-status').textContent = ''; }
  },
  renderHostRoom() {
    const $ = id => document.getElementById(id);
    if (!$('lan-code-big')) return;
    $('lan-code-big').textContent = this.code || '····';
    $('btn-lan-start').disabled = !this.peerConnected;
    $('lan-host-status').textContent = this.peerConnected ? '玩家已加入！准备好后点击「开始冒险」' : '等待朋友加入……';
    $('lan-guest-count').textContent = this.peerConnected ? '玩家已加入（1/1）' : '等待玩家加入（0/1）';
    const ipEl = $('lan-host-url');
    if (ipEl && !ipEl._filled) {
      ipEl._filled = true;
      ipEl.textContent = location.origin + '/';
      if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
        // 本机打开时尽量显示局域网地址，方便朋友输入
        try {
          fetch('/api/info').then(r => r.json()).then(info => {
            const ips = (info && info.ips) || [];
            if (ips.length) ipEl.textContent = 'http://' + ips[0] + ':' + (info.port || location.port) + '/';
          }).catch(() => {});
        } catch (e) {}
      }
    }
  },
  lobbyStatus(text) {
    const $ = id => document.getElementById(id);
    if (this.role === 'host') { if ($('lan-host-status')) $('lan-host-status').textContent = text; }
    else if (this.role === 'guest') { if ($('lan-guest-status')) $('lan-guest-status').textContent = text; }
  },
  lobbyError(text) {
    const $ = id => document.getElementById(id);
    if ($('lan-err')) $('lan-err').textContent = text;
    this.lobbyStatus(text);
  },
  showNotice(text, final) {
    const $ = id => document.getElementById(id);
    const el = $('lan-notice'); if (!el) return;
    $('lan-notice-text').textContent = text;
    $('lan-notice-btn').classList.toggle('hidden', !final);
    el.classList.remove('hidden');
  },
  hideNotice() { const el = this.$('lan-notice'); if (el) el.classList.add('hidden'); },
  showStatus() { const el = this.$('lan-status'); if (el) el.classList.remove('hidden'); this.updateStatus(); },
  hideStatus() { const el = this.$('lan-status'); if (el) el.classList.add('hidden'); },
  updateStatus() {
    const el = this.$('lan-status'); if (!el) return;
    if (!this.active()) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const who = this.role === 'host' ? '房主' : '访客';
    const conn = !this.connected ? '重连中…' : (this.peerConnected || this.hostOnline || this.state !== 'online') ? '已连接' : '等待对方…';
    const sp = this.$('lan-status-text') || el;
    sp.textContent = '🏮 局域网联机 · ' + who + ' · 房间 ' + (this.code || '····') + ' · ' + conn;
  },
};

window.addEventListener('DOMContentLoaded', () => { try { PT.Net.init(); } catch (e) { console.warn('net init failed', e); } });
