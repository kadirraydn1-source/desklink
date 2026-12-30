const { app, BrowserWindow, ipcMain, desktopCapturer, dialog, shell, screen, clipboard } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const InputController = require('./inputController');

// Maximum performance & zero-throttling Chromium flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let mainWindow = null;
const inputController = new InputController();
let remoteControlAllowed = false;
let prevCpuInfo = null;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'desklink-config.json');
}

function generateDeviceId() {
  let id = '';
  for (let i = 0; i < 9; i++) {
    const min = i === 0 ? 1 : 0;
    id += Math.floor(Math.random() * (10 - min) + min).toString();
  }
  return id;
}

function loadConfig() {
  const cfgPath = getConfigPath();
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed.deviceId) return parsed;
    }
  } catch (_) {}

  const cfg = {
    deviceId: generateDeviceId(),
    deviceName: os.hostname(),
    unattendedPassword: '',
    autoAcceptWithPassword: false,
    qualityProfile: 'balanced',
    recentPeers: [],
    auditLog: []
  };
  saveConfig(cfg);
  return cfg;
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
  } catch (_) {}
}

function getCpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type in cpu.times) total += cpu.times[type];
    idle += cpu.times.idle;
  }
  if (!prevCpuInfo) {
    prevCpuInfo = { idle, total };
    return 0;
  }
  const idleDiff = idle - prevCpuInfo.idle;
  const totalDiff = total - prevCpuInfo.total;
  prevCpuInfo = { idle, total };
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0d1117',
    title: 'DeskLink',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  inputController.start();
  createWindow();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:status', payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking', message: 'Güncellemeler denetleniyor...' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      state: 'available',
      version: info.version,
      message: `Yeni sürüm mevcut: v${info.version}`
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({
      state: 'latest',
      version: app.getVersion(),
      message: `Uygulama güncel (v${app.getVersion()})`
    });
  });

  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round(p.percent || 0);
    sendUpdateStatus({
      state: 'downloading',
      percent: pct,
      message: `Güncelleme indiriliyor... %${pct}`
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({
      state: 'downloaded',
      version: info.version,
      message: `v${info.version} indirildi. Kurmak için yeniden başlatın.`
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdateStatus({
      state: 'error',
      message: 'Güncelleme kontrolü başarısız: ' + (err && err.message ? err.message : 'Ağ hatası')
    });
  });
}

app.on('window-all-closed', () => {
  inputController.stop();
  if (process.platform !== 'darwin') app.quit();
});

// Config & App Info
ipcMain.handle('config:get', () => loadConfig());
ipcMain.handle('config:save', (_e, partial) => {
  const updated = { ...loadConfig(), ...partial };
  saveConfig(updated);
  return updated;
});
ipcMain.handle('app:version', () => app.getVersion());

// System Telemetry
ipcMain.handle('system:stats', () => {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    cpu: getCpuPercent(),
    ramUsedGB: (usedMem / 1073741824).toFixed(1),
    ramTotalGB: (totalMem / 1073741824).toFixed(1),
    ramPercent: Math.round((usedMem / totalMem) * 100),
    uptimeMin: Math.floor(os.uptime() / 60)
  };
});

// Screen Capture
ipcMain.handle('screen:sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 320, height: 180 }
  });
  return sources.map((s) => ({
    id: s.id,
    name: s.name,
    thumbnail: s.thumbnail.toDataURL()
  }));
});

ipcMain.handle('screen:size', () => screen.getPrimaryDisplay().size);

// Input Control
ipcMain.on('input:allow', (_e, allow) => {
  remoteControlAllowed = Boolean(allow);
});

ipcMain.on('input:event', (_e, evt) => {
  if (!remoteControlAllowed) return;
  inputController.send(evt);
});

// Remote Shell Execution (gated by remoteControlAllowed)
ipcMain.handle('shell:exec', async (_e, command) => {
  if (!remoteControlAllowed) {
    return { ok: false, output: 'Uzak kontrol izni kapalı.' };
  }
  const cmd = String(command || '').trim();
  if (!cmd) return { ok: false, output: '' };

  return new Promise((resolve) => {
    exec(
      cmd,
      { shell: 'powershell.exe', timeout: 15000, maxBuffer: 512 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        const out = [stdout, stderr].filter(Boolean).join('\n').trim();
        resolve({
          ok: !err,
          output: out || (err ? err.message : '(Çıktı yok)')
        });
      }
    );
  });
});

// Clipboard Sync
ipcMain.handle('clipboard:read', () => clipboard.readText() || '');
ipcMain.handle('clipboard:write', (_e, text) => {
  clipboard.writeText(String(text || ''));
  return true;
});

// Remote Process Manager (top 25 processes by RAM)
ipcMain.handle('process:list', async () => {
  if (!remoteControlAllowed) return [];
  return new Promise((resolve) => {
    const ps = 'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 25 Id,ProcessName,@{N="MemMB";E={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json -Compress';
    exec(ps, { shell: 'powershell.exe', timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      try {
        const parsed = JSON.parse(stdout.trim());
        resolve(Array.isArray(parsed) ? parsed : [parsed]);
      } catch (_) {
        resolve([]);
      }
    });
  });
});

ipcMain.handle('process:kill', async (_e, pid) => {
  if (!remoteControlAllowed) return { ok: false };
  const num = parseInt(pid, 10);
  if (!num || num <= 4) return { ok: false };
  return new Promise((resolve) => {
    exec(`Stop-Process -Id ${num} -Force`, { shell: 'powershell.exe', timeout: 5000, windowsHide: true }, (err) => {
      resolve({ ok: !err });
    });
  });
});

// Remote Power Actions
ipcMain.handle('system:power', async (_e, action) => {
  if (!remoteControlAllowed) return { ok: false };
  const map = {
    restart: 'shutdown /r /t 3',
    shutdown: 'shutdown /s /t 3',
    logoff: 'shutdown /l'
  };
  const cmd = map[action];
  if (!cmd) return { ok: false };
  exec(cmd, { windowsHide: true });
  return { ok: true };
});

// File Save & Screenshot Save
ipcMain.handle('file:save', async (_e, { fileName, base64Data }) => {
  const downloadsDir = app.getPath('downloads');
  const safeName = path.basename(fileName || 'dosya');
  const defaultPath = path.join(downloadsDir, safeName);

  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Dosyayı Kaydet',
    defaultPath
  });

  if (canceled || !filePath) return { saved: false };
  fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
  return { saved: true, filePath };
});

ipcMain.on('file:reveal', (_e, filePath) => {
  if (filePath && fs.existsSync(filePath)) shell.showItemInFolder(filePath);
});

// GitHub Releases Auto-Updater (Zero URL input needed)
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) {
    sendUpdateStatus({ state: 'error', message: 'Güncelleme sadece kurulu (.exe) sürümde çalışır.' });
    return;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    sendUpdateStatus({ state: 'error', message: 'Denetim başarısız: ' + err.message });
  }
});

ipcMain.handle('update:download', async () => {
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    sendUpdateStatus({ state: 'error', message: 'İndirme başarısız: ' + err.message });
  }
});

ipcMain.on('update:install', () => {
  inputController.stop();
  autoUpdater.quitAndInstall(false, true);
});
