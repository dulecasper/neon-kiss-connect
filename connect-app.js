(function() {
  const API_KEY = 'AIzaSyDBVQbHqSXmenr-88bMgjB10dFLBQ-zm78';
  const DB_BASE = atob('aHR0cHM6Ly9uZW9uLWtpc3MtY2x1Yi0yLWRlZmF1bHQtcnRkYi5maXJlYmFzZWlvLmNvbQ==');
  const CLUB_URL = atob('aHR0cHM6Ly9kdWxlY2FzcGVyLmdpdGh1Yi5pby9uZW9uLWtpc3MtY2x1Yi0yLw==');
  const FALLBACK_AVATAR = CLUB_URL + 'ai-icon.png';
  const BOSS_EMAIL = 'dulecasper@gmail.com';

  let me = null;
  let allPlayers = {};
  let activeTab = 'chats';
  let activePeer = null;
  let lastMsgCount = 0;

  let pc = null;
  let localStream = null;
  let activeCallId = null;
  let callRole = null;
  let ringTimer = null;
  let deferredPrompt = null;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const btn = document.getElementById('btnInstallApp');
    if (btn) btn.classList.remove('hidden');
  });

  const btnInst = document.getElementById('btnInstallApp');
  if (btnInst) {
    btnInst.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      btnInst.classList.add('hidden');
    };
  }

  function playBeep(freq, dur) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq || 660;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, dur || 180);
    } catch (e) {}
  }

  function playMelodyRing() {
    try {
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const pattern = [
        { freq: 880, delay: 0.00, dur: 0.16 },
        { freq: 1174.66, delay: 0.16, dur: 0.24 },
        { freq: 880, delay: 0.52, dur: 0.16 },
        { freq: 1174.66, delay: 0.68, dur: 0.28 }
      ];
      pattern.forEach(n => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = n.freq;
        const t = ctx.currentTime + n.delay;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.65, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.02);
      });
      setTimeout(() => { try { ctx.close(); } catch (e) {} }, 1300);
    } catch (e) {}
  }

  function startRingtone() {
    stopRingtone();
    playMelodyRing();
    ringTimer = setInterval(playMelodyRing, 2200);
  }

  function stopRingtone() {
    if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  }

  function getChatId(uid1, uid2) {
    return [uid1, uid2].sort().join('__');
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function resolvePhoto(p) {
    if (!p || !p.photo || p.photo === 'ai-icon.png') return FALLBACK_AVATAR;
    if (p.photo.startsWith('http') || p.photo.startsWith('data:')) return p.photo;
    return CLUB_URL + p.photo;
  }
  document.getElementById('cLoginBtn').onclick = async () => {
    const email = document.getElementById('cEmail').value.trim().toLowerCase();
    const pass  = document.getElementById('cPass').value;
    const err   = document.getElementById('cErr');
    const btn   = document.getElementById('cLoginBtn');

    err.style.display = 'none';
    if (!email || !pass) {
      err.textContent = 'Unesi e-mail i lozinku iz igre.';
      err.style.display = 'block';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Povezivanje...';

    try {
      const host = atob('aHR0cHM6Ly9pZGVudGl0eXRvb2xraXQuZ29vZ2xlYXBpcy5jb20vdjEvYWNjb3VudHM6');
      const res = await fetch(host + 'signInWithPassword?key=' + API_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: pass, returnSecureToken: true })
      });
      const data = await res.json();

      if (data.error) {
        err.textContent = 'Pogrešan e-mail ili lozinka.';
        err.style.display = 'block';
        btn.disabled = false;
        btn.textContent = 'Uđi u Connect 💬';
        return;
      }

      const isBoss = (email === BOSS_EMAIL);
      const uid = isBoss ? 'boss_duki' : data.localId;
      const pRes = await fetch(DB_BASE + '/players/' + uid + '.json');
      let profile = await pRes.json();

      if (!profile) {
        profile = { uid: uid, email: email, name: isBoss ? 'CARSKI BOSS' : email.split('@')[0], photo: FALLBACK_AVATAR };
      }
      profile.uid = uid;
      if (isBoss) profile.name = 'CARSKI BOSS';

      me = profile;
      localStorage.setItem('nkc_connect_user', JSON.stringify(me));
      initApp();
    } catch (e) {
      err.textContent = 'Greška pri povezivanju.';
      err.style.display = 'block';
      btn.disabled = false;
      btn.textContent = 'Uđi u Connect 💬';
    }
  };

  function initApp() {
    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('myProfileSub').textContent = '🟢 ' + (me.name || 'Igrač');

    updateHeartbeat();
    refreshPlayersAndLists();
    setInterval(updateHeartbeat, 8000);
    setInterval(refreshPlayersAndLists, 3500);
    setInterval(pollActiveChat, 1800);
    setInterval(checkIncomingCalls, 2000);
  }

  async function updateHeartbeat() {
    if (!me || !me.uid) return;
    try {
      await fetch(DB_BASE + '/connectOnline/' + me.uid + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: me.uid, name: me.name, photo: resolvePhoto(me), ts: Date.now() })
      });
    } catch (e) {}
  }

  async function refreshPlayersAndLists() {
    try {
      const [pRes, oRes, rRes] = await Promise.all([
        fetch(DB_BASE + '/players.json'),
        fetch(DB_BASE + '/connectOnline.json'),
        fetch(DB_BASE + '/rooms.json')
      ]);
      const players = (await pRes.json()) || {};
      const onlineMap = (await oRes.json()) || {};
      const rooms = (await rRes.json()) || {};
      const now = Date.now();

      const activeInGame = {};
      Object.values(rooms).forEach(room => {
        if (!room || !room.seats) return;
        Object.values(room.seats).forEach(seat => {
          if (seat && seat.uid && seat.lastSeen && (now - seat.lastSeen < 50000)) {
            activeInGame[seat.uid] = true;
          }
        });
      });

      allPlayers = {};
      Object.entries(players).forEach(([k, v]) => {
        if (!v || typeof v !== 'object') return;
        const uid = v.uid || k;
        if (uid === me.uid) return;
        const onRec = onlineMap[uid];
        const isOnline = Boolean((onRec && now - onRec.ts < 35000) || activeInGame[uid] || (v.lastSeen && now - v.lastSeen < 50000));
        allPlayers[uid] = {
          uid: uid,
          name: v.name || v.email || ('Igrač ' + uid.slice(0, 4)),
          photo: resolvePhoto(v),
          online: isOnline
        };
      });

      renderOnlineStrip();
      if (activeTab === 'contacts') renderContacts();
      else if (activeTab === 'chats') renderChatsList();
      else if (activeTab === 'calls') renderCallsList();
    } catch (e) {}
  }

  function renderOnlineStrip() {
    const strip = document.getElementById('onlineStrip');
    strip.innerHTML = '';
    const list = Object.values(allPlayers).sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0));
    list.forEach(p => {
      const item = document.createElement('div');
      item.className = 'online-item';
      item.innerHTML =
        '<div class="avatar-wrap"><img src="' + p.photo + '" />' + (p.online ? '<span class="dot-online"></span>' : '') + '</div>' +
        '<div class="online-name">' + p.name + '</div>';
      item.onclick = () => openChat(p);
      strip.appendChild(item);
    });
  }

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.getAttribute('data-tab');
      refreshPlayersAndLists();
    };
  });

  function renderContacts() {
    const listEl = document.getElementById('mainList');
    listEl.innerHTML = '';
    const list = Object.values(allPlayers).sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0));
    if (list.length === 0) {
      listEl.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:30px;">Nema drugih registrovanih članova.</div>';
      return;
    }
    list.forEach(p => {
      const row = document.createElement('div');
      row.className = 'chat-row';
      row.innerHTML =
        '<div class="avatar-wrap"><img src="' + p.photo + '" />' + (p.online ? '<span class="dot-online"></span>' : '') + '</div>' +
        '<div class="chat-info"><div class="chat-top"><span class="chat-name">' + p.name + '</span></div>' +
        '<div class="chat-preview">' + (p.online ? '🟢 Na mreži u klubu' : '⚪ Van mreže') + '</div></div><div style="font-size:20px;">💬</div>';
      row.onclick = () => openChat(p);
      listEl.appendChild(row);
    });
  }

  async function renderChatsList() {
    const listEl = document.getElementById('mainList');
    const res = await fetch(DB_BASE + '/connectChats.json');
    const chats = (await res.json()) || {};
    const rows = [];

    Object.entries(chats).forEach(([cid, cObj]) => {
      if (!cid.includes(me.uid) || !cObj || !cObj.messages) return;
      const parts = cid.split('__');
      const peerUid = parts[0] === me.uid ? parts[1] : parts[0];
      const peer = allPlayers[peerUid] || { uid: peerUid, name: 'Član kluba', photo: FALLBACK_AVATAR, online: false };
      const msgs = Object.values(cObj.messages).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (msgs.length === 0) return;
      const last = msgs[msgs.length - 1];
      const unread = msgs.filter(m => m.from !== me.uid && !m.seen).length;
      rows.push({ peer, last, unread });
    });

    rows.sort((a, b) => (b.last.ts || 0) - (a.last.ts || 0));
    listEl.innerHTML = '';

    if (rows.length === 0) {
      listEl.innerHTML = '<div style="text-align:center;color:#c084fc;padding:34px 20px;">Još nemaš razgovora.<br><span style="font-size:12px;color:#94a3b8;">Klikni na člana iznad ili na tab 👥 Članovi!</span></div>';
      return;
    }

    rows.forEach(r => {
      const row = document.createElement('div');
      row.className = 'chat-row';
      row.innerHTML =
        '<div class="avatar-wrap"><img src="' + r.peer.photo + '" />' + (r.peer.online ? '<span class="dot-online"></span>' : '') + '</div>' +
        '<div class="chat-info"><div class="chat-top"><span class="chat-name">' + r.peer.name + '</span><span class="chat-time">' + formatTime(r.last.ts) + '</span></div>' +
        '<div class="chat-preview">' + (r.last.from === me.uid ? 'Ti: ' : '') + (r.last.text || '') + (r.unread > 0 ? '<span class="badge-unread">' + r.unread + '</span>' : '') + '</div></div>';
      row.onclick = () => openChat(r.peer);
      listEl.appendChild(row);
    });
  }

  async function renderCallsList() {
    const listEl = document.getElementById('mainList');
    const res = await fetch(DB_BASE + '/connectCallLogs/' + me.uid + '.json');
    const logsObj = (await res.json()) || {};
    const logs = Object.values(logsObj).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    listEl.innerHTML = '';

    if (logs.length === 0) {
      listEl.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:30px;">Nema istorije poziva.</div>';
      return;
    }

    logs.forEach(l => {
      const peer = allPlayers[l.peerUid] || { uid: l.peerUid, name: l.peerName || 'Član', photo: FALLBACK_AVATAR };
      const row = document.createElement('div');
      row.className = 'chat-row';
      row.innerHTML =
        '<div class="avatar-wrap"><img src="' + peer.photo + '" /></div>' +
        '<div class="chat-info"><div class="chat-top"><span class="chat-name">' + peer.name + '</span><span class="chat-time">' + formatTime(l.ts) + '</span></div>' +
        '<div class="chat-preview">' + (l.mode === 'video' ? '📹 Video poziv' : '📞 Glasovni poziv') + ' • ' + (l.dir === 'out' ? 'Odlazni ↗' : 'Dolazni ↙') + '</div></div><div style="font-size:20px;">📞</div>';
      row.onclick = () => openChat(peer);
      listEl.appendChild(row);
    });
  }

  function openChat(peer) {
    activePeer = peer;
    lastMsgCount = 0;
    document.getElementById('peerAvatar').src = peer.photo;
    document.getElementById('peerName').textContent = peer.name;
    document.getElementById('peerStatus').textContent = peer.online ? '🟢 Na mreži' : '⚪ Van mreže';
    document.getElementById('chatView').classList.remove('hidden');
    pollActiveChat();
  }

  document.getElementById('btnCloseChat').onclick = () => {
    activePeer = null;
    document.getElementById('chatView').classList.add('hidden');
    refreshPlayersAndLists();
  };

  async function pollActiveChat() {
    if (!activePeer || !me) return;
    const cid = getChatId(me.uid, activePeer.uid);
    const res = await fetch(DB_BASE + '/connectChats/' + cid + '/messages.json');
    const data = (await res.json()) || {};
    const entries = Object.entries(data).sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));

    if (entries.length > 40) {
      entries.slice(0, entries.length - 40).forEach(([key]) => {
        fetch(DB_BASE + '/connectChats/' + cid + '/messages/' + key + '.json', { method: 'DELETE' });
      });
    }

    const area = document.getElementById('messagesArea');
    area.innerHTML = '';

    entries.forEach(([key, m]) => {
      const isMe = (m.from === me.uid);
      if (!isMe && !m.seen) {
        fetch(DB_BASE + '/connectChats/' + cid + '/messages/' + key + '.json', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seen: true })
        });
      }
      const b = document.createElement('div');
      b.className = 'msg-bubble ' + (isMe ? 'msg-me' : 'msg-them');
      const ticks = isMe ? (m.seen ? ' ✓✓' : ' ✓') : '';
      b.innerHTML = '<div>' + escapeHtml(m.text || '') + '</div><div class="msg-meta">' + formatTime(m.ts) + ticks + '</div>';
      area.appendChild(b);
    });

    if (entries.length > lastMsgCount) {
      if (lastMsgCount > 0 && entries[entries.length - 1][1].from !== me.uid) playBeep(880, 140);
      area.scrollTop = area.scrollHeight;
    }
    lastMsgCount = entries.length;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

    async function sendMessage() {
    if (!activePeer || !me) return;
    const inp = document.getElementById('msgInput');
    const txt = inp.value.trim();
    if (!txt) return;
    inp.value = '';
    const dr = document.getElementById('nkcEmojiDrawer');
    if (dr) dr.classList.add('hidden');

    const cid = getChatId(me.uid, activePeer.uid);
    await fetch(DB_BASE + '/connectChats/' + cid + '/messages.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: me.uid, text: txt, ts: Date.now(), seen: false })
    });
    pollActiveChat();
  }


  document.getElementById('btnSendMsg').onclick = sendMessage;
  document.getElementById('msgInput').onkeydown = (e) => { if (e.key === 'Enter') sendMessage(); };

  const EMOJI_LIST = [
    '💋','❤️','💖','💘','💝','💗','💓','💞','💕','❣️','💔','❤️‍🔥','😍','🥰','😘','😗','😙','😚',
    '😉','😏','😜','😝','😛','🤪','😇','🥳','🤩','😎','🥵','🥶','🥺','😢','😭','😱','😳','🤭',
    '🤫','🤔','🙄','😴','🤤','😈','👿','👻','💀','👽','🤖','🔥','✨','💫','⭐','🌟','💥','💦',
    '🥂','🍾','🍷','🍸','🍹','🍺','🍻','☕','🍓','🍒','🍑','🍫','🍭','🎂','🌹','🌷','💐','👑',
    '💎','💍','🎁','🎈','🎉','🎊','🎵','🎶','💃','🕺','👏','🙌','👍','👎','👌','✌️','🤞','🫶'
  ];

  (function buildEmojiDrawer() {
    const bar = document.querySelector('.chat-input-bar');
    if (!bar || document.getElementById('btnEmojiToggle')) return;

    const drawer = document.createElement('div');
    drawer.id = 'nkcEmojiDrawer';
    drawer.className = 'hidden';
    drawer.style.cssText = 'display:grid;grid-template-columns:repeat(8,1fr);gap:6px;max-height:175px;overflow-y:auto;padding:10px;background:#1a0736;border-top:1.5px solid #ff007f;';

    EMOJI_LIST.forEach(em => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = em;
      b.style.cssText = 'background:rgba(255,255,255,0.06);border:none;border-radius:10px;font-size:22px;padding:6px 0;cursor:pointer;';
      b.onclick = () => {
        const inp = document.getElementById('msgInput');
        if (inp) { inp.value += em; inp.focus(); }
      };
      drawer.appendChild(b);
    });

    bar.parentNode.insertBefore(drawer, bar);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'btnEmojiToggle';
    toggleBtn.textContent = '😊';
    toggleBtn.style.cssText = 'width:42px;height:42px;border-radius:50%;border:1px solid #a855f7;background:#27124d;color:#fff;font-size:20px;cursor:pointer;flex-shrink:0;';
    toggleBtn.onclick = () => drawer.classList.toggle('hidden');
    bar.insertBefore(toggleBtn, bar.firstChild);
  })();

    // === VIDEO I GLASOVNI POZIVI PREKO PEERJS + FIREBASE SIGNALIZACIJA ===
  let peerObj = null;
  let activeMediaCall = null;
  let currentCallPeerUid = null;
  let callHandled = false;

  // Besplatni javni STUN + TURN serveri za probijanje 4G/5G i Wi-Fi blokada
  const ICE_CONFIG = {
    iceServers: [
            { urls: 'stun:' + 'stun.l.google' + '.com:19302' },
      { urls: 'stun:' + 'stun1.l.google' + '.com:19302' },

      
      {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject'
      },
      {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject'
      },
      {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject'
      }
    ]
  };

  function setupVideoElements() {
    const stage = document.getElementById('videoStage');
    stage.innerHTML = '';
    stage.style.cssText = 'position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;gap:6px;padding:8px;background:#070112;';

    const topBox = document.createElement('div');
    topBox.style.cssText = 'flex:1;position:relative;border-radius:18px;overflow:hidden;border:2px solid #00f0ff;background:#110424;';
    const rVid = document.createElement('video');
    rVid.id = 'remoteVideo';
    rVid.autoplay = true;
    rVid.playsInline = true;
    rVid.muted = false;
    rVid.volume = 1.0;
    rVid.style.cssText = 'width:100%;height:100%;object-fit:cover;';
    topBox.appendChild(rVid);

    const botBox = document.createElement('div');
    botBox.style.cssText = 'flex:1;position:relative;border-radius:18px;overflow:hidden;border:2px solid #ff007f;background:#1a0736;';
    const lVid = document.createElement('video');
    lVid.id = 'localVideo';
    lVid.autoplay = true;
    lVid.playsInline = true;
    lVid.muted = true;
    lVid.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1);';
    botBox.appendChild(lVid);

    stage.appendChild(topBox);
    stage.appendChild(botBox);
    return { rVid, lVid };
  }

  function logCall(uid, peer, mode, dir) {
    fetch(DB_BASE + '/connectCallLogs/' + uid + '.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peerUid: peer.uid, peerName: peer.name, mode: mode, dir: dir, ts: Date.now() })
    });
  }

  // Slanje signala drugoj osobi preko Firebase-a (npr. prekid poziva)
  async function sendCallSignal(targetUid, type) {
    if (!targetUid || !me) return;
    try {
      await fetch(DB_BASE + '/connectSignals/' + targetUid + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: me.uid, type: type, ts: Date.now() })
      });
    } catch (e) {}
  }

  // Provera da li je druga osoba prekinula poziv
  async function checkIncomingCalls() {
    if (!me || !me.uid) return;
    try {
      const res = await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json');
      const sig = await res.json();
      if (sig && sig.type === 'hangup' && (Date.now() - sig.ts < 15000)) {
        await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' });
        endCallCleanup(false);
      }
    } catch (e) {}
  }

  function bindRemoteStream(call, rVid) {
    call.on('stream', (remoteStream) => {
      stopRingtone();
      document.getElementById('callStateText').textContent = '🟢 Veza aktivna';
      rVid.srcObject = remoteStream;
      rVid.muted = false;
      rVid.volume = 1.0;
      rVid.play().catch(() => {
        // Ako pregledač blokira zvuk, pusti ga na prvi dodir ekrana
        document.addEventListener('touchstart', () => rVid.play(), { once: true });
      });
    });

    // Praćenje ako veza pukne na mrežnom nivou
    if (call.peerConnection) {
      call.peerConnection.oniceconnectionstatechange = () => {
        const state = call.peerConnection.iceConnectionState;
        if (state === 'disconnected' || state === 'closed' || state === 'failed') {
          endCallCleanup(false);
        }
      };
    }

    call.on('close', () => endCallCleanup(false));
    call.on('error', () => endCallCleanup(false));
  }

  function ensurePeerReady() {
    if (peerObj && !peerObj.destroyed) return;
    if (!me || !me.uid || typeof Peer === 'undefined') return;

    peerObj = new Peer('nkc_' + me.uid, {
      debug: 0,
      config: ICE_CONFIG
    });

    peerObj.on('call', (incomingCall) => {
      if (activeMediaCall) {
        incomingCall.close();
        return;
      }

      startRingtone();
      callHandled = false;
      const callerUid = incomingCall.peer.replace('nkc_', '');
      currentCallPeerUid = callerUid;
      const caller = allPlayers[callerUid] || { uid: callerUid, name: 'Član kluba', photo: FALLBACK_AVATAR };
      const isVid = incomingCall.metadata && incomingCall.metadata.mode === 'video';

      // Brišemo stare signale pre početka novog poziva
      fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' }).catch(() => {});

      document.getElementById('callOverlay').classList.remove('hidden');
      document.getElementById('btnAnswerCall').classList.remove('hidden');
      document.getElementById('callPeerAvatar').src = caller.photo;
      document.getElementById('callPeerName').textContent = caller.name;
      document.getElementById('callStateText').textContent = isVid ? '📹 Dolazni video poziv...' : '📞 Dolazni poziv...';

      activeMediaCall = incomingCall;

      document.getElementById('btnAnswerCall').onclick = async () => {
        if (callHandled) return;
        callHandled = true;
        stopRingtone();
        document.getElementById('btnAnswerCall').classList.add('hidden');
        document.getElementById('callStateText').textContent = 'Otvaranje kamere i mikrofona...';
        logCall(me.uid, caller, isVid ? 'video' : 'audio', 'in');

        const { rVid, lVid } = setupVideoElements();
        try {
          localStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: isVid ? { facingMode: 'user' } : false
          });
          lVid.srcObject = localStream;
          await lVid.play().catch(() => {});
        } catch (e) {
          document.getElementById('callStateText').textContent = '❌ Dozvoli kameru i mikrofon!';
          setTimeout(() => endCallCleanup(true), 2000);
          return;
        }

        incomingCall.answer(localStream);
        bindRemoteStream(incomingCall, rVid);
      };

      incomingCall.on('close', () => endCallCleanup(false));
    });
  }

  setInterval(ensurePeerReady, 2500);

  async function startCall(mode) {
    if (!activePeer || !me) return;
    ensurePeerReady();
    if (!peerObj) {
      alert('Povezivanje video servera, probaj ponovo za 2 sekunde.');
      return;
    }

    currentCallPeerUid = activePeer.uid;
    fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' }).catch(() => {});

    document.getElementById('callOverlay').classList.remove('hidden');
    document.getElementById('btnAnswerCall').classList.add('hidden');
    document.getElementById('callPeerAvatar').src = activePeer.photo;
    document.getElementById('callPeerName').textContent = activePeer.name;
    document.getElementById('callStateText').textContent = 'Otvaranje kamere i mikrofona...';

    const { rVid, lVid } = setupVideoElements();
    logCall(me.uid, activePeer, mode, 'out');

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: (mode === 'video') ? { facingMode: 'user' } : false
      });
      lVid.srcObject = localStream;
      await lVid.play().catch(() => {});
    } catch (e) {
      document.getElementById('callStateText').textContent = '❌ Dozvoli kameru i mikrofon!';
      setTimeout(() => endCallCleanup(false), 2000);
      return;
    }

    document.getElementById('callStateText').textContent = mode === 'video' ? '📹 Pozivanje...' : '📞 Pozivanje...';
    startRingtone();

    const call = peerObj.call('nkc_' + activePeer.uid, localStream, { metadata: { mode: mode } });
    activeMediaCall = call;

    bindRemoteStream(call, rVid);

    call.on('error', () => {
      stopRingtone();
      document.getElementById('callStateText').textContent = '❌ Sagovornik nije dostupan u Connect-u';
      setTimeout(() => endCallCleanup(false), 2000);
    });
  }

  window.nkcStartCall = startCall;

  function endCallCleanup(notifyPeer = true) {
    stopRingtone();
    if (notifyPeer && currentCallPeerUid) {
      sendCallSignal(currentCallPeerUid, 'hangup');
    }
    currentCallPeerUid = null;
    if (activeMediaCall) {
      try { activeMediaCall.close(); } catch (e) {}
      activeMediaCall = null;
    }
    if (localStream) {
      localStream.getTracks().forEach(t => t.stop());
      localStream = null;
    }
    const stage = document.getElementById('videoStage');
    if (stage) stage.innerHTML = '';
    document.getElementById('callOverlay').classList.add('hidden');
  }

  document.addEventListener('click', function(e) {
    if (e.target.closest('#btnStartAudio')) { e.preventDefault(); startCall('audio'); return; }
    if (e.target.closest('#btnStartVideo')) { e.preventDefault(); startCall('video'); return; }
    if (e.target.closest('#btnHangupCall')) { e.preventDefault(); endCallCleanup(true); return; }
  }, true);



  const savedConnect = localStorage.getItem('nkc_connect_user');
  if (savedConnect) {
    try {
      me = JSON.parse(savedConnect);
      if (me && me.uid) initApp();
    } catch (e) {}
  }
})();
