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

    const RTC_CFG = {
    iceCandidatePoolSize: 10,
    iceServers: [
      { urls: atob('c3R1bjpzdHVuLmwuZ29vZ2xlLmNvbToxOTMwMg==') },
      { urls: atob('c3R1bjpzdHVuMS5sLmdvb2dsZS5jb206MTkzMDI=') },
      {
        urls: [
          atob('dHVybjpyZWxheS5tZXRlcmVkLmNhOjgw'),
          atob('dHVybjpyZWxheS5tZXRlcmVkLmNhOjgwP3RyYW5zcG9ydD10Y3A='),
          atob('dHVybjpyZWxheS5tZXRlcmVkLmNhOjQ0Mw=='),
          atob('dHVybjpyZWxheS5tZXRlcmVkLmNhOjQ0Mz90cmFuc3BvcnQ9dGNw')
        ],
        username: 'e8dd65b92f6dde43e4cb69d2',
        credential: '3W2+6/e8dd65b92f'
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

  async function startCall(mode) {
    if (!activePeer || !me) return;
    callRole = 'caller';
    const cid = getChatId(me.uid, activePeer.uid);
    activeCallId = cid;

    document.getElementById('callOverlay').classList.remove('hidden');
    document.getElementById('btnAnswerCall').classList.add('hidden');
    document.getElementById('callPeerAvatar').src = activePeer.photo;
    document.getElementById('callPeerName').textContent = activePeer.name;
    document.getElementById('callStateText').textContent = 'Otvaranje kamere i mikrofona...';

    const { rVid, lVid } = setupVideoElements();
    logCall(me.uid, activePeer, mode, 'out');

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: (mode === 'video') ? { facingMode: 'user' } : false
      });
      lVid.srcObject = localStream;
      await lVid.play().catch(() => {});
    } catch (e) {
      document.getElementById('callStateText').textContent = '❌ Greška kamere: ' + (e.message || 'Dozvoli pristup!');
      return;
    }

    document.getElementById('callStateText').textContent = mode === 'video' ? '📹 Pozivanje...' : '📞 Pozivanje...';
    await fetch(DB_BASE + '/connectCalls/' + cid + '.json', { method: 'DELETE' });

    pc = new RTCPeerConnection(RTC_CFG);
    localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

        pc.ontrack = (e) => {
      const stream = (e.streams && e.streams[0]) ? e.streams[0] : new MediaStream([e.track]);
      rVid.srcObject = stream;
      rVid.muted = false;
      rVid.play().catch(() => {});
    };


    const myCandidates = [];
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        myCandidates.push(e.candidate.toJSON());
        if (activeCallId) {
          fetch(DB_BASE + '/connectCalls/' + cid + '/callerCandidates.json', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(myCandidates)
          });
        }
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    await fetch(DB_BASE + '/connectCalls/' + cid + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callerUid: me.uid,
        callerName: me.name,
        callerPhoto: resolvePhoto(me),
        calleeUid: activePeer.uid,
        mode: mode,
        status: 'ringing',
        offer: JSON.stringify(pc.localDescription),
        callerCandidates: myCandidates,
        ts: Date.now()
      })
    });

    startRingtone();
    watchCallStatus(cid);
  }

  window.nkcStartCall = startCall;

  function watchCallStatus(cid) {
    let appliedCount = 0;
    const iv = setInterval(async () => {
      if (!activeCallId) { clearInterval(iv); return; }
      try {
        const res = await fetch(DB_BASE + '/connectCalls/' + cid + '.json');
        const data = await res.json();
        if (!data) {
          clearInterval(iv);
          endCallCleanup(false);
          return;
        }
        if (callRole === 'caller' && data.answer && pc && !pc.currentRemoteDescription) {
          stopRingtone();
          document.getElementById('callStateText').textContent = '🟢 Veza uspostavljena';
          await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(data.answer)));
        }
        const candList = (callRole === 'caller') ? data.calleeCandidates : data.callerCandidates;
        if (Array.isArray(candList) && pc && pc.remoteDescription) {
          while (appliedCount < candList.length) {
            const c = candList[appliedCount++];
            if (c) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        }
      } catch (e) {}
    }, 1000);
  }
  async function checkIncomingCalls() {
    if (!me || activeCallId) return;
    try {
      const res = await fetch(DB_BASE + '/connectCalls.json');
      const calls = (await res.json()) || {};
      const now = Date.now();

      Object.entries(calls).forEach(([cid, c]) => {
        if (!c || c.calleeUid !== me.uid || c.status !== 'ringing') return;
        if (now - (c.ts || 0) > 45000) return;

        activeCallId = cid;
        callRole = 'callee';
        startRingtone();

        document.getElementById('callOverlay').classList.remove('hidden');
        document.getElementById('btnAnswerCall').classList.remove('hidden');
        document.getElementById('callPeerAvatar').src = c.callerPhoto || FALLBACK_AVATAR;
        document.getElementById('callPeerName').textContent = c.callerName || 'Član kluba';
        document.getElementById('callStateText').textContent = c.mode === 'video' ? '📹 Dolazni video poziv...' : '📞 Dolazni poziv...';

        document.getElementById('btnAnswerCall').onclick = async () => {
          stopRingtone();
          document.getElementById('btnAnswerCall').classList.add('hidden');
          document.getElementById('callStateText').textContent = 'Otvaranje kamere...';
          logCall(me.uid, { uid: c.callerUid, name: c.callerName }, c.mode, 'in');

          const { rVid, lVid } = setupVideoElements();
          try {
            localStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: (c.mode === 'video') ? { facingMode: 'user' } : false
            });
            lVid.srcObject = localStream;
            await lVid.play().catch(() => {});
          } catch (e) {
            document.getElementById('callStateText').textContent = '❌ Greška kamere: ' + (e.message || 'Dozvoli pristup!');
            return;
          }

          pc = new RTCPeerConnection(RTC_CFG);
          localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

              pc.ontrack = (e) => {
      const stream = (e.streams && e.streams[0]) ? e.streams[0] : new MediaStream([e.track]);
      rVid.srcObject = stream;
      rVid.muted = false;
      rVid.play().catch(() => {});
    };

          

          const myCandidates = [];
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              myCandidates.push(e.candidate.toJSON());
              if (activeCallId) {
                fetch(DB_BASE + '/connectCalls/' + cid + '/calleeCandidates.json', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(myCandidates)
                });
              }
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(c.offer)));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          await fetch(DB_BASE + '/connectCalls/' + cid + '.json', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: 'connected',
              answer: JSON.stringify(pc.localDescription),
              calleeCandidates: myCandidates
            })
          });

          document.getElementById('callStateText').textContent = '🟢 Veza uspostavljena';
          watchCallStatus(cid);
        };
      });
    } catch (e) {}
  }

  async function endCallCleanup(deleteRemote) {
    stopRingtone();
    if (deleteRemote && activeCallId) {
      await fetch(DB_BASE + '/connectCalls/' + activeCallId + '.json', { method: 'DELETE' });
    }
    activeCallId = null;
    callRole = null;
    if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
    if (pc) { pc.close(); pc = null; }
    document.getElementById('callOverlay').classList.add('hidden');
  }

  document.addEventListener('click', function(e) {
    const aBtn = e.target.closest('#btnStartAudio');
    if (aBtn) { e.preventDefault(); startCall('audio'); return; }
    const vBtn = e.target.closest('#btnStartVideo');
    if (vBtn) { e.preventDefault(); startCall('video'); return; }
    const hBtn = e.target.closest('#btnHangupCall');
    if (hBtn) { e.preventDefault(); endCallCleanup(true); return; }
  }, true);

  const savedConnect = localStorage.getItem('nkc_connect_user');
  if (savedConnect) {
    try {
      me = JSON.parse(savedConnect);
      if (me && me.uid) initApp();
    } catch (e) {}
  }
})();
