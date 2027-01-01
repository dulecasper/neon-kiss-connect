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

    // === VIDEO I GLASOVNI POZIVI (DIREKTAN WEBRTC + FIREBASE) ===
  let rtcPc = null;
  let currentCallPeerUid = null;
   activeCallId = null;
  let callHandled = false;
  let lastSignalTs = 0;
  let processedCandidates = new Set();

      const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:' + 'stun.l.google' + '.com:19302' },
      { urls: 'stun:' + 'stun.relay.metered' + '.ca:80' },
      {
        urls: 'turn:' + 'global.relay.metered' + '.ca:80',
        username: '15652c9f940945160c95e6ad',
        credential: '30NgfoA6Msgv17wu'
      },
      {
        urls: 'turn:' + 'global.relay.metered' + '.ca:80?transport=tcp',
        username: '15652c9f940945160c95e6ad',
        credential: '30NgfoA6Msgv17wu'
      },
      {
        urls: 'turn:' + 'global.relay.metered' + '.ca:443',
        username: '15652c9f940945160c95e6ad',
        credential: '30NgfoA6Msgv17wu'
      },
      {
        urls: 'turns:' + 'global.relay.metered' + '.ca:443?transport=tcp',
        username: '15652c9f940945160c95e6ad',
        credential: '30NgfoA6Msgv17wu'
      }
    ],
    iceCandidatePoolSize: 10
  };

      function setupVideoElements() {
    const stage = document.getElementById('videoStage');
    stage.innerHTML = '';
    stage.style.cssText = 'position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;gap:8px;padding:10px 10px 95px 10px;background:#070112;pointer-events:none;';

    const hangBtn = document.getElementById('btnHangupCall');
    if (hangBtn) {
      hangBtn.style.position = 'relative';
      hangBtn.style.zIndex = '9999';
      hangBtn.style.pointerEvents = 'auto';
      if (hangBtn.parentElement) {
        hangBtn.parentElement.style.position = 'relative';
        hangBtn.parentElement.style.zIndex = '9999';
        hangBtn.parentElement.style.display = 'flex';
        hangBtn.parentElement.style.gap = '14px';
        hangBtn.parentElement.style.alignItems = 'center';
        hangBtn.parentElement.style.justifyContent = 'center';

        // Dugme za isključivanje mikrofona (Mute)
        let muteMicBtn = document.getElementById('btnToggleMic');
        if (!muteMicBtn) {
          muteMicBtn = document.createElement('button');
          muteMicBtn.id = 'btnToggleMic';
          muteMicBtn.type = 'button';
          muteMicBtn.textContent = '🎤';
          muteMicBtn.style.cssText = 'width:54px;height:54px;border-radius:50%;border:2px solid #00f0ff;background:#1a0736;color:#fff;font-size:22px;cursor:pointer;z-index:9999;pointer-events:auto;';
          muteMicBtn.onclick = (e) => {
            e.preventDefault();
            if (!localStream) return;
            const audioTrack = localStream.getAudioTracks()[0];
            if (audioTrack) {
              audioTrack.enabled = !audioTrack.enabled;
              muteMicBtn.textContent = audioTrack.enabled ? '🎤' : '🔇';
              muteMicBtn.style.background = audioTrack.enabled ? '#1a0736' : '#ef4444';
            }
          };
          hangBtn.parentElement.insertBefore(muteMicBtn, hangBtn);
        }

        // Dugme za prebacivanje zvuka (Spikerfon / Utišano)
        let spkBtn = document.getElementById('btnToggleSpeaker');
        if (!spkBtn) {
          spkBtn = document.createElement('button');
          spkBtn.id = 'btnToggleSpeaker';
          spkBtn.type = 'button';
          spkBtn.textContent = '🔊';
          spkBtn.style.cssText = 'width:54px;height:54px;border-radius:50%;border:2px solid #a855f7;background:#1a0736;color:#fff;font-size:22px;cursor:pointer;z-index:9999;pointer-events:auto;';
          spkBtn.onclick = (e) => {
            e.preventDefault();
            const rAud = document.getElementById('remoteAudio');
            if (!rAud) return;
            rAud.muted = !rAud.muted;
            spkBtn.textContent = rAud.muted ? '🔈' : '🔊';
            spkBtn.style.background = rAud.muted ? '#64748b' : '#1a0736';
          };
          hangBtn.parentElement.appendChild(spkBtn);
        }
      }
    }

    const topBox = document.createElement('div');
    topBox.style.cssText = 'flex:1;width:100%;position:relative;border-radius:18px;overflow:hidden;border:2px solid #00f0ff;background:#110424;';
    const rVid = document.createElement('video');
    rVid.id = 'remoteVideo';
    rVid.autoplay = true;
    rVid.playsInline = true;
    rVid.setAttribute('playsinline', '');
    rVid.setAttribute('autoplay', '');
    rVid.muted = true;
    rVid.style.cssText = 'width:100%;height:100%;object-fit:cover;';
    topBox.appendChild(rVid);

    const rAud = document.createElement('audio');
    rAud.id = 'remoteAudio';
    rAud.autoplay = true;
    rAud.volume = 0.65;
    topBox.appendChild(rAud);

    const botBox = document.createElement('div');
    botBox.style.cssText = 'flex:1;width:100%;position:relative;border-radius:18px;overflow:hidden;border:2px solid #ff007f;background:#1a0736;';
    const lVid = document.createElement('video');
    lVid.id = 'localVideo';
    lVid.autoplay = true;
    lVid.playsInline = true;
    lVid.setAttribute('playsinline', '');
    lVid.setAttribute('autoplay', '');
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

  async function sendCallSignal(targetUid, type, extra = {}) {
    if (!targetUid || !me) return;
    try {
      await fetch(DB_BASE + '/connectSignals/' + targetUid + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: me.uid,
          fromName: me.name || 'Član kluba',
          fromPhoto: resolvePhoto(me),
          type: type,
          ts: Date.now(),
          ...extra
        })
      });
    } catch (e) {}
  }

    function createPeerConnection(callId, role, rVid) {
    if (rtcPc) { try { rtcPc.close(); } catch (e) {} }
    processedCandidates.clear();
    rtcPc = new RTCPeerConnection(ICE_CONFIG);

    if (localStream) {
      localStream.getTracks().forEach(track => rtcPc.addTrack(track, localStream));
    }

    const remoteStream = new MediaStream();
    rVid.srcObject = remoteStream;
    let receivedTracks = 0;

    rtcPc.ontrack = (event) => {
      receivedTracks++;
      stopRingtone();
      const av = document.getElementById('callPeerAvatar');
      if (av) av.style.display = 'none';

      if (event.streams && event.streams[0]) {
        rVid.srcObject = event.streams[0];
      } else {
        remoteStream.addTrack(event.track);
      }

      const rAud = document.getElementById('remoteAudio');
      if (rAud) {
        rAud.srcObject = rVid.srcObject;
        rAud.play().catch(() => {});
      }

      rVid.muted = true;
      rVid.volume = 1.0;
      rVid.play().catch(() => {
        document.addEventListener('touchstart', () => {
          rVid.play();
          if (rAud) rAud.play();
        }, { once: true });
      });

      document.getElementById('callStateText').textContent = '🟢 Veza aktivna (' + rtcPc.iceConnectionState + ' | T:' + receivedTracks + ')';
    };

    rtcPc.onicecandidate = (event) => {
      if (event.candidate && callId) {
        fetch(DB_BASE + '/connectWebRTC/' + callId + '/' + role + 'Candidates.json', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(event.candidate.toJSON())
        }).catch(() => {});
      }
    };

    rtcPc.oniceconnectionstatechange = () => {
      if (!rtcPc) return;
      const st = rtcPc.iceConnectionState;
      document.getElementById('callStateText').textContent = '📡 Mreža: ' + st + ' | Trake: ' + receivedTracks;
      if (st === 'connected' || st === 'completed') {
        stopRingtone();
        document.getElementById('callStateText').textContent = '🟢 Povezano! (Trake: ' + receivedTracks + ')';
      } else if (st === 'failed') {
        document.getElementById('callStateText').textContent = '❌ Mreža blokirana (ICE failed)';
        try { rtcPc.restartIce(); } catch (e) {}
      }
    };

    return rtcPc;
  }

  async function syncWebRTCSignaling() {
    if (!rtcPc || !activeCallId || !currentCallPeerUid) return;
    const isCaller = activeCallId.startsWith(me.uid + '_');
    const remoteRole = isCaller ? 'callee' : 'caller';

    try {
      const res = await fetch(DB_BASE + '/connectWebRTC/' + activeCallId + '.json');
      const data = await res.json();
      if (!data) return;

      if (isCaller && data.answer && !rtcPc.currentRemoteDescription) {
        await rtcPc.setRemoteDescription(new RTCSessionDescription(data.answer));
      }

      const candObj = data[remoteRole + 'Candidates'];
      if (candObj && rtcPc.remoteDescription) {
        for (const [key, cand] of Object.entries(candObj)) {
          if (!processedCandidates.has(key) && cand) {
            processedCandidates.add(key);
            await rtcPc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        }
      }
    } catch (e) {}
  }

  setInterval(syncWebRTCSignaling, 1200);

  async function checkIncomingCalls() {
    if (!me || !me.uid) return;
    try {
      const res = await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json');
      const sig = await res.json();
      if (!sig || !sig.ts || sig.ts === lastSignalTs) return;

      if (Date.now() - sig.ts > 30000) {
        await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' });
        return;
      }

      lastSignalTs = sig.ts;

      if (sig.type === 'ring') {
        if (currentCallPeerUid) return;
        startRingtone();
        callHandled = false;
        currentCallPeerUid = sig.from;
        activeCallId = sig.callId;

        const caller = allPlayers[sig.from] || {
          uid: sig.from,
          name: sig.fromName || 'Član kluba',
          photo: sig.fromPhoto || FALLBACK_AVATAR
        };
        const isVid = (sig.mode === 'video');

        document.getElementById('callOverlay').classList.remove('hidden');
        document.getElementById('btnAnswerCall').classList.remove('hidden');
        document.getElementById('callPeerAvatar').src = caller.photo;
        document.getElementById('callPeerName').textContent = caller.name;
        document.getElementById('callStateText').textContent = isVid ? '📹 Dolazni video poziv...' : '📞 Dolazni poziv...';

        document.getElementById('btnAnswerCall').onclick = async () => {
          if (callHandled) return;
          callHandled = true;
          stopRingtone();
          document.getElementById('btnAnswerCall').classList.add('hidden');
          document.getElementById('callStateText').textContent = 'Povezivanje kamere i tona...';
          logCall(me.uid, caller, isVid ? 'video' : 'audio', 'in');

          const { rVid, lVid } = setupVideoElements();
          try {
            localStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },

              video: isVid ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 20 } } : false

            });
            lVid.srcObject = localStream;
            await lVid.play().catch(() => {});
          } catch (e) {
            document.getElementById('callStateText').textContent = '❌ Dozvoli kameru i mikrofon!';
            setTimeout(() => endCallCleanup(true), 2000);
            return;
          }

          const wRes = await fetch(DB_BASE + '/connectWebRTC/' + activeCallId + '.json');
          const wData = await wRes.json();
          if (!wData || !wData.offer) {
            endCallCleanup(true);
            return;
          }

          const pc = createPeerConnection(activeCallId, 'callee', rVid);
          await pc.setRemoteDescription(new RTCSessionDescription(wData.offer));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          await fetch(DB_BASE + '/connectWebRTC/' + activeCallId + '/answer.json', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: answer.type, sdp: answer.sdp })
          });

          syncWebRTCSignaling();
        };
      } else if (sig.type === 'hangup') {
        await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' });
        endCallCleanup(false);
      }
    } catch (e) {}
  }

  async function startCall(mode) {
    if (!activePeer || !me) return;

    currentCallPeerUid = activePeer.uid;
    activeCallId = me.uid + '_' + activePeer.uid + '_' + Date.now();
    await fetch(DB_BASE + '/connectSignals/' + me.uid + '.json', { method: 'DELETE' }).catch(() => {});

    document.getElementById('callOverlay').classList.remove('hidden');
    document.getElementById('btnAnswerCall').classList.add('hidden');
    document.getElementById('callPeerAvatar').src = activePeer.photo;
    document.getElementById('callPeerName').textContent = activePeer.name;
    document.getElementById('callStateText').textContent = 'Otvaranje kamere i mikrofona...';

    const { rVid, lVid } = setupVideoElements();
    logCall(me.uid, activePeer, mode, 'out');

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },

        video: (mode === 'video') ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 20 } } : false

      });
      lVid.srcObject = localStream;
      await lVid.play().catch(() => {});
    } catch (e) {
      document.getElementById('callStateText').textContent = '❌ Dozvoli kameru i mikrofon!';
      setTimeout(() => endCallCleanup(false), 2000);
      return;
    }

    const pc = createPeerConnection(activeCallId, 'caller', rVid);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    await fetch(DB_BASE + '/connectWebRTC/' + activeCallId + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offer: { type: offer.type, sdp: offer.sdp },
        mode: mode,
        ts: Date.now()
      })
    });

    document.getElementById('callStateText').textContent = mode === 'video' ? '📹 Zvoni kod sagovornika...' : '📞 Zvoni kod sagovornika...';
    startRingtone();

    await sendCallSignal(activePeer.uid, 'ring', { mode: mode, callId: activeCallId });
  }

  window.nkcStartCall = startCall;

  function endCallCleanup(notifyPeer = true) {
    stopRingtone();
    if (notifyPeer && currentCallPeerUid) {
      sendCallSignal(currentCallPeerUid, 'hangup');
    }
    if (activeCallId) {
      fetch(DB_BASE + '/connectWebRTC/' + activeCallId + '.json', { method: 'DELETE' }).catch(() => {});
    }
    currentCallPeerUid = null;
    activeCallId = null;
    callHandled = false;
    processedCandidates.clear();
    if (rtcPc) { try { rtcPc.close(); } catch (e) {} rtcPc = null; }
    if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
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
