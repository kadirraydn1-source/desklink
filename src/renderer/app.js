/* global Peer, mapKeyToWinVK */
(() => {
  const PEER_PREFIX = 'desklink-v1-';
  const CHUNK_SIZE = 128 * 1024;

  let config = null;
  let peer = null;
  let activeDataConn = null;
  let activeInputConn = null;
  let activeMediaCall = null;
  let localStream = null;
  let role = null; // 'viewer' | 'host' | null
  let controlEnabled = true;
  let actualScale = false;
  let annotateMode = false;
  let isDrawing = false;
  let unreadChat = 0;
  let pendingIncoming = null;
  let telemetryTimer = null;
  let statsTimer = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordTimer = null;
  let recordSec = 0;
  let lastMouseX = -1;
  let lastMouseY = -1;
  let prevBytesRecv = 0;
  let prevStatsTs = 0;
  const incomingFiles = new Map();

  const el = {
    sidebar: document.getElementById('sidebar'),
    localStatsMini: document.getElementById('localStatsMini'),
    sidebarVersion: document.getElementById('sidebarVersion'),
    updateNavBadge: document.getElementById('updateNavBadge'),
    devNameInput: document.getElementById('devNameInput'),
    devIdInput: document.getElementById('devIdInput'),
    devPassInput: document.getElementById('devPassInput'),
    addDeviceBtn: document.getElementById('addDeviceBtn'),
    savedDevicesList: document.getElementById('savedDevicesList'),
    recordBtn: document.getElementById('recordBtn'),
    myDeskId: document.getElementById('myDeskId'),
    copyIdBtn: document.getElementById('copyIdBtn'),
    remoteIdInput: document.getElementById('remoteIdInput'),
    remotePassInput: document.getElementById('remotePassInput'),
    connectBtn: document.getElementById('connectBtn'),
    networkStatus: document.getElementById('networkStatus'),
    autoAcceptToggle: document.getElementById('autoAcceptToggle'),
    unattendedPassInput: document.getElementById('unattendedPassInput'),
    saveSecurityBtn: document.getElementById('saveSecurityBtn'),
    screenSelect: document.getElementById('screenSelect'),
    qualitySelect: document.getElementById('qualitySelect'),
    refreshScreensBtn: document.getElementById('refreshScreensBtn'),
    hostBanner: document.getElementById('hostBanner'),
    hostBannerText: document.getElementById('hostBannerText'),
    hostAllowControl: document.getElementById('hostAllowControl'),
    hostDisconnectBtn: document.getElementById('hostDisconnectBtn'),
    recentList: document.getElementById('recentList'),
    auditTableBody: document.getElementById('auditTableBody'),
    clearAuditBtn: document.getElementById('clearAuditBtn'),
    sysHost: document.getElementById('sysHost'),
    sysOs: document.getElementById('sysOs'),
    sysCpu: document.getElementById('sysCpu'),
    sysRam: document.getElementById('sysRam'),
    appVersionText: document.getElementById('appVersionText'),
    updateStatusText: document.getElementById('updateStatusText'),
    updateProgressWrap: document.getElementById('updateProgressWrap'),
    updateProgressFill: document.getElementById('updateProgressFill'),
    checkUpdateBtn: document.getElementById('checkUpdateBtn'),
    downloadUpdateBtn: document.getElementById('downloadUpdateBtn'),
    installUpdateBtn: document.getElementById('installUpdateBtn'),
    dashboardView: document.getElementById('dashboardView'),
    sessionView: document.getElementById('sessionView'),
    sessionPeerLabel: document.getElementById('sessionPeerLabel'),
    speedHudPill: document.getElementById('speedHudPill'),
    remoteTelemetryPill: document.getElementById('remoteTelemetryPill'),
    remoteMonitorSelect: document.getElementById('remoteMonitorSelect'),
    toggleControlBtn: document.getElementById('toggleControlBtn'),
    scaleModeBtn: document.getElementById('scaleModeBtn'),
    annotateBtn: document.getElementById('annotateBtn'),
    clearAnnotateBtn: document.getElementById('clearAnnotateBtn'),
    syncClipBtn: document.getElementById('syncClipBtn'),
    screenshotBtn: document.getElementById('screenshotBtn'),
    shortcutsBtn: document.getElementById('shortcutsBtn'),
    shortcutsMenu: document.getElementById('shortcutsMenu'),
    toggleProcessesBtn: document.getElementById('toggleProcessesBtn'),
    toggleTerminalBtn: document.getElementById('toggleTerminalBtn'),
    toggleFilesBtn: document.getElementById('toggleFilesBtn'),
    toggleChatBtn: document.getElementById('toggleChatBtn'),
    chatBadge: document.getElementById('chatBadge'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    disconnectBtn: document.getElementById('disconnectBtn'),
    videoStage: document.getElementById('videoStage'),
    remoteVideo: document.getElementById('remoteVideo'),
    annotateCanvas: document.getElementById('annotateCanvas'),
    videoOverlay: document.getElementById('videoOverlay'),
    videoOverlayText: document.getElementById('videoOverlayText'),
    sideDrawer: document.getElementById('sideDrawer'),
    closeDrawerBtn: document.getElementById('closeDrawerBtn'),
    processesPanel: document.getElementById('processesPanel'),
    refreshProcessesBtn: document.getElementById('refreshProcessesBtn'),
    processList: document.getElementById('processList'),
    terminalPanel: document.getElementById('terminalPanel'),
    terminalOutput: document.getElementById('terminalOutput'),
    terminalForm: document.getElementById('terminalForm'),
    terminalInput: document.getElementById('terminalInput'),
    filesPanel: document.getElementById('filesPanel'),
    chatPanel: document.getElementById('chatPanel'),
    chatMessages: document.getElementById('chatMessages'),
    chatForm: document.getElementById('chatForm'),
    chatInput: document.getElementById('chatInput'),
    fileDropzone: document.getElementById('fileDropzone'),
    fileInput: document.getElementById('fileInput'),
    pickFileBtn: document.getElementById('pickFileBtn'),
    fileTransferList: document.getElementById('fileTransferList'),
    incomingModal: document.getElementById('incomingModal'),
    incomingText: document.getElementById('incomingText'),
    incomingAllowControl: document.getElementById('incomingAllowControl'),
    acceptIncomingBtn: document.getElementById('acceptIncomingBtn'),
    rejectIncomingBtn: document.getElementById('rejectIncomingBtn'),
    toastContainer: document.getElementById('toastContainer')
  };

  const ctx = el.annotateCanvas.getContext('2d');

  function formatId(raw) {
    const clean = String(raw || '').replace(/\D/g, '').slice(0, 9);
    return clean.replace(/(\d{3})(?=\d)/g, '$1 ');
  }

  function cleanId(raw) {
    return String(raw || '').replace(/\D/g, '');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    el.toastContainer.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function setStatus(state, text) {
    const dot = el.networkStatus.querySelector('.dot');
    const txt = el.networkStatus.querySelector('.status-text');
    dot.className = 'dot ' + (state === 'ok' ? 'dot-live' : state === 'err' ? 'dot-err' : 'dot-warn');
    txt.textContent = text;
  }

  async function logAudit(event, detail) {
    const entry = {
      time: new Date().toLocaleString('tr-TR'),
      event,
      detail
    };
    const list = [entry, ...(config.auditLog || [])].slice(0, 60);
    config = await window.desklink.saveConfig({ auditLog: list });
    renderAudit();
  }

  function renderAudit() {
    const list = config.auditLog || [];
    if (!list.length) {
      el.auditTableBody.innerHTML = '<tr><td colspan="3" class="empty-cell">Henüz kayıt yok.</td></tr>';
      return;
    }
    el.auditTableBody.innerHTML = list
      .map((r) => `<tr><td>${escapeHtml(r.time)}</td><td><strong>${escapeHtml(r.event)}</strong></td><td>${escapeHtml(r.detail)}</td></tr>`)
      .join('');
  }

  async function refreshLocalStats() {
    const s = await window.desklink.getSystemStats();
    el.localStatsMini.textContent = `CPU: ${s.cpu}% · RAM: ${s.ramPercent}%`;
    el.sysHost.textContent = s.hostname;
    el.sysOs.textContent = s.platform;
    el.sysCpu.textContent = `${s.cpu}%`;
    el.sysRam.textContent = `${s.ramUsedGB} / ${s.ramTotalGB} GB (${s.ramPercent}%)`;
    return s;
  }

  async function init() {
    config = await window.desklink.getConfig();
    el.myDeskId.textContent = formatId(config.deviceId);
    el.autoAcceptToggle.checked = Boolean(config.autoAcceptWithPassword);
    el.unattendedPassInput.value = config.unattendedPassword || '';
    el.qualitySelect.value = config.qualityProfile || 'balanced';

    const ver = await window.desklink.getAppVersion();
    el.appVersionText.textContent = 'v' + ver;
    el.sidebarVersion.textContent = 'Sürüm ' + ver;

    window.desklink.onUpdateStatus((data) => {
      el.updateStatusText.textContent = data.message || '';
      if (data.state === 'available') {
        el.downloadUpdateBtn.classList.remove('hidden');
        el.installUpdateBtn.classList.add('hidden');
        el.updateProgressWrap.classList.add('hidden');
        el.updateNavBadge.classList.remove('hidden');
        toast(data.message);
      } else if (data.state === 'downloading') {
        el.downloadUpdateBtn.classList.add('hidden');
        el.updateProgressWrap.classList.remove('hidden');
        el.updateProgressFill.style.width = (data.percent || 0) + '%';
      } else if (data.state === 'downloaded') {
        el.updateProgressWrap.classList.add('hidden');
        el.downloadUpdateBtn.classList.add('hidden');
        el.installUpdateBtn.classList.remove('hidden');
        toast(data.message);
      } else if (data.state === 'latest' || data.state === 'error') {
        el.updateProgressWrap.classList.add('hidden');
        el.downloadUpdateBtn.classList.add('hidden');
        el.installUpdateBtn.classList.add('hidden');
      }
    });

    renderRecent();
    renderSavedDevices();
    renderAudit();
    await loadScreens();
    await refreshLocalStats();
    setInterval(refreshLocalStats, 2500);

    // Silent background update check 3 seconds after launch
    setTimeout(() => { window.desklink.checkForUpdates().catch(() => {}); }, 3000);

    initPeer();
    bindUI();
  }

  async function loadScreens() {
    const sources = await window.desklink.getScreenSources();
    el.screenSelect.innerHTML = '';
    sources.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name;
      el.screenSelect.appendChild(opt);
    });
  }

  function renderRecent() {
    const list = config.recentPeers || [];
    if (!list.length) {
      el.recentList.innerHTML = '<div class="empty-state">Kayıtlı bağlantı geçmişi bulunmuyor.</div>';
      return;
    }
    el.recentList.innerHTML = '';
    list.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'recent-item';
      div.innerHTML = `
        <div>
          <div class="recent-id">${formatId(item.id)}</div>
          <div class="help-text">${escapeHtml(item.name || 'Uzak Bilgisayar')}</div>
        </div>
        <button class="btn btn-secondary btn-sm">Bağlan</button>
      `;
      div.addEventListener('click', () => {
        el.remoteIdInput.value = formatId(item.id);
        connectToRemote();
      });
      el.recentList.appendChild(div);
    });
  }

  async function addRecent(id, name) {
    const c = cleanId(id);
    if (!c) return;
    const filtered = (config.recentPeers || []).filter((r) => r.id !== c);
    filtered.unshift({ id: c, name: name || 'Uzak Bilgisayar' });
    config = await window.desklink.saveConfig({ recentPeers: filtered.slice(0, 10) });
    renderRecent();
  }

  function initPeer() {
    setStatus('warn', 'Ağa bağlanıyor');
    peer = new Peer(PEER_PREFIX + config.deviceId, {
      debug: 1,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' }
        ]
      }
    });

    peer.on('open', () => setStatus('ok', 'Çevrimiçi'));
    peer.on('disconnected', () => {
      setStatus('warn', 'Yeniden bağlanıyor');
      setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2500);
    });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        toast('Hedef ID çevrimdışı veya bulunamadı.');
        endSession();
      } else {
        setStatus('err', 'Bağlantı hatası');
      }
    });

    peer.on('connection', (conn) => {
      if (conn.label === 'input-fast') {
        activeInputConn = conn;
        conn.on('data', (evt) => {
          if (role === 'host' && el.hostAllowControl.checked) {
            window.desklink.sendInputEvent(evt);
          }
        });
        conn.on('close', () => { if (activeInputConn === conn) activeInputConn = null; });
        return;
      }
      conn.on('data', (msg) => handleIncomingData(conn, msg));
      conn.on('close', () => {
        if (activeDataConn === conn) {
          toast('Oturum karşı tarafça sonlandırıldı.');
          endSession();
        }
      });
    });

    peer.on('call', (call) => {
      if (role !== 'viewer') { call.close(); return; }
      activeMediaCall = call;
      call.answer();
      call.on('stream', (remoteStream) => {
        el.remoteVideo.srcObject = remoteStream;
        el.videoOverlay.classList.add('hidden');
        resizeCanvas();
        el.videoStage.focus();

        // Zero-latency playoutDelayHint on WebRTC receiver
        const pc = call.peerConnection;
        if (pc) {
          pc.getReceivers().forEach((r) => {
            if ('playoutDelayHint' in r) r.playoutDelayHint = 0;
          });
          startSpeedHud(pc);
        }
      });
      call.on('close', () => { if (role === 'viewer') endSession(); });
    });
  }

  function connectToRemote() {
    const targetId = cleanId(el.remoteIdInput.value);
    if (targetId.length !== 9) { toast('Geçerli 9 haneli ID girin.'); return; }
    if (targetId === config.deviceId) { toast('Kendi cihazınıza bağlanamazsınız.'); return; }
    if (activeDataConn) { toast('Zaten aktif bir oturum mevcut.'); return; }

    role = 'viewer';
    el.sidebar.classList.add('hidden');
    el.dashboardView.classList.add('hidden');
    el.sessionView.classList.remove('hidden');
    el.videoOverlay.classList.remove('hidden');
    el.videoOverlayText.textContent = `${formatId(targetId)} onay bekleniyor...`;
    el.sessionPeerLabel.textContent = formatId(targetId);

    const conn = peer.connect(PEER_PREFIX + targetId, { reliable: true, label: 'control-main' });
    activeDataConn = conn;
    activeInputConn = peer.connect(PEER_PREFIX + targetId, { reliable: false, label: 'input-fast' });

    conn.on('open', () => {
      conn.send({
        type: 'hello',
        peerId: config.deviceId,
        deviceName: config.deviceName,
        password: el.remotePassInput.value || ''
      });
    });
    conn.on('data', (msg) => handleIncomingData(conn, msg));
    conn.on('close', () => { if (activeDataConn === conn) endSession(); });
    conn.on('error', () => { toast('Bağlantı kurulamadı.'); endSession(); });
  }

  async function startHostScreenStream(targetPeerFullId) {
    const sourceId = el.screenSelect.value;
    if (!sourceId) { toast('Paylaşılacak ekran bulunamadı.'); return; }

    const profile = el.qualitySelect.value || 'balanced';
    const constraints = profile === 'fast'
      ? { maxWidth: 1280, maxHeight: 720, minFrameRate: 30, maxFrameRate: 60 }
      : profile === 'sharp'
        ? { maxWidth: 1920, maxHeight: 1080, minFrameRate: 24, maxFrameRate: 30 }
        : { maxWidth: 1920, maxHeight: 1080, minFrameRate: 30, maxFrameRate: 60 };

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: sourceId,
            ...constraints
          }
        }
      });
      const vTrack = localStream.getVideoTracks()[0];
      if (vTrack && 'contentHint' in vTrack) vTrack.contentHint = 'motion';

      activeMediaCall = peer.call(targetPeerFullId, localStream);
      tuneSenderBitrate(activeMediaCall, profile);
      activeMediaCall.on('close', () => { if (role === 'host') endSession(); });
    } catch (err) {
      toast('Ekran yakalama başlatılamadı.');
      endSession();
    }
  }

  async function handleIncomingData(conn, msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'hello': {
        if (activeDataConn && activeDataConn !== conn) {
          conn.send({ type: 'rejected', reason: 'Cihaz şu an başka bir oturumda.' });
          setTimeout(() => conn.close(), 200);
          return;
        }
        if (config.autoAcceptWithPassword && config.unattendedPassword && msg.password === config.unattendedPassword) {
          acceptHostSession(conn, msg.peerId, msg.deviceName, true);
          return;
        }
        pendingIncoming = { conn, peerId: msg.peerId, deviceName: msg.deviceName };
        el.incomingText.textContent = `${msg.deviceName || 'Bilinmeyen Cihaz'} (${formatId(msg.peerId)}) masaüstünüze bağlanmak istiyor.`;
        el.incomingAllowControl.checked = true;
        el.incomingModal.classList.remove('hidden');
        break;
      }

      case 'accepted':
        el.videoOverlayText.textContent = 'Ekran akışı başlatılıyor...';
        addRecent(cleanId(el.remoteIdInput.value), msg.deviceName);
        logAudit('Giden Bağlantı', `${formatId(el.remoteIdInput.value)} (${msg.deviceName || 'Uzak Cihaz'})`);
        break;

      case 'rejected':
        toast(msg.reason || 'Bağlantı reddedildi.');
        endSession();
        break;

      case 'telemetry':
        el.remoteTelemetryPill.textContent = `CPU ${msg.cpu}% · RAM ${msg.ramUsedGB}/${msg.ramTotalGB}GB (${msg.ramPercent}%)`;
        break;

      case 'monitors': {
        const list = msg.sources || [];
        if (list.length > 1) {
          el.remoteMonitorSelect.innerHTML = '';
          list.forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = s.name;
            if (s.id === msg.activeId) opt.selected = true;
            el.remoteMonitorSelect.appendChild(opt);
          });
          el.remoteMonitorSelect.classList.remove('hidden');
        }
        break;
      }

      case 'switch-monitor': {
        if (role !== 'host' || !activeMediaCall || !activeMediaCall.peerConnection) return;
        switchHostMonitor(msg.sourceId);
        break;
      }

      case 'proc-list-req': {
        if (role !== 'host') return;
        const procs = await window.desklink.listProcesses();
        conn.send({ type: 'proc-list-res', procs });
        break;
      }

      case 'proc-list-res': {
        renderRemoteProcesses(msg.procs || []);
        break;
      }

      case 'proc-kill': {
        if (role !== 'host') return;
        logAudit('Süreç Sonlandırıldı', `PID ${msg.pid}`);
        const res = await window.desklink.killProcess(msg.pid);
        const procs = await window.desklink.listProcesses();
        conn.send({ type: 'proc-list-res', procs, killed: res.ok });
        break;
      }

      case 'power-action': {
        if (role !== 'host') return;
        logAudit('Güç İşlemi', msg.action);
        await window.desklink.systemPower(msg.action);
        break;
      }

      case 'input':
        if (role === 'host' && el.hostAllowControl.checked) {
          window.desklink.sendInputEvent(msg.event);
        }
        break;

      case 'shell-cmd': {
        if (role !== 'host') return;
        logAudit('Uzak Komut', msg.cmd);
        const res = await window.desklink.execShell(msg.cmd);
        conn.send({ type: 'shell-out', cmd: msg.cmd, ok: res.ok, output: res.output });
        break;
      }

      case 'shell-out': {
        el.terminalOutput.textContent += `\nPS> ${msg.cmd}\n${msg.output}\n`;
        el.terminalOutput.scrollTop = el.terminalOutput.scrollHeight;
        break;
      }

      case 'clipboard-set':
        await window.desklink.writeClipboard(msg.text);
        toast('Karşı taraftan pano metni alındı.');
        break;

      case 'chat':
        appendChatMessage(msg.text, 'them');
        if (el.sideDrawer.classList.contains('hidden') || el.chatPanel.classList.contains('hidden')) {
          unreadChat++;
          el.chatBadge.textContent = String(unreadChat);
          el.chatBadge.classList.remove('hidden');
        }
        break;

      case 'file-start': {
        const uiEl = createFileTransferItem(msg.name, msg.size, 'Gelen');
        incomingFiles.set(msg.id, {
          name: msg.name, size: msg.size, totalChunks: msg.totalChunks,
          chunks: new Array(msg.totalChunks), received: 0, uiEl
        });
        logAudit('Dosya Alındı', msg.name);
        toast(`Dosya alınıyor: ${msg.name}`);
        break;
      }

      case 'file-chunk': {
        const f = incomingFiles.get(msg.id);
        if (!f) return;
        f.chunks[msg.index] = msg.data;
        f.received++;
        f.uiEl.setProgress(Math.round((f.received / f.totalChunks) * 100));
        if (f.received === f.totalChunks) {
          const fullBase64 = f.chunks.join('');
          incomingFiles.delete(msg.id);
          f.uiEl.setDone(async () => {
            const res = await window.desklink.saveReceivedFile({ fileName: f.name, base64Data: fullBase64 });
            if (res.saved) {
              toast(`Kaydedildi: ${f.name}`);
              window.desklink.revealFile(res.filePath);
            }
          });
        }
        break;
      }
    }
  }

  function acceptHostSession(conn, remotePeerId, remoteName, allowControl) {
    role = 'host';
    activeDataConn = conn;
    el.hostAllowControl.checked = allowControl;
    window.desklink.setInputAllowed(allowControl);

    el.hostBannerText.textContent = `${remoteName || 'Uzak Cihaz'} (${formatId(remotePeerId)}) bağlı`;
    el.hostBanner.classList.remove('hidden');
    logAudit('Gelen Bağlantı', `${formatId(remotePeerId)} (${remoteName || 'Uzak Cihaz'})`);

    conn.send({ type: 'accepted', deviceName: config.deviceName });
    startHostScreenStream(conn.peer);

    // Send available monitors to Viewer for live multi-monitor switching
    window.desklink.getScreenSources().then((sources) => {
      if (activeDataConn && activeDataConn.open) {
        activeDataConn.send({
          type: 'monitors',
          activeId: el.screenSelect.value,
          sources: sources.map((s) => ({ id: s.id, name: s.name }))
        });
      }
    });

    // Start streaming live telemetry every 2s to Viewer
    if (telemetryTimer) clearInterval(telemetryTimer);
    telemetryTimer = setInterval(async () => {
      if (activeDataConn && activeDataConn.open) {
        const stats = await window.desklink.getSystemStats();
        activeDataConn.send({ type: 'telemetry', ...stats });
      }
    }, 2000);
  }

  function tuneSenderBitrate(call, profile) {
    const pc = call && call.peerConnection;
    if (!pc) return;
    const maxBitrate = profile === 'fast' ? 3500000 : profile === 'sharp' ? 10000000 : 6000000;
    const apply = () => {
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (!sender) return;
      const params = sender.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = maxBitrate;
      params.degradationPreference = 'maintain-framerate';
      sender.setParameters(params).catch(() => {});
    };
    setTimeout(apply, 600);
  }

  async function switchHostMonitor(sourceId) {
    if (!sourceId || !activeMediaCall || !activeMediaCall.peerConnection) return;
    const profile = el.qualitySelect.value || 'balanced';
    const constraints = profile === 'fast'
      ? { maxWidth: 1280, maxHeight: 720, minFrameRate: 30, maxFrameRate: 60 }
      : { maxWidth: 1920, maxHeight: 1080, minFrameRate: 30, maxFrameRate: 60 };
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, ...constraints } }
      });
      const newTrack = newStream.getVideoTracks()[0];
      if (newTrack && 'contentHint' in newTrack) newTrack.contentHint = 'motion';
      const sender = activeMediaCall.peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
        if (localStream) localStream.getTracks().forEach((t) => t.stop());
        localStream = newStream;
        el.screenSelect.value = sourceId;
      }
    } catch (_) {}
  }

  function startSpeedHud(pc) {
    if (statsTimer) clearInterval(statsTimer);
    prevBytesRecv = 0;
    prevStatsTs = performance.now();
    statsTimer = setInterval(async () => {
      if (!pc || pc.connectionState === 'closed') return;
      try {
        const stats = await pc.getStats();
        let rttMs = '--';
        let fps = '--';
        let mbps = '';
        stats.forEach((r) => {
          if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.currentRoundTripTime != null) {
            rttMs = Math.round(r.currentRoundTripTime * 1000);
          }
          if (r.type === 'inbound-rtp' && r.kind === 'video') {
            if (r.framesPerSecond != null) fps = Math.round(r.framesPerSecond);
            const now = performance.now();
            if (prevBytesRecv > 0 && now > prevStatsTs) {
              const bps = ((r.bytesReceived - prevBytesRecv) * 8) / ((now - prevStatsTs) / 1000);
              mbps = ` · ${(bps / 1e6).toFixed(1)} Mbps`;
            }
            prevBytesRecv = r.bytesReceived;
            prevStatsTs = now;
          }
        });
        el.speedHudPill.textContent = `${rttMs} ms · ${fps} FPS${mbps}`;
      } catch (_) {}
    }, 1000);
  }

  function renderRemoteProcesses(procs) {
    if (!procs.length) {
      el.processList.innerHTML = '<div class="empty-state">Süreç bulunamadı veya izin kapalı.</div>';
      return;
    }
    el.processList.innerHTML = '';
    procs.forEach((p) => {
      const div = document.createElement('div');
      div.className = 'proc-item';
      div.innerHTML = `
        <div>
          <div class="proc-name" title="${escapeHtml(p.ProcessName)}">${escapeHtml(p.ProcessName)}</div>
          <div class="proc-mem">PID ${p.Id} · ${p.MemMB} MB</div>
        </div>
        <button class="btn btn-danger btn-sm">Sonlandır</button>
      `;
      div.querySelector('button').addEventListener('click', () => {
        if (activeDataConn && activeDataConn.open) {
          activeDataConn.send({ type: 'proc-kill', pid: p.Id });
          toast(`${p.ProcessName} sonlandırılıyor...`);
        }
      });
      el.processList.appendChild(div);
    });
  }

  function renderSavedDevices() {
    const list = config.savedDevices || [];
    if (!list.length) {
      el.savedDevicesList.innerHTML = '<div class="empty-state">Henüz kayıtlı cihaz yok.</div>';
      return;
    }
    el.savedDevicesList.innerHTML = '';
    list.forEach((dev, idx) => {
      const div = document.createElement('div');
      div.className = 'recent-item';
      div.innerHTML = `
        <div>
          <div class="recent-id">${escapeHtml(dev.name)} &middot; ${formatId(dev.id)}</div>
          <div class="help-text">${dev.pass ? 'Kayıtlı şifre mevcut' : 'Onaylı bağlantı'}</div>
        </div>
        <div class="inline-row">
          <button class="btn btn-primary btn-sm conn-dev">Bağlan</button>
          <button class="btn btn-secondary btn-sm del-dev">Sil</button>
        </div>
      `;
      div.querySelector('.conn-dev').addEventListener('click', (e) => {
        e.stopPropagation();
        el.remoteIdInput.value = formatId(dev.id);
        el.remotePassInput.value = dev.pass || '';
        connectToRemote();
      });
      div.querySelector('.del-dev').addEventListener('click', async (e) => {
        e.stopPropagation();
        const next = (config.savedDevices || []).filter((_, i) => i !== idx);
        config = await window.desklink.saveConfig({ savedDevices: next });
        renderSavedDevices();
        toast('Cihaz silindi.');
      });
      el.savedDevicesList.appendChild(div);
    });
  }

  function stopRecording(save = true) {
    if (recordTimer) { clearInterval(recordTimer); recordTimer = null; }
    el.recordBtn.classList.remove('btn-recording');
    el.recordBtn.textContent = 'Kaydet';
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.onstop = async () => {
        if (!save || !recordedChunks.length) return;
        const blob = new Blob(recordedChunks, { type: 'video/webm' });
        recordedChunks = [];
        const reader = new FileReader();
        reader.onload = async () => {
          const base64Data = reader.result.split(',')[1];
          const fileName = `DeskLink_Kayit_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
          const res = await window.desklink.saveReceivedFile({ fileName, base64Data });
          if (res.saved) {
            toast('Oturum videosu kaydedildi.');
            window.desklink.revealFile(res.filePath);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorder.stop();
    }
    mediaRecorder = null;
  }

  function endSession() {
    stopRecording(false);
    window.desklink.setInputAllowed(false);
    if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
    el.remoteMonitorSelect.classList.add('hidden');
    el.speedHudPill.textContent = '-- ms · -- FPS';
    if (activeMediaCall) { try { activeMediaCall.close(); } catch (_) {} activeMediaCall = null; }
    if (activeInputConn) { try { activeInputConn.close(); } catch (_) {} activeInputConn = null; }
    if (activeDataConn) { try { activeDataConn.close(); } catch (_) {} activeDataConn = null; }
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }

    role = null;
    annotateMode = false;
    el.annotateCanvas.classList.remove('drawing');
    el.annotateBtn.classList.remove('active-btn');
    el.clearAnnotateBtn.classList.add('hidden');
    ctx.clearRect(0, 0, el.annotateCanvas.width, el.annotateCanvas.height);

    el.remoteVideo.srcObject = null;
    el.sessionView.classList.add('hidden');
    el.sidebar.classList.remove('hidden');
    el.dashboardView.classList.remove('hidden');
    el.hostBanner.classList.add('hidden');
    el.sideDrawer.classList.add('hidden');
    el.chatMessages.innerHTML = '';
    el.fileTransferList.innerHTML = '';
    el.terminalOutput.textContent = 'DeskLink Uzak PowerShell Terminali hazır.';
    unreadChat = 0;
    el.chatBadge.classList.add('hidden');
  }

  function getVideoCoords(e) {
    const rect = el.remoteVideo.getBoundingClientRect();
    const vw = el.remoteVideo.videoWidth;
    const vh = el.remoteVideo.videoHeight;
    if (!vw || !vh) return null;

    const videoAspect = vw / vh;
    const rectAspect = rect.width / rect.height;
    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;

    if (rectAspect > videoAspect) {
      renderW = rect.height * videoAspect;
      offsetX = (rect.width - renderW) / 2;
    } else {
      renderH = rect.width / videoAspect;
      offsetY = (rect.height - renderH) / 2;
    }

    const x = (e.clientX - rect.left - offsetX) / renderW;
    const y = (e.clientY - rect.top - offsetY) / renderH;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return { x, y };
  }

  function sendRemoteInput(evt) {
    if (role !== 'viewer' || !controlEnabled || annotateMode) return;
    if (activeInputConn && activeInputConn.open) {
      activeInputConn.send(evt);
    } else if (activeDataConn && activeDataConn.open) {
      activeDataConn.send({ type: 'input', event: evt });
    }
  }

  function sendCombo(keys) {
    keys.forEach((k) => sendRemoteInput({ t: 'kdown', k: k.vk, ext: k.ext }));
    setTimeout(() => {
      [...keys].reverse().forEach((k) => sendRemoteInput({ t: 'kup', k: k.vk, ext: k.ext }));
    }, 60);
  }

  function resizeCanvas() {
    el.annotateCanvas.width = el.videoStage.clientWidth;
    el.annotateCanvas.height = el.videoStage.clientHeight;
  }

  function appendChatMessage(text, who) {
    const div = document.createElement('div');
    div.className = `chat-msg ${who}`;
    const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    div.innerHTML = `${escapeHtml(text)}<span class="chat-time">${time}</span>`;
    el.chatMessages.appendChild(div);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  function createFileTransferItem(name, size, dirLabel) {
    const div = document.createElement('div');
    div.className = 'file-item';
    div.innerHTML = `
      <div class="file-item-top">
        <span title="${escapeHtml(name)}">${escapeHtml(name.slice(0, 24))}</span>
        <span class="help-text">${dirLabel} · ${(size / 1024).toFixed(1)} KB</span>
      </div>
      <div class="progress-bar"><div class="progress-fill"></div></div>
      <div class="file-item-status help-text">Aktarılıyor...</div>
    `;
    el.fileTransferList.prepend(div);
    const fill = div.querySelector('.progress-fill');
    const status = div.querySelector('.file-item-status');
    return {
      setProgress(pct) { fill.style.width = pct + '%'; status.textContent = `%${pct}`; },
      setDone(onSaveClick) {
        fill.style.width = '100%';
        if (onSaveClick) {
          status.innerHTML = '';
          const btn = document.createElement('button');
          btn.className = 'btn btn-primary btn-sm';
          btn.textContent = 'Kaydet';
          btn.addEventListener('click', onSaveClick);
          status.appendChild(btn);
        } else {
          status.textContent = 'Tamamlandı';
        }
      }
    };
  }

  function sendFile(file) {
    if (!activeDataConn || !activeDataConn.open) { toast('Aktif bağlantı yok.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(',')[1];
      const totalChunks = Math.ceil(base64.length / CHUNK_SIZE) || 1;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const uiEl = createFileTransferItem(file.name, file.size, 'Gönderilen');

      activeDataConn.send({ type: 'file-start', id, name: file.name, size: file.size, totalChunks });
      logAudit('Dosya Gönderildi', file.name);

      let idx = 0;
      const dc = activeDataConn.dataChannel;
      const pump = () => {
        if (!activeDataConn || !activeDataConn.open) return;
        while (idx < totalChunks) {
          if (dc && dc.bufferedAmount > 4 * 1024 * 1024) { setTimeout(pump, 15); return; }
          activeDataConn.send({
            type: 'file-chunk', id, index: idx,
            data: base64.slice(idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE)
          });
          idx++;
          uiEl.setProgress(Math.round((idx / totalChunks) * 100));
        }
        uiEl.setDone();
        toast(`Gönderildi: ${file.name}`);
      };
      pump();
    };
    reader.readAsDataURL(file);
  }

  function openDrawer(tab) {
    el.sideDrawer.classList.remove('hidden');
    document.querySelectorAll('.drawer-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    el.processesPanel.classList.toggle('hidden', tab !== 'processes');
    el.terminalPanel.classList.toggle('hidden', tab !== 'terminal');
    el.filesPanel.classList.toggle('hidden', tab !== 'files');
    el.chatPanel.classList.toggle('hidden', tab !== 'chat');
    if (tab === 'processes' && activeDataConn && activeDataConn.open) {
      activeDataConn.send({ type: 'proc-list-req' });
    }
    if (tab === 'chat') {
      unreadChat = 0;
      el.chatBadge.classList.add('hidden');
    }
  }

  function bindUI() {
    // Sidebar navigation
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.view;
        document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + target));
      });
    });

    el.remoteIdInput.addEventListener('input', () => { el.remoteIdInput.value = formatId(el.remoteIdInput.value); });
    el.remoteIdInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') connectToRemote(); });
    el.connectBtn.addEventListener('click', connectToRemote);

    el.copyIdBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(config.deviceId);
      toast('Cihaz ID kopyalandı.');
    });

    el.qualitySelect.addEventListener('change', async () => {
      config = await window.desklink.saveConfig({ qualityProfile: el.qualitySelect.value });
      toast('Performans profili güncellendi.');
    });

    el.saveSecurityBtn.addEventListener('click', async () => {
      config = await window.desklink.saveConfig({
        autoAcceptWithPassword: el.autoAcceptToggle.checked,
        unattendedPassword: el.unattendedPassInput.value
      });
      toast('Güvenlik ayarları kaydedildi.');
    });

    el.clearAuditBtn.addEventListener('click', async () => {
      config = await window.desklink.saveConfig({ auditLog: [] });
      renderAudit();
      toast('Denetim kayıtları temizlendi.');
    });

    el.checkUpdateBtn.addEventListener('click', () => {
      window.desklink.checkForUpdates();
    });

    el.downloadUpdateBtn.addEventListener('click', () => {
      window.desklink.downloadUpdate();
    });

    el.installUpdateBtn.addEventListener('click', () => {
      window.desklink.installUpdate();
    });

    el.refreshScreensBtn.addEventListener('click', loadScreens);
    el.hostAllowControl.addEventListener('change', () => window.desklink.setInputAllowed(el.hostAllowControl.checked));
    el.hostDisconnectBtn.addEventListener('click', endSession);
    el.disconnectBtn.addEventListener('click', endSession);

    el.acceptIncomingBtn.addEventListener('click', () => {
      el.incomingModal.classList.add('hidden');
      if (!pendingIncoming) return;
      const { conn, peerId, deviceName } = pendingIncoming;
      pendingIncoming = null;
      acceptHostSession(conn, peerId, deviceName, el.incomingAllowControl.checked);
    });

    el.rejectIncomingBtn.addEventListener('click', () => {
      el.incomingModal.classList.add('hidden');
      if (!pendingIncoming) return;
      pendingIncoming.conn.send({ type: 'rejected', reason: 'Bağlantı reddedildi.' });
      setTimeout(() => pendingIncoming.conn.close(), 200);
      pendingIncoming = null;
    });

    // Session Toolbar
    el.toggleControlBtn.addEventListener('click', () => {
      controlEnabled = !controlEnabled;
      el.toggleControlBtn.textContent = controlEnabled ? 'Kontrol: Açık' : 'Kontrol: Kapalı';
    });

    el.scaleModeBtn.addEventListener('click', () => {
      actualScale = !actualScale;
      el.remoteVideo.classList.toggle('scale-actual', actualScale);
      el.videoStage.classList.toggle('scrollable', actualScale);
      el.scaleModeBtn.textContent = actualScale ? '1:1 Boyut' : 'Sığdır';
    });

    el.remoteMonitorSelect.addEventListener('change', () => {
      if (activeDataConn && activeDataConn.open) {
        activeDataConn.send({ type: 'switch-monitor', sourceId: el.remoteMonitorSelect.value });
        toast('Monitör değiştiriliyor...');
      }
    });

    el.refreshProcessesBtn.addEventListener('click', () => {
      if (activeDataConn && activeDataConn.open) {
        activeDataConn.send({ type: 'proc-list-req' });
      }
    });

    el.annotateBtn.addEventListener('click', () => {
      annotateMode = !annotateMode;
      el.annotateBtn.classList.toggle('active-btn', annotateMode);
      el.annotateCanvas.classList.toggle('drawing', annotateMode);
      el.clearAnnotateBtn.classList.toggle('hidden', !annotateMode);
      if (annotateMode) resizeCanvas();
    });

    el.clearAnnotateBtn.addEventListener('click', () => {
      ctx.clearRect(0, 0, el.annotateCanvas.width, el.annotateCanvas.height);
    });

    // Annotation drawing
    window.addEventListener('resize', resizeCanvas);
    el.annotateCanvas.addEventListener('mousedown', (e) => {
      if (!annotateMode) return;
      isDrawing = true;
      const r = el.annotateCanvas.getBoundingClientRect();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.clientX - r.left, e.clientY - r.top);
    });
    el.annotateCanvas.addEventListener('mousemove', (e) => {
      if (!isDrawing || !annotateMode) return;
      const r = el.annotateCanvas.getBoundingClientRect();
      ctx.lineTo(e.clientX - r.left, e.clientY - r.top);
      ctx.stroke();
    });
    window.addEventListener('mouseup', () => { isDrawing = false; });

    // Clipboard sync
    el.syncClipBtn.addEventListener('click', async () => {
      if (!activeDataConn || !activeDataConn.open) return;
      const text = await window.desklink.readClipboard();
      if (!text) { toast('Panoda metin bulunamadı.'); return; }
      activeDataConn.send({ type: 'clipboard-set', text });
      toast('Pano metni karşıya gönderildi.');
    });

    el.devIdInput.addEventListener('input', () => { el.devIdInput.value = formatId(el.devIdInput.value); });
    el.addDeviceBtn.addEventListener('click', async () => {
      const name = el.devNameInput.value.trim();
      const id = cleanId(el.devIdInput.value);
      const pass = el.devPassInput.value;
      if (!name || id.length !== 9) {
        toast('Cihaz adı ve 9 haneli ID girin.');
        return;
      }
      const next = [{ name, id, pass }, ...(config.savedDevices || []).filter((d) => d.id !== id)];
      config = await window.desklink.saveConfig({ savedDevices: next });
      el.devNameInput.value = '';
      el.devIdInput.value = '';
      el.devPassInput.value = '';
      renderSavedDevices();
      toast('Cihaz adres defterine kaydedildi.');
    });

    // Session Video Recorder (.webm)
    el.recordBtn.addEventListener('click', () => {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        stopRecording(true);
        return;
      }
      const stream = el.remoteVideo.srcObject;
      if (!stream) { toast('Aktif görüntü akışı yok.'); return; }
      recordedChunks = [];
      try {
        mediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      } catch (_) {
        mediaRecorder = new MediaRecorder(stream);
      }
      mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recordedChunks.push(e.data); };
      mediaRecorder.start(500);
      recordSec = 0;
      el.recordBtn.classList.add('btn-recording');
      el.recordBtn.textContent = 'REC 00:00';
      recordTimer = setInterval(() => {
        recordSec++;
        const m = String(Math.floor(recordSec / 60)).padStart(2, '0');
        const s = String(recordSec % 60).padStart(2, '0');
        el.recordBtn.textContent = `REC ${m}:${s}`;
      }, 1000);
      toast('Oturum video kaydı başladı.');
    });

    // 1-Click Remote Diagnostic Chips
    document.querySelectorAll('.diag-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const cmd = chip.dataset.diag;
        if (cmd && activeDataConn && activeDataConn.open) {
          activeDataConn.send({ type: 'shell-cmd', cmd });
        }
      });
    });

    // Instant Screenshot
    el.screenshotBtn.addEventListener('click', async () => {
      if (!el.remoteVideo.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = el.remoteVideo.videoWidth;
      c.height = el.remoteVideo.videoHeight;
      c.getContext('2d').drawImage(el.remoteVideo, 0, 0);
      const base64Data = c.toDataURL('image/png').split(',')[1];
      const fileName = `DeskLink_${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      const res = await window.desklink.saveReceivedFile({ fileName, base64Data });
      if (res.saved) {
        toast('Ekran görüntüsü kaydedildi.');
        window.desklink.revealFile(res.filePath);
      }
    });

    // Special Key Combos Dropdown
    el.shortcutsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.shortcutsMenu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => el.shortcutsMenu.classList.add('hidden'));
    el.shortcutsMenu.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const combo = btn.dataset.combo;
        const power = btn.dataset.power;
        if (combo === 'taskmgr') sendCombo([{ vk: 0x11, ext: false }, { vk: 0x10, ext: false }, { vk: 0x1b, ext: false }]);
        else if (combo === 'desktop') sendCombo([{ vk: 0x5b, ext: true }, { vk: 0x44, ext: false }]);
        else if (combo === 'alttab') sendCombo([{ vk: 0x12, ext: false }, { vk: 0x09, ext: false }]);
        else if (combo === 'lock') sendCombo([{ vk: 0x5b, ext: true }, { vk: 0x4c, ext: false }]);
        else if (power && activeDataConn && activeDataConn.open) {
          activeDataConn.send({ type: 'power-action', action: power });
          toast('Güç komutu gönderildi.');
        }
      });
    });

    // Drawer tabs
    el.toggleProcessesBtn.addEventListener('click', () => openDrawer('processes'));
    el.toggleTerminalBtn.addEventListener('click', () => openDrawer('terminal'));
    el.toggleFilesBtn.addEventListener('click', () => openDrawer('files'));
    el.toggleChatBtn.addEventListener('click', () => openDrawer('chat'));
    el.closeDrawerBtn.addEventListener('click', () => el.sideDrawer.classList.add('hidden'));
    document.querySelectorAll('.drawer-tab').forEach((btn) => {
      btn.addEventListener('click', () => openDrawer(btn.dataset.tab));
    });

    el.fullscreenBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) el.sessionView.requestFullscreen().catch(() => {});
      else document.exitFullscreen().catch(() => {});
    });

    // Remote Terminal submit
    el.terminalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const cmd = el.terminalInput.value.trim();
      if (!cmd || !activeDataConn || !activeDataConn.open) return;
      activeDataConn.send({ type: 'shell-cmd', cmd });
      el.terminalInput.value = '';
    });

    // Chat submit
    el.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = el.chatInput.value.trim();
      if (!text || !activeDataConn || !activeDataConn.open) return;
      activeDataConn.send({ type: 'chat', text });
      appendChatMessage(text, 'me');
      el.chatInput.value = '';
    });

    // File pick & drop
    el.pickFileBtn.addEventListener('click', () => el.fileInput.click());
    el.fileInput.addEventListener('change', () => {
      if (el.fileInput.files[0]) sendFile(el.fileInput.files[0]);
      el.fileInput.value = '';
    });
    el.fileDropzone.addEventListener('dragover', (e) => { e.preventDefault(); el.fileDropzone.classList.add('dragover'); });
    el.fileDropzone.addEventListener('dragleave', () => el.fileDropzone.classList.remove('dragover'));
    el.fileDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.fileDropzone.classList.remove('dragover');
      if (e.dataTransfer.files[0]) sendFile(e.dataTransfer.files[0]);
    });

    // Mouse & Keyboard events (240Hz / 4ms delta-filtered for ultra-low latency)
    let lastMove = 0;
    el.remoteVideo.addEventListener('mousemove', (e) => {
      const now = performance.now();
      if (now - lastMove < 4) return;
      const c = getVideoCoords(e);
      if (!c) return;
      if (Math.abs(c.x - lastMouseX) < 0.0005 && Math.abs(c.y - lastMouseY) < 0.0005) return;
      lastMove = now;
      lastMouseX = c.x;
      lastMouseY = c.y;
      sendRemoteInput({ t: 'move', x: c.x, y: c.y });
    });
    el.remoteVideo.addEventListener('mousedown', (e) => {
      e.preventDefault();
      el.videoStage.focus();
      const c = getVideoCoords(e);
      if (c) sendRemoteInput({ t: 'mdown', x: c.x, y: c.y, b: e.button });
    });
    el.remoteVideo.addEventListener('mouseup', (e) => {
      e.preventDefault();
      sendRemoteInput({ t: 'mup', b: e.button });
    });
    el.remoteVideo.addEventListener('contextmenu', (e) => e.preventDefault());
    el.remoteVideo.addEventListener('wheel', (e) => {
      e.preventDefault();
      sendRemoteInput({ t: 'wheel', d: e.deltaY > 0 ? -120 : 120 });
    }, { passive: false });

    el.videoStage.addEventListener('keydown', (e) => {
      if (role !== 'viewer' || !controlEnabled || annotateMode) return;
      e.preventDefault();
      const mapped = mapKeyToWinVK(e);
      if (mapped) sendRemoteInput({ t: 'kdown', k: mapped.vk, ext: mapped.ext });
    });
    el.videoStage.addEventListener('keyup', (e) => {
      if (role !== 'viewer' || !controlEnabled || annotateMode) return;
      e.preventDefault();
      const mapped = mapKeyToWinVK(e);
      if (mapped) sendRemoteInput({ t: 'kup', k: mapped.vk, ext: mapped.ext });
    });
  }

  init();
})();
