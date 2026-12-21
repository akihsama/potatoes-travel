/* ============================================================
 * launcher.cjs — 《土豆旅行》局域网联机版 · Windows 启动器
 * ------------------------------------------------------------
 * 用法：
 *   runtime\node.exe launcher.cjs [--port 8899] [--no-open]
 * 或直接双击仓库根目录的 start-lan.cmd
 *
 * 做什么：
 *   1. 启动 server/relay.cjs（静态站点 + WebSocket 房间中继，零依赖）
 *   2. 等服务就绪后，用默认浏览器打开本机游戏地址
 *   3. 在窗口里打印本机地址与局域网地址，把局域网地址发给同一 Wi-Fi 的朋友即可
 *   4. 关闭窗口 / Ctrl+C 即停止服务
 *
 * 也可用系统自带的 node 直接运行：node launcher.cjs
 * ============================================================ */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = __dirname;
const RELAY = path.join(ROOT, 'server', 'relay.cjs');
const argv = process.argv.slice(2);
function hasFlag(name) { return argv.includes('--' + name); }

if (!fs.existsSync(RELAY)) {
  console.error('找不到 server/relay.cjs，请确认整个文件夹已完整解压。');
  process.exit(1);
}

const infoFile = path.join(os.tmpdir(), 'potato-travel-lan-' + process.pid + '.json');
try { fs.unlinkSync(infoFile); } catch (e) {}

const relayArgs = [RELAY, '--info', infoFile];
if (!hasFlag('no-open')) relayArgs.push('--open');
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--no-open') continue;
  relayArgs.push(argv[i]);
}

const child = spawn(process.execPath, relayArgs, { stdio: 'inherit', windowsHide: false });

let printed = false;
function printBanner(info) {
  if (printed) return;
  printed = true;
  const port = info.port;
  const ips = (info.ips || []).filter(ip => ip && !ip.startsWith('169.254.'));
  const line = '='.repeat(62);
  console.log('');
  console.log(line);
  console.log('  《土豆旅行》局域网联机版已启动');
  console.log(line);
  console.log('  本机游玩（房主） : http://127.0.0.1:' + port + '/');
  if (ips.length) {
    console.log('  同一 Wi-Fi 的朋友 : ' + ips.map(ip => 'http://' + ip + ':' + port + '/').join('   '));
  } else {
    console.log('  同一 Wi-Fi 的朋友 : 未检测到局域网 IPv4 地址（请先连接 Wi-Fi / 热点）');
  }
  console.log('');
  console.log('  怎么联机：');
  console.log('   1) 房主：用上面的「本机游玩」地址打开 → 点「局域网联机」→「创建房间」');
  console.log('   2) 把窗口里显示的 4 位房间码告诉朋友');
  console.log('   3) 朋友：在同一 Wi-Fi 下用浏览器打开「同一 Wi-Fi 的朋友」地址 →');
  console.log('      「局域网联机」→「加入房间」→ 输入房间码 → 等待房主点「开始冒险」');
  console.log('');
  console.log('  朋友打不开？Windows 防火墙首次弹窗请点「允许访问」（勾选专用网络）；');
  console.log('  手机热点 / 校园网 / 公司网可能开启了「AP 隔离」，此时设备之间互相不可见。');
  console.log('');
  console.log('  关闭服务器：在本窗口按 Ctrl+C，或直接关闭窗口。');
  console.log(line);
  console.log('');
}

const poll = setInterval(() => {
  try {
    if (fs.existsSync(infoFile)) {
      const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
      if (info && info.port) { printBanner(info); clearInterval(poll); }
    }
  } catch (e) { /* 文件可能正在写入，下一轮再读 */ }
}, 120);

child.on('exit', code => {
  clearInterval(poll);
  try { fs.unlinkSync(infoFile); } catch (e) {}
  if (!printed) console.error('联机服务未能启动（退出码 ' + code + '）。请把上面的报错信息发给开发者。');
  else console.log('联机服务已停止。');
  process.exit(code || 0);
});
child.on('error', err => {
  clearInterval(poll);
  console.error('无法启动联机服务：' + (err && err.message));
  process.exit(1);
});
process.on('SIGINT', () => { try { child.kill('SIGINT'); } catch (e) {} });
process.on('SIGTERM', () => { try { child.kill('SIGTERM'); } catch (e) {} });
