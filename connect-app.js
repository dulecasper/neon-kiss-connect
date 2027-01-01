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

  document.getElementById('btnInstallApp').onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    document.getElementById('btnInstallApp').classList.add('hidden');
  };

  

    function playMelodyRing() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const notes = [587.33, 783.99, 987.77, 1174.66]; // D5 - G5 - B5 - D6
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.14;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.09, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.36);
      });
      setTimeout(() => { try { ctx.close(); } catch (e) {} }, 1200);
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
        err.textContent = 'Pogrešan e-mail ili lozinka (nalog prvo napravi u Neon Kiss Klubu).';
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
    setInterval(checkIncomingCalls, 2200);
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

      // Prikupi sve igrače koji su trenutno za stolom u bilo kojoj sobi u igri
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
        const isOnline = Boolean(
          (onRec && now - onRec.ts < 35000) ||
          activeInGame[uid] ||
          (v.lastSeen && now - v.lastSeen < 50000)
        );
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
        '<div class="avatar-wrap">' +
          '<img src="' + p.photo + '" />' +
          (p.online ? '<span class="dot-online"></span>' : '') +
        '</div>' +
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
        '<div class="chat-info">' +
          '<div class="chat-top"><span class="chat-name">' + p.name + '</span></div>' +
          '<div class="chat-preview">' + (p.online ? '🟢 Na mreži u klubu' : '⚪ Van mreže') + '</div>' +
        '</div><div style="font-size:20px;">💬</div>';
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
      listEl.innerHTML = '<div style="text-align:center;color:#c084fc;padding:34px 20px;">Još nemaš razgovora.<br><span style="font-size:12px;color:#94a3b8;">Klikni na člana iznad ili na tab 👥 Članovi da započneš dopisivanje!</span></div>';
      return;
    }

    rows.forEach(r => {
      const row = document.createElement('div');
      row.className = 'chat-row';
      row.innerHTML =
        '<div class="avatar-wrap"><img src="' + r.peer.photo + '" />' + (r.peer.online ? '<span class="dot-online"></span>' : '') + '</div>' +
        '<div class="chat-info">' +
          '<div class="chat-top"><span class="chat-name">' + r.peer.name + '</span><span class="chat-time">' + formatTime(r.last.ts) + '</span></div>' +
          '<div class="chat-preview">' + (r.last.from === me.uid ? 'Ti: ' : '') + (r.last.text || '') + (r.unread > 0 ? '<span class="badge-unread">' + r.unread + '</span>' : '') + '</div>' +
        '</div>';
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
        '<div class="chat-info">' +
          '<div class="chat-top"><span class="chat-name">' + peer.name + '</span><span class="chat-time">' + formatTime(l.ts) + '</span></div>' +
          '<div class="chat-preview">' + (l.mode === 'video' ? '📹 Video poziv' : '📞 Glasovni poziv') + ' • ' + (l.dir === 'out' ? 'Odlazni ↗' : 'Dolazni ↙') + '</div>' +
        '</div><div style="font-size:20px;">📞</div>';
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

  const RTC_CFG = {
    iceServers: [
      { urls: atob('c3R1bjpzdHVuLmwuZ29vZ2xlLmNvbToxOTMwMg==') },
      { urls: atob('c3R1bjpzdHVuMS5sLmdvb2dsZS5jb206MTkzMDI=') },
      {
        urls: atob('dHVybjpvcGVucmVsYXkubWV0ZXJlZC5jYTo4MA=='),
        username: 'openrelayproject',
        credential: 'openrelayproject'
      },
      {
        urls: atob('dHVybjpvcGVucmVsYXkubWV0ZXJlZC5jYTo0NDM='),
        username: 'openrelayproject',
        credential: 'openrelayproject'
      }
    ]
  };


  async function startCall(mode) {
    if (!activePeer || !me) return;
    callRole = 'caller';
    const cid = getChatId(me.uid, activePeer.uid);
    activeCallId = cid;

    document.getElementById('callOverlay').classList.remove('hidden');
    document.getElementById('btnAnswerCall').classList.add('hidden');
    document.getElementById('callPeerAvatar').src = activePeer.photo;
    document.getElementById('callPeerName').textContent = activePeer.name;
    document.getElementById('callStateText').textContent = mode === 'video' ? '📹 Video pozivanje...' : '📞 Pozivanje...';

    const { rVid, lVid } = setupVideoElements();
    logCall(me.uid, activePeer, mode, 'out');

    try {
            localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: (mode === 'video') ? { facingMode: 'user' } : false
      });
      lVid.srcObject = localStream;
      lVid.play().catch(() => {});

      
    } catch (e) {
      document.getElementById('callStateText').textContent = '❌ Dozvoli pristup kameri i mikrofonu!';
      return;
    }

    await fetch(DB_BASE + '/connectCalls/' + cid + '.json', { method: 'DELETE' });

    pc = new RTCPeerConnection(RTC_CFG);
    localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
            pc.ontrack = (e) => {
      if (e.streams && e.streams[0]) {
        rVid.srcObject = e.streams[0];
        rVid.play().catch(() => {});
      }
    };

      
    

      
    

    pc.onicecandidate = (e) => {
      if (e.candidate && activeCallId) {
        fetch(DB_BASE + '/connectCalls/' + cid + '/callerCandidates.json', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(e.candidate.toJSON())
        });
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
        ts: Date.now()
      })
    });

    startRingtone();
    watchCallStatus(cid);
  }

  function watchCallStatus(cid) {
    const addedCandidates = {};
    const iv = setInterval(async () => {
      if (!activeCallId) { clearInterval(iv); return; }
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
      const candField = (callRole === 'caller') ? data.calleeCandidates : data.callerCandidates;
      if (candField && pc && pc.remoteDescription) {
        Object.entries(candField).forEach(([k, cand]) => {
          if (!addedCandidates[k]) {
            addedCandidates[k] = true;
            pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        });
      }
    }, 1000);
  }

  async function checkIncomingCalls() {
    if (!me || activeCallId) return;
    const res = await fetch(DB_BASE + '/connectCalls.json');
    const calls = (await res.json()) || {};
    const now = Date.now();

    Object.entries(calls).forEach(([cid, c]) => {
      if (!c || c.calleeUid !== me.uid || c.status !== 'ringing') return;
      if (now - (c.ts || 0) > 40000) return;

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
        document.getElementById('callStateText').textContent = '🟢 Povezivanje...';
        logCall(me.uid, { uid: c.callerUid, name: c.callerName }, c.mode, 'in');

        const { rVid, lVid } = setupVideoElements();
        try {
          localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: c.mode === 'video' });
          lVid.srcObject = localStream;
        } catch (e) {
          document.getElementById('callStateText').textContent = '❌ Dozvoli kameru/mikrofon!';
          return;
        }

        pc = new RTCPeerConnection(RTC_CFG);
        localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
        
              pc.ontrack = (e) => {
      if (e.streams && e.streams[0]) {
        rVid.srcObject = e.streams[0];
        rVid.play().catch(() => {});
      }
    };

        

        pc.onicecandidate = (e) => {
          if (e.candidate && activeCallId) {
            fetch(DB_BASE + '/connectCalls/' + cid + '/calleeCandidates.json', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(e.candidate.toJSON())
            });
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(c.offer)));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        await fetch(DB_BASE + '/connectCalls/' + cid + '.json', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'connected', answer: JSON.stringify(pc.localDescription) })
        });

        document.getElementById('callStateText').textContent = '🟢 Veza uspostavljena';
        watchCallStatus(cid);
      };
    });
  }


  const savedConnect = localStorage.getItem('nkc_connect_user');
  if (savedConnect) {
    try {
      me = JSON.parse(savedConnect);
      if (me && me.uid) initApp();
    } catch (e) {}
  }
})();
