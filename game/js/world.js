/* ============================================================
 * world.js — 场景运行时：平台碰撞 / 道具交互 / 场景传送 / 死亡重生
 * ============================================================ */
PT.world = {
  current: null,
  grounds: [], plats: [], props: [], exits: [], fog: null,
  nearProp: null,
  freeze: false,                    // 传送/睡眠/死亡时冻结玩法更新
  transition: null,                 // { t, dur, mid, after }
  shakeT: 0, shakeMag: 0,
  stoveT: 0,                       // 炉火耐久累计（游戏分钟）
  saveT: 0,

  /* ---------------- 加载场景 ----------------
   * 注意：调用方须先保证场景底图已加载（PT.ensureScene / main 的 goTo 已处理） */
  load(id, at) {
    const S = PT.DATA.scenes[id];
    if (!S) return;
    this.current = id;
    this.grounds = S.ground.map(g => Object.assign({}, g));
    this.plats = S.plats.map(p => Object.assign({}, p));
    this.exits = S.exits.map(e => Object.assign({}, e));
    this.fog = S.fog ? Object.assign({}, S.fog) : null;
    this.nearProp = null;
    this.props = [];                       // 必须清空：否则旧场景的床/炉火/指示牌会累积到后续每个场景

    // 实体重建
    PT.ents.clear();
    S.props.forEach(p => {
      if (p.type === 'res') PT.ents.addRes(p.kind, p.x, p.y, p.zone, p.zoneY);
      else if (p.type === 'diary' || p.type === 'part') PT.ents.addPickup(p.type, p.id, p.x, p.y, PT.DATA.parts[p.id] ? PT.DATA.parts[p.id].name : '日记残页');
      else this.props.push(Object.assign({}, p));
    });
    // 永夜解除后，忠于黑暗的雾蛾不再生成（光明世界里没有它们的容身之处）
    S.enemies.forEach(e => {
      if (PT.G.flags.dawn && e.kind === 'moth') return;
      PT.ents.addEnemy(Object.assign({}, e));
    });
    // 驯化的影鼠伙伴：跨场景追随玩家（最多 3 只）
    for (let i = 0; i < PT.G.tamedRatCount; i++) PT.ents.addTamedRat();

    // 竞技场：Boss 常驻（每次进入都重新生成；标志只 gate 首次开场对白）
    // 旧逻辑把生成 gate 在持久化标志上，离场再进/读档后 Boss 消失 → 竞技场空空荡荡
    if (id === 'arena' && !PT.G.flags.bossDead) {
      PT.ents.addBoss();
      if (!PT.G.flags.bossSpawned) {
        PT.G.flags.bossSpawned = true;
        PT.ents.unlockBestiary('boss');
        PT.ui.dialog('地面在震动。\n有什么巨大的东西就在这里——只是你看不见它。\n\n（用日光瓶照出形体，再冲刺撞击；一次照形里连中 3 次可让它瘫痪）');
      }
    }
    if (id === 'arena' && PT.G.flags.bossDead) {
      PT.ui.toast('竞技场空空荡荡。浓雾散了，天边泛着灰白。');
    }

    // 玩家落点：1P 按规则定位，2P 身旁错开 70px。
    // 偏移方向随入境边切换——左入境时出口区在画面左缘（x 0..56），2P 必须靠右；
    // 右入境时出口区在右缘（x 1480..1536），2P 靠左。避免落点即触发出口来回弹。
    // at 未指定（newGame / continueGame / 程序化 load）：保留 resetPlayers 已摆好的相对位置，不重算。
    PT.players.forEach((p, i) => {
      if (at === 'left') p.x = i === 0 ? 130 : 200;
      else if (at === 'right') p.x = i === 0 ? 1406 : 1336;
      p.feetY = this.groundTopAt(p.x, 0) ?? 900;
      p.vx = p.vy = 0;
      p.iframe = 0.6;
    });
    if (PT.G.stove == null) PT.G.stove = 10;   // 旧档兼容
    PT.G.scene = id;
    this.saveT = 0;
  },

  /* 查询 x 处最近的可站立面（仅地面与平台顶） */
  groundTopAt(x, y) {
    let best = null;
    const cand = [...this.grounds, ...this.plats.map(p => ({ x: p.x, y: p.y, w: p.w, h: 20 }))];
    for (const s of cand) {
      if (x >= s.x && x <= s.x + s.w) {
        if (best === null || s.y < best) best = s.y;
      }
    }
    return best;
  },

  /* ---------------- 玩家移动与碰撞 ---------------- */
  moveAndCollide(p, dt) {
    const solids = [
      ...this.grounds.map(g => ({ x: g.x, y: g.y, w: g.w, h: g.h, oneway: false })),
      ...this.plats.map(pl => ({ x: pl.x, y: pl.y, w: pl.w, h: 22, oneway: true })),
    ];
    // X 轴
    p.x += p.vx * dt;
    for (const s of solids) {
      if (s.oneway) continue;
      const b = { x: p.x - p.w / 2, y: p.feetY - p.h + 2, w: p.w, h: p.h - 4 };
      if (PT.aabb(b, s)) {
        if (p.vx > 0) p.x = s.x - p.w / 2; else if (p.vx < 0) p.x = s.x + s.w + p.w / 2;
        p.vx = 0;
      }
    }
    p.x = PT.clamp(p.x, 30, PT.W - 30);
    // Y 轴
    const prevFeet = p.feetY;
    p.feetY += p.vy * dt;
    p.onGround = false;
    for (const s of solids) {
      const b = { x: p.x - p.w / 2 + 2, y: p.feetY - p.h, w: p.w - 4, h: p.h };
      if (!PT.aabb(b, s)) continue;
      if (s.oneway) {
        if (p.vy >= 0 && prevFeet <= s.y + 2) { p.feetY = s.y; p.vy = 0; p.onGround = true; }
      } else {
        if (p.vy > 0) { p.feetY = s.y; p.vy = 0; p.onGround = true; }
        else if (p.vy < 0) { p.feetY = s.y + s.h + p.h; p.vy = 0; }
      }
    }
    if (p.feetY > PT.H + 200) { p.damage(1, p.x); p.feetY = 800; p.vy = 0; }
  },

  /* ---------------- 交互 ---------------- */
  /* 任一玩家均可交互：扫描所有玩家，返回最近的 { prop, who }（prop.reach 可覆盖默认 130） */
  nearestProp() {
    let best = null, who = null, bd = Infinity;
    for (const p of PT.players) {
      for (const pr of this.props) {
        if (pr.type === 'diary' || pr.type === 'part' || pr.type === 'res') continue;
        const d = Math.hypot(pr.x - p.x, pr.y - p.feetY);
        if (d < bd && d < (pr.reach || 130)) { bd = d; best = pr; who = p; }
      }
    }
    return best ? { prop: best, who } : null;
  },

  /* 画布点击命中可点击道具（木屋木门：院子画面中点击进入）。
   * 画布无相机，世界坐标 = 画布坐标；调用方负责把屏幕坐标按画布缩放换算。 */
  tryClickProp(wx, wy) {
    if (this.transition || this.freeze) return false;
    for (const pr of this.props) {
      if (!pr.clickable) continue;
      const hw = pr.clickW || 60, hh = pr.clickH || 110;
      if (Math.abs(wx - pr.x) <= hw && wy >= pr.y - hh && wy <= pr.y + hh * 0.6) {
        // 联机：访客点击 → 请求房主执行（房主权威）
        if (PT.Net && PT.Net.isGuest()) {
          if (PT.Net.state === 'online' && !PT.Net.pausedNow()) PT.Net.request('clickProp', { idx: this.props.indexOf(pr) });
          return true;
        }
        this.interact(pr);
        return true;
      }
    }
    return false;
  },

  interact(pr) {
    if (!pr) return;
    // 联机：访客的交互统一交给房主执行（避免两端各自改状态）
    if (PT.Net && PT.Net.isGuest()) {
      if (PT.Net.state === 'online' && !PT.Net.pausedNow()) PT.Net.request('clickProp', { idx: this.props.indexOf(pr) });
      return;
    }
    switch (pr.type) {
      case 'sign': {
        // 指示牌：首次阅读收录进日记·教程，之后只提示去日记翻看
        const key = this.current;              // 每个场景至多一块牌子，场景 id 即唯一键
        if (!PT.G.readSigns.includes(key)) {
          PT.G.readSigns.push(key);
          PT.Save.save();
          PT.ui.dialog(pr.text);
        } else {
          PT.ui.toast('这块指示牌已收录进日记 · 教程');
        }
        break;
      }
      case 'fountain': {
        // 喷泉（炼金台）：未满时恢复 1 点心，并打开炼金面板
        const G = PT.G;
        if (G.hp < G.maxHp) {
          G.hp = Math.min(G.maxHp, G.hp + 1);
          PT.ents.pop(pr.x, pr.y - 160, '♥ +1', '#ff9fb0');
          PT.Audio.pickup();
          PT.ui.toast('喷泉的祝福：恢复 1 点心');
          PT.Save.save();
        }
        PT.ui.openCraft();
        break;
      }
      case 'bed':
        PT.ui.openSleepChoice();
        break;
      case 'door':
        // 木屋木门：进入屋内（与出口区传送等价，落点在门内右侧）
        this.goTo(pr.to, 'right');
        PT.ui.toast('推开木门，走进木屋');
        PT.Save.save();
        break;
      case 'chest':
        if (!PT.G.flags.chestTaken) {
          PT.G.flags.chestTaken = true;
          PT.G.items.sunbottle++;
          PT.Audio.craft();
          PT.ui.toast('宝箱：获得 日光瓶 ×1（按 5 使用）');
        } else PT.ents.pop(pr.x, pr.y - 120, '已经空了', '#8f86a3');
        break;
      case 'stove': {
        // 结局彩蛋：永夜解除后，壁炉灰烬里藏着爷爷最后一张笔记
        if (PT.G.flags.dawn) {
          if (!PT.G.flags.letterRead) PT.ui.showLetterDrop();
          else PT.ui.toast('壁炉里只剩灰烬了……那张笔记你已经带在身上');
          break;
        }
        // 炉火合成：苔藓 ×1 + 木头 ×1 = 2 小时耐久，上限 10
        const need = 10 - PT.G.stove;
        if (need <= 0) { PT.ui.toast('炉火正旺，无需添柴'); break; }
        const moss = PT.G.res.moss || 0, wood = PT.G.res.wood || 0;
        if (moss <= 0 || wood <= 0) {
          PT.ui.toast(`合成炉火需要苔藓和木头（现有 苔藓×${moss} 木头×${wood}）——去院子和密林采集`);
          break;
        }
        let n = Math.min(Math.floor(need / 2), moss, wood);
        if (n === 0) n = 1;                     // 差 1 小时时也允许合成一次（封顶 10）
        PT.G.res.moss -= n;
        PT.G.res.wood -= n;
        PT.G.stove = Math.min(10, PT.G.stove + n * 2);
        PT.Audio.craft();
        PT.ui.toast(`合成炉火 ×${n}（苔藓×${n} + 木头×${n}）· 炉火剩余 ${PT.G.stove} 小时`);
        break;
      }
    }
  },

  /* ---------------- 场景传送 ----------------
   * P1：先等目标场景底图就绪（异步），再开始黑场过渡；避免切到未加载场景时出现空白 */
  goTo(to, at) {
    if (this.freeze) return;
    this.freeze = true;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      this.transition = {
        t: 0, dur: 0.5,
        after: () => { this.load(to, at); this.freeze = false; },
      };
    };
    if (PT.hasAsset(PT.SCENE_ASSETS[to])) { start(); return; }
    this.transition = null;
    PT.ui.toast('正在前往下一处……');
    PT.ensureScene(to, () => { start(); });
    // 兜底：底图加载挂起或失败时也继续切场景，避免永久卡在门口
    setTimeout(start, 1500);
  },

  onPlayerDeath() {
    if (this.transition) return;
    PT.G.stats.deaths++;
    this.freeze = true;
    this.transition = {
      t: 0, dur: 1.1,
      after: () => {
        const G = PT.G;
        G.hp = G.maxHp; G.stam = G.maxStam;
        G.time = 360;                       // 回到清晨
        // 双人一起在木屋重生（共享生命）
        PT.players.forEach((p, i) => {
          p.init(1300 - i * 70, 916);
          p.buffs = { bounce: 0, shell: 0, incense: 0 };
        });
        this.load('cabin', 'right');
        this.freeze = false;
        PT.ui.toast('你在木屋的床上醒来……又是清晨。');
        PT.Save.save();
      },
    };
  },

  onBossDead() {
    PT.Save.save();
    PT.main.toEnding();
  },

  shake(mag, t) { this.shakeMag = Math.max(this.shakeMag, mag); this.shakeT = Math.max(this.shakeT, t); },

  /* ---------------- 更新 ---------------- */
  update(dt) {
    // N2：局域网访客不跑模拟，只渲染房主快照
    if (PT.Net && PT.Net.isGuest()) return;
    // 屏幕震动衰减
    if (this.shakeT > 0) { this.shakeT -= dt; if (this.shakeT <= 0) this.shakeMag = 0; }

    // 传送过渡
    if (this.transition) {
      this.transition.t += dt;
      if (!this.transition.done && this.transition.t >= this.transition.dur / 2) {
        this.transition.done = true;
        this.transition.after();
      }
      if (this.transition.t >= this.transition.dur) this.transition = null;
      return;
    }
    if (this.freeze) return;

    const tBefore = PT.G.time;
    PT.DayNight.update(dt);
    // 炉火燃烧：仅在木屋屋内，1 耐久 = 1 游戏小时（60 游戏分钟）
    if (this.current === 'cabin' && PT.G.stove > 0) {
      this.stoveT += (PT.G.time - tBefore + 1440) % 1440;
      while (this.stoveT >= 60 && PT.G.stove > 0) {
        this.stoveT -= 60;
        PT.G.stove--;
        if (PT.G.stove === 0) PT.ui.toast('炉火熄灭了……按 E 用苔藓和木头合成');
      }
    }
    PT.players.forEach(p => p.update(dt));
    PT.ents.update(dt);

    // 出口检测（任一玩家碰到即全队传送）
    for (const ex of this.exits) {
      for (const p of PT.players) {
        if (PT.aabb(p.aabb(), ex)) {
          this.goTo(ex.to, ex.at);
          PT.ui.toast(ex.text);
          PT.Save.save();
          return;
        }
      }
    }
    // 交互检测（任一玩家按交互键均可）
    const np = this.nearestProp();
    this.nearProp = np ? np.prop : null;
    this.nearWho = np ? np.who : null;
    if (this.nearProp && (PT.Input.justPressed('action') || PT.Input.justPressed2('action'))) {
      this.interact(this.nearProp);
    }

    // 自动存档
    this.saveT += dt;
    if (this.saveT > 20) { this.saveT = 0; PT.Save.save(); }
  },

  /* ---------------- 绘制 ---------------- */
  draw(ctx) {
    const S = PT.DATA.scenes[this.current];
    if (!S) return;
    const bg = PT.assets[S.bg];
    if (bg && bg.width) ctx.drawImage(bg, 0, 0, PT.W, PT.H);
    else { ctx.fillStyle = '#0d0a14'; ctx.fillRect(0, 0, PT.W, PT.H); }

    // 平台可视化（细长的深色岩沿）
    const platThemes = {
      cabin:  { body: '#4a311f', rim: '#8f6745', detail: '#2d1c10', accent: '#c29263', mode: 'wood' },
      yard:   { body: '#3b3746', rim: '#7b7285', detail: '#24212c', accent: '#5a7d60', mode: 'stone' },
      meadow: { body: '#273a38', rim: '#5e8a7d', detail: '#182625', accent: '#8ad4b8', mode: 'moss' },
      grass:  { body: '#252e42', rim: '#5c7094', detail: '#151b29', accent: '#7fa4d9', mode: 'stone' },
      forest: { body: '#281d38', rim: '#6f548c', detail: '#171022', accent: '#99e08c', mode: 'moss' },
      arena:  { body: '#1a1326', rim: '#6a78c9', detail: '#0d0914', accent: '#b7c8ff', mode: 'crystal' },
    };
    const pt = platThemes[this.current] || platThemes.grass;
    for (const pl of this.plats) {
      // 下方柔和渐变阴影
      const sh = ctx.createLinearGradient(0, pl.y + 12, 0, pl.y + 34);
      sh.addColorStop(0, 'rgba(6,4,12,.52)');
      sh.addColorStop(1, 'rgba(6,4,12,0)');
      ctx.fillStyle = sh;
      ctx.fillRect(pl.x + 4, pl.y + 12, pl.w - 8, 22);
      // 主体低对比岩沿/木板
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = pt.body;
      ctx.fillRect(pl.x, pl.y + 2, pl.w, 12);
      ctx.fillStyle = pt.detail;
      ctx.fillRect(pl.x, pl.y + 12, pl.w, 4);
      ctx.fillStyle = pt.rim;
      ctx.fillRect(pl.x, pl.y, pl.w, 3);
      // 场景化像素细节点缀
      if (pt.mode === 'wood') {
        ctx.fillStyle = pt.detail;
        for (let sx = pl.x + 36; sx < pl.x + pl.w - 16; sx += 44) ctx.fillRect(sx, pl.y + 3, 2, 10);
        ctx.fillStyle = pt.accent;
        for (let sx = pl.x + 10; sx < pl.x + pl.w - 10; sx += 44) ctx.fillRect(sx, pl.y + 5, 2, 2);
      } else if (pt.mode === 'moss') {
        ctx.fillStyle = pt.accent;
        ctx.globalAlpha = 0.55;
        for (let sx = pl.x + 12; sx < pl.x + pl.w - 16; sx += 34) {
          ctx.fillRect(sx, pl.y - 1, 8, 2);
          ctx.fillRect(sx + 2, pl.y + 2, 3, 4);
        }
      } else if (pt.mode === 'crystal') {
        ctx.fillStyle = pt.accent;
        ctx.globalAlpha = 0.5;
        for (let sx = pl.x + 20; sx < pl.x + pl.w - 20; sx += 52) ctx.fillRect(sx, pl.y + 1, 10, 2);
      } else {
        ctx.fillStyle = pt.detail;
        for (let sx = pl.x + 28; sx < pl.x + pl.w - 14; sx += 38) ctx.fillRect(sx, pl.y + 3, 2, 9);
        ctx.fillStyle = pt.accent;
        ctx.globalAlpha = 0.45;
        for (let sx = pl.x + 10; sx < pl.x + pl.w - 14; sx += 64) ctx.fillRect(sx, pl.y - 1, 6, 2);
      }
      ctx.restore();
    }

    // 浓雾（森林）
    if (this.fog) this.drawFog(ctx);

    PT.ents.draw(ctx);

    // 道具绘制
    for (const pr of this.props) {
      if (pr.type === 'sign') {
        PT.drawImg(ctx, 'ui_signpost', pr.x, pr.y, 120);
      } else if (pr.type === 'door') {
        // 木屋木门（背景图已有门体）：暖灯光溢 + 浮动提示，表明可点击进入
        const t = performance.now() / 1000;
        const g = ctx.createRadialGradient(pr.x, pr.y - 25, 6, pr.x, pr.y - 25, 120);
        g.addColorStop(0, 'rgba(255,196,110,.22)');
        g.addColorStop(1, 'rgba(255,196,110,0)');
        ctx.fillStyle = g;
        ctx.fillRect(pr.x - 120, pr.y - 145, 240, 240);
        // 浮动小标签（靠近时由交互提示接管，此处负责远处可发现性）
        const bob = Math.sin(t * 2.2) * 3;
        ctx.font = '500 15px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        const lw = 108, lx = pr.x - lw / 2, ly = pr.y - 78 + bob;
        ctx.fillStyle = 'rgba(16,11,28,.72)';
        ctx.beginPath(); ctx.roundRect(lx, ly - 14, lw, 24, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,196,110,.5)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(lx, ly - 14, lw, 24, 7); ctx.stroke();
        ctx.fillStyle = '#ffd9a0';
        ctx.fillText('点击 · 进入木屋', pr.x, ly + 3);
      } else if (pr.type === 'bed') {
        const z = Math.sin(performance.now() / 600) * 4;
        ctx.font = '600 26px serif'; ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(230,220,255,.75)';
        ctx.fillText('Z', pr.x - 60, pr.y - 130 + z);
        ctx.fillText('z', pr.x - 30, pr.y - 160 + z);
      } else if (pr.type === 'fountain') {
        // 居中高喷泉：厚重石阶基座 + 双盆 + 粗壮凹槽柱 + 科林斯柱头；四周堆满瓶瓶罐罐；E 互动恢复 1 点心并打开炼金
        const fx = pr.x, fy = pr.y, t = performance.now() / 1000;
        // 环境光晕（覆盖整座高喷泉，中心对齐柱身）
        const ag = ctx.createRadialGradient(fx, fy - 268, 10, fx, fy - 268, 340);
        ag.addColorStop(0, 'rgba(120,220,210,.16)');
        ag.addColorStop(1, 'rgba(120,220,210,0)');
        ctx.fillStyle = ag;
        ctx.fillRect(fx - 340, fy - 628, 680, 720);

        /* ---- 四周堆满的瓶瓶罐罐（画在石盆后方）---- */
        const bottle = (dx, h, c, tilt, wide) => {
          ctx.save();
          ctx.translate(fx + dx, fy - 2);
          ctx.rotate(tilt);
          ctx.fillStyle = 'rgba(20,16,34,.35)';               // 底座阴影
          ctx.beginPath(); ctx.ellipse(0, 2, wide ? 16 : 13, 5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = .92;
          ctx.fillStyle = c;                                  // 瓶身
          ctx.beginPath(); ctx.roundRect(wide ? -11 : -8, -h, wide ? 22 : 16, h, 5); ctx.fill();
          ctx.beginPath(); ctx.roundRect(-3.5, -h - 9, 7, 10, 2); ctx.fill();   // 瓶颈
          ctx.fillStyle = '#8a6a4a';                          // 软木塞
          ctx.beginPath(); ctx.roundRect(-4.5, -h - 13, 9, 5, 2); ctx.fill();
          ctx.globalAlpha = .45;                              // 瓶身高光
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.roundRect(-5, -h + 4, 3, h - 10, 2); ctx.fill();
          ctx.restore();
        };
        // 后圈大堆（左右各 4 只，高低错落；外移到石阶（rx152）之外）
        const pileBack = [
          [-255, 46, '#9fd89f', -0.14], [-225, 54, '#c8b0ff', 0.10], [-198, 40, '#e89fb0', -0.06], [-175, 50, '#8fd8e8', 0.08],
          [ 175, 44, '#f0c86a', -0.09], [ 198, 52, '#9fd89f', 0.11], [ 225, 42, '#a8b8ff', -0.07], [ 255, 48, '#f09868', 0.13],
        ];
        for (const [dx, h, c, tl] of pileBack) bottle(dx, h, c, tl, h >= 46);
        // 前圈堆高（左右各 3 只，错落挡住后圈）
        const pileFront = [
          [-245, 34, '#f0c86a', 0.16, true], [-215, 42, '#8fd8e8', -0.11], [-188, 30, '#c8b0ff', 0.06],
          [ 188, 36, '#e89fb0', -0.14, true], [ 215, 44, '#f09868', 0.09], [ 245, 32, '#9fd89f', -0.05],
        ];
        for (const [dx, h, c, tl, w] of pileFront) bottle(dx, h, c, tl, !!w);
        // 躺倒的瓶（斜靠在堆上，左右各 2 只）
        const lying = (dx, c) => {
          ctx.save();
          ctx.translate(fx + dx, fy - 8);
          ctx.rotate(1.42);
          ctx.globalAlpha = .92;
          ctx.fillStyle = c;
          ctx.beginPath(); ctx.roundRect(-8, -22, 16, 30, 5); ctx.fill();
          ctx.beginPath(); ctx.roundRect(-3.5, -31, 7, 10, 2); ctx.fill();
          ctx.fillStyle = '#8a6a4a';
          ctx.beginPath(); ctx.roundRect(-4.5, -35, 9, 5, 2); ctx.fill();
          ctx.restore();
        };
        lying(-268, '#8fd8e8'); lying(-215, '#f09868'); lying(215, '#c8b0ff'); lying(268, '#9fd89f');
        /* ---- 古希腊式高喷泉（厚重石阶基座 + 双盆 + 粗壮凹槽柱 + 科林斯柱头，总高约 535px）---- */
        const SD = '#4a4560', SM = '#6f6a8c', SL = '#8e88a8', SH = '#b6afcc';   // 大理石色阶
        // 凹槽石柱（梯形 + 受光面 + 四道竖槽，多立克柱身）
        const column = (y0, y1, w0, w1) => {
            ctx.fillStyle = SM;
            ctx.beginPath();
            ctx.moveTo(fx - w0 / 2, y0); ctx.lineTo(fx + w0 / 2, y0);
            ctx.lineTo(fx + w1 / 2, y1); ctx.lineTo(fx - w1 / 2, y1);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = SL;                                        // 受光面（右上光源）
            ctx.beginPath();
            ctx.moveTo(fx - w0 * 0.06, y0); ctx.lineTo(fx + w0 * 0.28, y0);
            ctx.lineTo(fx + w1 * 0.28, y1); ctx.lineTo(fx - w1 * 0.06, y1);
            ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(20,16,34,.30)'; ctx.lineWidth = 2;  // 四道凹槽
            for (const k of [-0.36, -0.12, 0.12, 0.36]) {
                ctx.beginPath();
                ctx.moveTo(fx + w0 * k, y0 + 2); ctx.lineTo(fx + w1 * k, y1 - 2);
                ctx.stroke();
            }
        };
        // 科林斯式柱头（宽大外翻环 + 左右莨苕叶）
        const capital = (y, rx) => {
            ctx.fillStyle = SD;                                              // 投影
            ctx.beginPath(); ctx.ellipse(fx, y + 6, rx + 9, 12, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SM;                                              // 环体
            ctx.beginPath(); ctx.ellipse(fx, y, rx, 10, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SL;                                              // 受光环
            ctx.beginPath(); ctx.ellipse(fx, y - 3, rx - 5, 7, 0, 0, Math.PI * 2); ctx.fill();
            for (const s of [-1, 1]) {                                       // 左右莨苕叶（向上卷）
                ctx.fillStyle = SH;
                ctx.beginPath();
                ctx.moveTo(fx + s * (rx - 8), y + 3);
                ctx.quadraticCurveTo(fx + s * (rx + 11), y - 9, fx + s * (rx - 2), y - 18);
                ctx.quadraticCurveTo(fx + s * (rx + 9), y - 5, fx + s * (rx - 8), y + 3);
                ctx.fill();
            }
        };
        // 水盆（盘沿 + 盆壁厚度 + 内壁水深 + 水面渐变）
        const basin = (y, rx, ry, waterRx, deep, wall) => {
            ctx.fillStyle = SD;                                              // 盆底沿
            ctx.beginPath(); ctx.ellipse(fx, y + wall, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#5c5678';                                       // 盆壁
            ctx.fillRect(fx - rx * 0.99, y, rx * 1.98, wall);
            ctx.fillStyle = SL;                                              // 盆壁受光
            ctx.fillRect(fx - rx * 0.22, y, rx * 0.34, wall);
            ctx.fillStyle = SD;                                              // 盘沿投影
            ctx.beginPath(); ctx.ellipse(fx, y + 3, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SM;                                              // 盘沿
            ctx.beginPath(); ctx.ellipse(fx, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SL;                                              // 盘沿受光
            ctx.beginPath(); ctx.ellipse(fx, y - 2, rx - 4, ry - 2, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = deep ? '#3f5a78' : '#46648a';                    // 内壁水深
            ctx.beginPath(); ctx.ellipse(fx, y - 1, rx - 12, ry - 5, 0, 0, Math.PI * 2); ctx.fill();
            const wg = ctx.createRadialGradient(fx, y - 3, 2, fx, y - 3, waterRx);   // 水面
            wg.addColorStop(0, deep ? '#b8f4ea' : '#a8f0e4');
            wg.addColorStop(0.55, '#5ec8d8');
            wg.addColorStop(1, '#2a7a9a');
            ctx.fillStyle = wg;
            ctx.beginPath(); ctx.ellipse(fx, y - 3, waterRx, Math.max(4, ry - 6), 0, 0, Math.PI * 2); ctx.fill();
        };
        // 石阶（厚重台阶：前壁 + 石缝 + 顶面 + 外圈雕线）
        const step = (y, rx, ry, h) => {
            ctx.fillStyle = SD; ctx.beginPath(); ctx.ellipse(fx, y + h, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SM; ctx.fillRect(fx - rx * 0.99, y, rx * 1.98, h);
            ctx.strokeStyle = 'rgba(20,16,34,.22)'; ctx.lineWidth = 1.5;     // 壁面横缝
            ctx.beginPath(); ctx.moveTo(fx - rx * 0.92, y + h * 0.5); ctx.lineTo(fx + rx * 0.92, y + h * 0.5); ctx.stroke();
            ctx.fillStyle = SM; ctx.beginPath(); ctx.ellipse(fx, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = SL; ctx.beginPath(); ctx.ellipse(fx, y - 2, rx - 9, ry - 3, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(20,16,34,.28)';                          // 顶面外圈雕线
            ctx.beginPath(); ctx.ellipse(fx, y, rx - 5, ry - 1.5, 0, 0, Math.PI * 2); ctx.stroke();
        };
        // 涟漪
        const ripple = (y, rx, n) => {
            for (let i = 0; i < n; i++) {
                const ph = (t * 0.8 + i * 0.5) % 1;
                ctx.strokeStyle = `rgba(255,255,255,${(1 - ph) * 0.35})`;
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.ellipse(fx, y, 12 + ph * rx, (12 + ph * rx) * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
            }
        };
        // 水帘（盆沿溢流，微微摆动）
        const sheet = (x0, y0, y1, w, a) => {
            const sg = ctx.createLinearGradient(0, y0, 0, y1);
            sg.addColorStop(0, `rgba(205,246,253,${a})`);
            sg.addColorStop(1, `rgba(160,220,240,${a * 0.45})`);
            ctx.fillStyle = sg;
            const wob = Math.sin(t * 5 + x0 * 0.1) * 1.6;
            ctx.beginPath();
            ctx.moveTo(x0 - w / 2, y0);
            ctx.quadraticCurveTo(x0 - w / 2 + wob, (y0 + y1) / 2, x0 - w / 2, y1);
            ctx.lineTo(x0 + w / 2, y1);
            ctx.quadraticCurveTo(x0 + w / 2 + wob, (y0 + y1) / 2, x0 + w / 2, y0);
            ctx.closePath(); ctx.fill();
        };
        // 三层厚重石阶基座（下宽上窄逐层内收，最底层埋入草地）
        step(fy - 56, 117, 18, 22);
        step(fy - 34, 133, 21, 24);
        step(fy - 10, 152, 24, 28);
        // 下层大盆 + 涟漪（先画盆，下柱从盆中长出）
        basin(fy - 72, 105, 22, 88, true, 16);
        ripple(fy - 75, 60, 2);
        // 下柱 + 科林斯柱头（粗壮多立克柱身，径高比约 1:5）
        column(fy - 64, fy - 314, 68, 48);
        capital(fy - 314, 58);
        // 中层盆 + 涟漪（盆底压住柱头，只露出宽环与侧尖叶）
        basin(fy - 344, 66, 15, 54, false, 12);
        ripple(fy - 347, 36, 2);
        // 上柱 + 柱头
        column(fy - 340, fy - 484, 42, 30);
        capital(fy - 484, 42);
        // 顶盆 + 涟漪
        basin(fy - 506, 42, 11, 34, false, 10);
        ripple(fy - 509, 22, 1);
        // 尖顶（圆肚 + 宝珠）
        ctx.fillStyle = SM;
        ctx.beginPath(); ctx.ellipse(fx, fy - 516, 15, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = SL;
        ctx.beginPath(); ctx.ellipse(fx, fy - 518, 11, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = SH;
        ctx.beginPath(); ctx.arc(fx, fy - 530, 5.5, 0, Math.PI * 2); ctx.fill();
        // ---- 层层水帘（顶盆→中盆→大盆）----
        sheet(fx - 34, fy - 504, fy - 346, 8, 0.75);
        sheet(fx + 34, fy - 504, fy - 346, 8, 0.75);
        sheet(fx - 54, fy - 342, fy - 74, 10, 0.65);
        sheet(fx + 54, fy - 342, fy - 74, 10, 0.65);
        // ---- 顶层冲天水柱 ----
        const jet = 62 + Math.sin(t * 6) * 13;
        const jg = ctx.createLinearGradient(fx, fy - 509, fx, fy - 509 - jet);
        jg.addColorStop(0, 'rgba(210,252,255,.95)');
        jg.addColorStop(1, 'rgba(210,252,255,0)');
        ctx.fillStyle = jg;
        ctx.beginPath();
        ctx.moveTo(fx - 8, fy - 509);
        ctx.quadraticCurveTo(fx - 12, fy - 509 - jet * 0.6, fx, fy - 509 - jet);
        ctx.quadraticCurveTo(fx + 12, fy - 509 - jet * 0.6, fx + 8, fy - 509);
        ctx.closePath(); ctx.fill();
        // 顶层飞溅水珠
        for (let i = 0; i < 6; i++) {
          const dp = (t * 1.5 + i * 0.27) % 1;
          const dx2 = Math.sin(dp * 9 + i * 2.1) * 40;
          ctx.fillStyle = `rgba(220,250,255,${(1 - dp) * 0.8})`;
          ctx.beginPath(); ctx.arc(fx + dx2, fy - 524 - dp * 60, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        // 中层 / 下层接水水花
        for (let i = 0; i < 3; i++) {
          const dp = (t * 1.1 + i * 0.4) % 1;
          const dx2 = Math.sin(dp * 7 + i * 1.7) * 24;
          ctx.fillStyle = `rgba(200,244,250,${(1 - dp) * 0.6})`;
          ctx.beginPath(); ctx.arc(fx + dx2, fy - 349 - dp * 12, 2, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(fx + dx2 * 1.6, fy - 77 - dp * 12, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        // ---- 血量未满时喷泉上方浮一颗心（提示可回心）----
        if (PT.G.hp < PT.G.maxHp) {
          const hy = fy - 604 + Math.sin(t * 3) * 5;
          ctx.font = '600 26px serif'; ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(255,150,180,.9)';
          ctx.fillText('♥', fx, hy);
        }
      } else if (pr.type === 'chest') {
        const opened = PT.G.flags.chestTaken;
        ctx.fillStyle = opened ? '#3a3050' : '#7a5a30';
        ctx.strokeStyle = opened ? '#555' : '#e8c86a'; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(pr.x - 34, pr.y - 56, 68, 56, 6);
        ctx.fill(); ctx.stroke();
        if (!opened) {
          const bob = Math.sin(performance.now() / 400) * 5;
          PT.drawImg(ctx, 'item_sunbottle', pr.x, pr.y - 70 + bob, 56);
        }
      } else if (pr.type === 'stove') {
        const lit = PT.G.stove > 0;
        const sx = pr.x, sy = pr.y;
        const t = performance.now() / 1000;
        if (this.current === 'cabin') {
          // 木屋：背景图已有石砌壁炉，只画炉火/熄灭状态，避免双重炉体
          const fx0 = sx - 20, fy0 = sy - 86;               // 炉膛中心（对齐背景壁炉）
          if (lit) {
            const fl = 1 + Math.sin(t * 9) * 0.12;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const fg = ctx.createRadialGradient(fx0, fy0, 4, fx0, fy0, 110 * fl);
            fg.addColorStop(0, 'rgba(255,190,90,.5)');
            fg.addColorStop(1, 'rgba(255,140,40,0)');
            ctx.fillStyle = fg;
            ctx.fillRect(fx0 - 115, fy0 - 130, 230, 250);
            ctx.fillStyle = '#ff9a3c';                       // 外层火苗
            ctx.beginPath();
            ctx.moveTo(fx0 - 26 * fl, fy0 + 36);
            ctx.quadraticCurveTo(fx0 - 30 * fl, fy0 - 16 * fl, fx0, fy0 - 44 * fl);
            ctx.quadraticCurveTo(fx0 + 30 * fl, fy0 - 16 * fl, fx0 + 26 * fl, fy0 + 36);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#ffd76a';                       // 内层火苗
            ctx.beginPath();
            ctx.moveTo(fx0 - 12, fy0 + 32);
            ctx.quadraticCurveTo(fx0 - 14, fy0 - 2, fx0, fy0 - 22);
            ctx.quadraticCurveTo(fx0 + 14, fy0 - 2, fx0 + 12, fy0 + 32);
            ctx.closePath(); ctx.fill();
            ctx.restore();
          } else {
            // 熄灭：暗炉膛压住背景火焰 + 一缕余烟
            ctx.fillStyle = 'rgba(12,9,20,.92)';
            ctx.beginPath(); ctx.roundRect(fx0 - 56, fy0 - 52, 112, 104, 10); ctx.fill();
            ctx.strokeStyle = 'rgba(150,140,170,.35)';
            ctx.lineWidth = 2;
            const sw = Math.sin(t * 1.4) * 8;
            ctx.beginPath();
            ctx.moveTo(fx0, fy0 - 52);
            ctx.quadraticCurveTo(fx0 + sw, fy0 - 80, fx0 - sw * 0.5, fy0 - 110);
            ctx.stroke();
          }
          ctx.font = '500 15px "PingFang SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = lit ? '#f0c86a' : '#6f6685';
          ctx.fillText(lit ? `炉火 ${Math.floor(PT.G.stove)}/10 小时` : '炉火已熄灭', fx0, fy0 - 66);
        } else {
          // 石炉体
          ctx.fillStyle = '#3a3448';
          ctx.beginPath(); ctx.roundRect(sx - 48, sy - 92, 96, 92, 8); ctx.fill();
          ctx.fillStyle = '#4a4360';
          ctx.beginPath(); ctx.roundRect(sx - 40, sy - 100, 80, 22, 6); ctx.fill();
          // 炉膛
          ctx.fillStyle = '#14101f';
          ctx.beginPath(); ctx.roundRect(sx - 28, sy - 56, 56, 56, 6); ctx.fill();
          if (lit) {
            // 跳动的炉火（光晕 + 内外两层火苗）
            const fl = 1 + Math.sin(t * 9) * 0.12;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const fg = ctx.createRadialGradient(sx, sy - 30, 4, sx, sy - 30, 90 * fl);
            fg.addColorStop(0, 'rgba(255,190,90,.5)');
            fg.addColorStop(1, 'rgba(255,140,40,0)');
            ctx.fillStyle = fg;
            ctx.fillRect(sx - 90, sy - 124, 180, 190);
            ctx.fillStyle = '#ff9a3c';
            ctx.beginPath();
            ctx.moveTo(sx - 16 * fl, sy - 8);
            ctx.quadraticCurveTo(sx - 20 * fl, sy - 44 * fl, sx, sy - 58 * fl);
            ctx.quadraticCurveTo(sx + 20 * fl, sy - 44 * fl, sx + 16 * fl, sy - 8);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#ffd76a';
            ctx.beginPath();
            ctx.moveTo(sx - 8, sy - 10);
            ctx.quadraticCurveTo(sx - 10, sy - 32, sx, sy - 42);
            ctx.quadraticCurveTo(sx + 10, sy - 32, sx + 8, sy - 10);
            ctx.closePath(); ctx.fill();
            ctx.restore();
          } else {
            ctx.fillStyle = '#2a2438';
            ctx.beginPath(); ctx.ellipse(sx, sy - 30, 20, 8, 0, 0, Math.PI * 2); ctx.fill();
          }
          // 耐久标签
          ctx.font = '500 15px "PingFang SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = lit ? '#f0c86a' : '#6f6685';
          ctx.fillText(lit ? `炉火 ${Math.floor(PT.G.stove)}/10 小时` : '炉火已熄灭', sx, sy - 114);
        }
      }
    }

    // 交互提示（按靠近者显示对应按键：1P=E，2P=;）
    if (this.nearProp) {
      const pr = this.nearProp;
      let label = { bed: '休息', fountain: '炼金', chest: '开宝箱', sign: '查看', stove: '合成炉火', door: '进入木屋' }[pr.type] || '交互';
      if (pr.type === 'fountain' && PT.G.hp < PT.G.maxHp) label = '炼金 · 回心';   // 残血时提示喷泉可回心
      const keyHint = this.nearWho && this.nearWho.slot === 2 ? ';' : 'E';
      ctx.font = '500 20px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      const y = pr.y - 150 + Math.sin(performance.now() / 300) * 3;
      ctx.fillStyle = 'rgba(16,11,28,.85)';
      ctx.beginPath(); ctx.roundRect(pr.x - 110, y - 26, 220, 36, 8); ctx.fill();
      ctx.fillStyle = '#f0e6c8';
      ctx.fillText(`按 ${keyHint} ${label}`, pr.x, y);
    }

    // 影鼠驯化提示（附近有野生影鼠且未满 3 只时）
    if (PT.G.tamedRatCount < 3) {
      const p0 = PT.players[0];
      let wild = null, wd = 175;
      for (const e of PT.ents.list) {
        if (e.type !== 'enemy' || e.kind !== 'rat' || e.tamed || !e.alive) continue;
        const d = Math.hypot(e.x - p0.x, e.y - p0.feetY);
        if (d < wd) { wd = d; wild = e; }
      }
      if (wild) {
        const hasBait = PT.G.items.rat_bait > 0;
        ctx.font = '500 18px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        const wy = wild.y - 62 + Math.sin(performance.now() / 300) * 3;
        ctx.fillStyle = 'rgba(16,11,28,.85)';
        ctx.beginPath(); ctx.roundRect(wild.x - 116, wy - 24, 232, 32, 8); ctx.fill();
        ctx.fillStyle = hasBait ? '#9fd89f' : '#a99cc9';
        const n = PT.G.tamedRatCount;
        ctx.fillText(hasBait ? `按 R 驯化影鼠（${n}/3）` : '需要影鼠饵（炼金台合成）', wild.x, wy);
      }
    }

    // 出口边缘光
    for (const ex of this.exits) {
      ctx.save();
      ctx.globalAlpha = 0.35 + Math.sin(performance.now() / 500) * 0.15;
      const cx = ex.x + ex.w / 2;
      const g = ctx.createLinearGradient(cx - 40, 0, cx + 40, 0);
      g.addColorStop(0, 'rgba(160,130,255,0)');
      g.addColorStop(0.5, 'rgba(160,130,255,.5)');
      g.addColorStop(1, 'rgba(160,130,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 40, ex.y, 80, ex.h);
      ctx.restore();
    }

    // 传送黑场
    if (this.transition) {
      const k = this.transition.t / this.transition.dur;
      const a = k < 0.5 ? k / 0.5 : 1 - (k - 0.5) / 0.5;
      ctx.fillStyle = `rgba(5,3,10,${a})`;
      ctx.fillRect(0, 0, PT.W, PT.H);
    }
  },

  drawFog(ctx) {
    const f = this.fog;
    const cleared = PT.players.some(p => p.buffs.incense > 0) || PT.DayNight.darkness() < 0.15;
    if (cleared) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      this._fogBlobs(ctx, f, 0.5);
      ctx.restore();
      return;
    }
    ctx.save();
    this._fogBlobs(ctx, f, 0.55);
    ctx.restore();
  },

  _fogBlobs(ctx, f, alpha) {
    const t = performance.now() / 1000;
    for (let i = 0; i < 7; i++) {
      const bx = f.x + ((i * 173 + Math.sin(t * 0.3 + i) * 60) % f.w);
      const by = f.y + ((i * 97 + Math.cos(t * 0.24 + i * 2) * 50) % f.h);
      const r = 150 + Math.sin(t * 0.4 + i * 3) * 40;
      const g = ctx.createRadialGradient(bx, by, 10, bx, by, r);
      g.addColorStop(0, `rgba(190,200,225,${alpha})`);
      g.addColorStop(1, 'rgba(190,200,225,0)');
      ctx.fillStyle = g;
      ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    }
  },
};
//（注：内容由AI生成）
