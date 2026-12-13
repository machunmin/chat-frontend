(() => {
  "use strict";

  const EMOJIS = [
    "😀", "😂", "🥰", "😎", "🤔", "😭", "😡", "🥳",
    "👍", "👎", "👏", "🙏", "🔥", "🎉", "❤️", "💔",
    "✨", "💯", "🚀", "👀", "🤝", "☕", "🍻", "🎈"
  ];

  const state = {
    token: localStorage.getItem("edgechat_token") || "",
    user: null,
    authMode: "login",
    activeTab: "chats",

    conversations: [],
    friends: [],
    friendRequests: [],
    groups: [],

    activeRoom: null,
    messages: [],
    hasMoreHistory: true,
    loadingHistory: false,
    onlineUsers: [],
    groupMembers: [],
    peerReadId: 0,

    replyTo: null,
    pendingMentions: new Map(),

    inboxWs: null,
    inboxPingTimer: null,
    inboxReconnectTimer: null,
    inboxRetry: 0,

    roomWs: null,
    roomPingTimer: null,
    roomReconnectTimer: null,
    roomRetry: 0,
    typingTimer: null,
    lastTypingSent: 0,
  };

  const voiceState = {
    recorder: null,
    stream: null,
    chunks: [],
    timer: null,
    seconds: 0,
    cancelled: false,
  };

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // 工具函数
  // =========================================================================
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function makeDmRoomId(uidA, uidB) {
    return `dm_${[uidA, uidB].sort().join("_")}`;
  }

  function makeGroupRoomId(groupId) {
    return `group_${groupId}`;
  }

  function formatTime(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    const now = new Date();
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    if (d.toDateString() === now.toDateString()) return hm;
    return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
  }

  function showToast(msg, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    $("toast-container").appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function playNotifyBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch {
      // ignore
    }
  }

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (state.token) {
      headers["Authorization"] = `Bearer ${state.token}`;
    }
    if (options.body && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && state.token) {
        logout();
      }
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  // =========================================================================
  // 认证模块
  // =========================================================================
  function initAuthEvents() {
    document.querySelectorAll(".auth-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.authMode = btn.dataset.authTab;
        document.querySelectorAll(".auth-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        $("nickname-group").classList.toggle("hidden", state.authMode === "login");
        $("auth-submit-btn").textContent = state.authMode === "login" ? "立即登录" : "注册并登录";
        $("auth-error").classList.add("hidden");
      });
    });

    $("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("auth-username").value.trim();
      const nickname = $("auth-nickname").value.trim();
      const password = $("auth-password").value;
      const errBox = $("auth-error");
      errBox.classList.add("hidden");

      try {
        $("auth-submit-btn").disabled = true;
        const endpoint = state.authMode === "login" ? "/api/auth/login" : "/api/auth/register";
        const payload = state.authMode === "login" ? { username, password } : { username, nickname, password };
        const data = await api(endpoint, { method: "POST", body: payload });

        state.token = data.token;
        state.user = data.user;
        localStorage.setItem("edgechat_token", data.token);
        enterApp();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      } finally {
        $("auth-submit-btn").disabled = false;
      }
    });

    $("logout-btn").addEventListener("click", logout);
  }

  function logout() {
    stopVoiceRecording(true);
    state.token = "";
    state.user = null;
    state.activeRoom = null;
    localStorage.removeItem("edgechat_token");
    closeAllSockets();
    $("app-screen").classList.remove("mobile-chat-open");
    $("app-screen").classList.add("hidden");
    $("auth-screen").classList.remove("hidden");
  }

  function closeAllSockets() {
    clearInterval(state.inboxPingTimer);
    clearTimeout(state.inboxReconnectTimer);
    clearInterval(state.roomPingTimer);
    clearTimeout(state.roomReconnectTimer);
    if (state.inboxWs) {
      state.inboxWs.onclose = null;
      state.inboxWs.close();
      state.inboxWs = null;
    }
    if (state.roomWs) {
      state.roomWs.onclose = null;
      state.roomWs.close();
      state.roomWs = null;
    }
  }

  function closeActiveRoom() {
    stopVoiceRecording(true);
    clearInterval(state.roomPingTimer);
    clearTimeout(state.roomReconnectTimer);
    if (state.roomWs) {
      state.roomWs.onclose = null;
      state.roomWs.close();
      state.roomWs = null;
    }
    state.activeRoom = null;
    $("info-drawer").classList.add("hidden");
    $("chat-view").classList.add("hidden");
    $("empty-state").classList.remove("hidden");
    $("app-screen").classList.remove("mobile-chat-open");
  }

  async function enterApp() {
    $("auth-screen").classList.add("hidden");
    $("app-screen").classList.remove("hidden");

    $("my-avatar").textContent = state.user.nickname[0]?.toUpperCase() || "U";
    $("my-avatar").style.backgroundColor = state.user.avatarColor;
    $("my-nickname").textContent = state.user.nickname;
    $("my-username").textContent = `@${state.user.username}`;

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    connectInboxWs();
    await Promise.all([loadFriends(), loadGroups()]);
    renderSidebar();
  }

  // =========================================================================
  // 全局个人信箱 WebSocket
  // =========================================================================
  function connectInboxWs() {
    if (!state.token) return;
    clearTimeout(state.inboxReconnectTimer);
    clearInterval(state.inboxPingTimer);

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws/inbox?token=${encodeURIComponent(state.token)}`);
    state.inboxWs = ws;

    ws.onopen = () => {
      state.inboxRetry = 0;
      $("inbox-status").className = "status-dot online";
      state.inboxPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: "ping" }));
      }, 30000);
    };

    ws.onmessage = (e) => {
      const pkt = JSON.parse(e.data);
      switch (pkt.event) {
        case "inbox_init":
          state.conversations = pkt.conversations || [];
          renderSidebar();
          break;

        case "conversation_update": {
          const conv = pkt.data;
          const idx = state.conversations.findIndex((c) => c.room_id === conv.room_id);
          if (idx >= 0) state.conversations.splice(idx, 1);
          state.conversations.unshift(conv);

          if (state.activeRoom && state.activeRoom.roomId === conv.room_id) {
            markRoomRead(conv.room_id);
            conv.unread_count = 0;
            conv.mention_count = 0;
          } else if (pkt.playSound) {
            playNotifyBeep();
            if (pkt.isMentioned) {
              showToast(`${pkt.senderName} 在「${conv.display_name}」@了你`, "info");
            }
            if (document.hidden && Notification.permission === "granted") {
              new Notification(`${conv.display_name}`, {
                body: `${pkt.senderName}: ${conv.last_msg}`,
              });
            }
          }
          renderSidebar();
          break;
        }

        case "conversation_removed": {
          state.conversations = state.conversations.filter((c) => c.room_id !== pkt.roomId);
          if (state.activeRoom && state.activeRoom.roomId === pkt.roomId) {
            showToast("会话已结束（对方已解除好友或已离开群聊）", "info");
            closeActiveRoom();
          }
          renderSidebar();
          break;
        }

        case "unread_cleared": {
          const c = state.conversations.find((x) => x.room_id === pkt.roomId);
          if (c) {
            c.unread_count = 0;
            c.mention_count = 0;
            renderSidebar();
          }
          break;
        }

        case "friend_request":
          showToast(`${pkt.from} 请求添加你为好友`, "info");
          loadFriends();
          break;

        case "friend_accepted":
          showToast(`${pkt.by} 已通过你的好友申请`, "success");
          loadFriends();
          break;

        case "friend_refresh":
          loadFriends();
          break;

        case "group_refresh":
          loadGroups();
          break;
      }
    };

    ws.onclose = () => {
      clearInterval(state.inboxPingTimer);
      $("inbox-status").className = "status-dot offline";
      if (!state.token) return;
      const delay = Math.min(1000 * Math.pow(2, state.inboxRetry++), 30000);
      state.inboxReconnectTimer = setTimeout(connectInboxWs, delay);
    };
  }

  function markRoomRead(roomId) {
    if (state.inboxWs && state.inboxWs.readyState === WebSocket.OPEN) {
      state.inboxWs.send(JSON.stringify({ event: "mark_read", roomId }));
    }
    const conv = state.conversations.find((c) => c.room_id === roomId);
    if (conv) {
      conv.unread_count = 0;
      conv.mention_count = 0;
      renderSidebar();
    }
  }

  // =========================================================================
  // 数据加载与侧边栏渲染
  // =========================================================================
  async function loadFriends() {
    try {
      const data = await api("/api/friends");
      state.friends = data.friends || [];
      state.friendRequests = data.requests || [];
      renderSidebar();
    } catch {
      // ignore
    }
  }

  async function loadGroups() {
    try {
      const data = await api("/api/groups");
      state.groups = data.groups || [];
      renderSidebar();
    } catch {
      // ignore
    }
  }

  function renderSidebar() {
    const totalUnread = state.conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);
    const unreadBadge = $("total-unread-badge");
    unreadBadge.textContent = totalUnread > 99 ? "99+" : totalUnread;
    unreadBadge.classList.toggle("hidden", totalUnread === 0);

    const reqBadge = $("friend-req-badge");
    reqBadge.textContent = state.friendRequests.length;
    reqBadge.classList.toggle("hidden", state.friendRequests.length === 0);

    const keyword = $("sidebar-search").value.trim().toLowerCase();
    const listEl = $("sidebar-list");
    listEl.innerHTML = "";

    if (state.activeTab === "chats") {
      const filtered = state.conversations.filter((c) =>
        c.display_name.toLowerCase().includes(keyword)
      );
      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="list-section-title">暂无会话，去好友或群聊tab发起对话</div>`;
        return;
      }
      filtered.forEach((c) => {
        const div = document.createElement("div");
        const isActive = state.activeRoom?.roomId === c.room_id;
        div.className = `list-item ${isActive ? "active" : ""}`;
        const mentionHtml = c.mention_count > 0 ? `<span class="item-mention">[有人@你]</span>` : "";
        const badgeHtml = c.unread_count > 0 ? `<span class="badge">${c.unread_count}</span>` : "";
        const prefix = c.room_type === "group" ? "#" : (c.display_name[0]?.toUpperCase() || "U");

        div.innerHTML = `
          <div class="avatar" style="background:${escapeHtml(c.avatar_color)}">${escapeHtml(prefix)}</div>
          <div class="item-body">
            <div class="item-top">
              <span class="item-name">${escapeHtml(c.display_name)}</span>
              <span class="item-time">${formatTime(c.last_time)}</span>
            </div>
            <div class="item-bottom">
              <span class="item-preview">${mentionHtml}${c.last_sender ? escapeHtml(c.last_sender) + ": " : ""}${escapeHtml(c.last_msg)}</span>
              ${badgeHtml}
            </div>
          </div>
        `;
        div.addEventListener("click", () => {
          const grp = c.room_type === "group" ? state.groups.find((g) => g.id === c.target_id) : null;
          openRoom({
            type: c.room_type,
            targetId: c.target_id,
            name: grp ? grp.name : c.display_name,
            avatarColor: c.avatar_color,
            notice: grp?.notice || "",
            inviteCode: grp?.inviteCode || "",
          });
        });
        listEl.appendChild(div);
      });
      return;
    }

    if (state.activeTab === "friends") {
      if (state.friendRequests.length > 0) {
        const title = document.createElement("div");
        title.className = "list-section-title";
        title.textContent = `新的好友申请 (${state.friendRequests.length})`;
        listEl.appendChild(title);

        state.friendRequests.forEach((req) => {
          const div = document.createElement("div");
          div.className = "list-item";
          div.innerHTML = `
            <div class="avatar" style="background:${escapeHtml(req.avatarColor)}">${escapeHtml(req.nickname[0]?.toUpperCase())}</div>
            <div class="item-body">
              <div class="item-name">${escapeHtml(req.nickname)}</div>
              <div class="item-preview">@${escapeHtml(req.username)}</div>
            </div>
            <div class="item-actions">
              <button class="btn-primary accept-btn" style="padding:4px 8px;font-size:12px;">同意</button>
              <button class="btn-secondary reject-btn" style="padding:4px 8px;font-size:12px;">拒绝</button>
            </div>
          `;
          div.querySelector(".accept-btn").onclick = (e) => {
            e.stopPropagation();
            respondFriend(req.uid, "accept");
          };
          div.querySelector(".reject-btn").onclick = (e) => {
            e.stopPropagation();
            respondFriend(req.uid, "reject");
          };
          listEl.appendChild(div);
        });
      }

      const fTitle = document.createElement("div");
      fTitle.className = "list-section-title";
      fTitle.textContent = `我的好友 (${state.friends.length})`;
      listEl.appendChild(fTitle);

      state.friends
        .filter((f) => f.nickname.toLowerCase().includes(keyword) || f.username.toLowerCase().includes(keyword))
        .forEach((f) => {
          const roomId = makeDmRoomId(state.user.uid, f.uid);
          const div = document.createElement("div");
          div.className = `list-item ${state.activeRoom?.roomId === roomId ? "active" : ""}`;
          div.innerHTML = `
            <div class="avatar" style="background:${escapeHtml(f.avatarColor)}">${escapeHtml(f.nickname[0]?.toUpperCase())}</div>
            <div class="item-body">
              <div class="item-name">${escapeHtml(f.nickname)}</div>
              <div class="item-preview">@${escapeHtml(f.username)}</div>
            </div>
          `;
          div.addEventListener("click", () => {
            openRoom({
              type: "dm",
              targetId: f.uid,
              name: f.nickname,
              avatarColor: f.avatarColor,
            });
          });
          listEl.appendChild(div);
        });
      return;
    }

    if (state.activeTab === "groups") {
      const gTitle = document.createElement("div");
      gTitle.className = "list-section-title";
      gTitle.textContent = `我加入的群聊 (${state.groups.length})`;
      listEl.appendChild(gTitle);

      state.groups
        .filter((g) => g.name.toLowerCase().includes(keyword))
        .forEach((g) => {
          const roomId = makeGroupRoomId(g.id);
          const div = document.createElement("div");
          div.className = `list-item ${state.activeRoom?.roomId === roomId ? "active" : ""}`;
          div.innerHTML = `
            <div class="avatar" style="background:#3BA55C">#</div>
            <div class="item-body">
              <div class="item-name">${escapeHtml(g.name)}</div>
              <div class="item-preview">${g.memberCount} 人 · 邀请码 ${escapeHtml(g.inviteCode)}</div>
            </div>
          `;
          div.addEventListener("click", () => {
            openRoom({
              type: "group",
              targetId: g.id,
              name: g.name,
              avatarColor: "#3BA55C",
              notice: g.notice,
              inviteCode: g.inviteCode,
            });
          });
          listEl.appendChild(div);
        });
    }
  }

  async function respondFriend(requesterId, action) {
    try {
      await api("/api/friends/respond", { method: "POST", body: { requesterId, action } });
      showToast(action === "accept" ? "已添加好友" : "已拒绝申请", "success");
      await loadFriends();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // =========================================================================
  // 打开聊天房间与 Room WebSocket
  // =========================================================================
  async function openRoom({ type, targetId, name, avatarColor, notice = "", inviteCode = "" }) {
    stopVoiceRecording(true);
    const roomId = type === "dm" ? makeDmRoomId(state.user.uid, targetId) : makeGroupRoomId(targetId);

    state.activeRoom = { roomId, type, targetId, name, avatarColor, notice, inviteCode };
    state.messages = [];
    state.hasMoreHistory = true;
    state.onlineUsers = [];
    state.groupMembers = [];
    state.peerReadId = 0;
    state.roomRetry = 0;
    clearReply();
    $("info-drawer").classList.add("hidden");

    $("empty-state").classList.add("hidden");
    $("chat-view").classList.remove("hidden");
    $("app-screen").classList.add("mobile-chat-open");

    $("room-avatar").textContent = type === "group" ? "#" : (name[0]?.toUpperCase() || "U");
    $("room-avatar").style.backgroundColor = avatarColor || "#5865F2";
    $("room-title").textContent = name;
    $("room-subtitle").textContent = "正在连接...";
    $("mention-btn").classList.toggle("hidden", type !== "group");

    if (type === "group" && notice) {
      $("group-notice-bar").classList.remove("hidden");
      $("group-notice-text").textContent = notice;
    } else {
      $("group-notice-bar").classList.add("hidden");
    }

    $("messages-list").innerHTML = "";
    $("load-more-btn").classList.add("hidden");

    markRoomRead(roomId);
    renderSidebar();
    connectRoomWs();

    if (type === "group") {
      loadGroupMembers(targetId);
    }
  }

  async function loadGroupMembers(groupId) {
    try {
      const data = await api(`/api/groups/${encodeURIComponent(groupId)}/members`);
      state.groupMembers = data.members || [];
      if (!$("info-drawer").classList.contains("hidden")) {
        renderDrawer();
      }
    } catch {
      // ignore
    }
  }

  function connectRoomWs() {
    if (!state.activeRoom || !state.token) return;
    clearTimeout(state.roomReconnectTimer);
    clearInterval(state.roomPingTimer);
    if (state.roomWs) {
      state.roomWs.onclose = null;
      state.roomWs.close();
    }

    const { type, targetId, roomId } = state.activeRoom;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/ws/room?token=${encodeURIComponent(state.token)}&type=${type}&target=${encodeURIComponent(targetId)}`;

    const ws = new WebSocket(url);
    state.roomWs = ws;

    ws.onopen = () => {
      state.roomRetry = 0;
      state.roomPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: "ping" }));
      }, 30000);
    };

    ws.onmessage = (e) => {
      const pkt = JSON.parse(e.data);
      if (!state.activeRoom || state.activeRoom.roomId !== roomId) return;

      switch (pkt.event) {
        case "history": {
          state.messages = pkt.data || [];
          state.hasMoreHistory =
            typeof pkt.hasMore === "boolean" ? pkt.hasMore : state.messages.length >= 40;
          $("load-more-btn").classList.toggle("hidden", !state.hasMoreHistory);

          if (pkt.readCursors && state.activeRoom.type === "dm") {
            const peer = pkt.readCursors.find((c) => c.uid === state.activeRoom.targetId);
            if (peer) state.peerReadId = peer.last_read_id;
          }

          renderMessages(true);
          if (state.messages.length > 0) {
            sendReadReceipt(state.messages[state.messages.length - 1].id);
          }
          break;
        }

        case "message": {
          const msg = pkt.data;
          if (!state.messages.some((m) => m.id === msg.id)) {
            state.messages.push(msg);
          }
          const container = $("messages-container");
          const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 120;
          renderMessages(nearBottom || msg.uid === state.user.uid);
          if (!nearBottom && msg.uid !== state.user.uid) {
            $("scroll-bottom-btn").classList.remove("hidden");
          }
          if (msg.uid !== state.user.uid) {
            sendReadReceipt(msg.id);
          }
          break;
        }

        case "recalled": {
          const target = state.messages.find((m) => m.id === pkt.msgId);
          if (target) {
            target.is_recalled = 1;
            target.content = "";
            renderMessages(false);
          }
          break;
        }

        case "presence": {
          state.onlineUsers = pkt.users || [];
          updateRoomSubtitle();
          break;
        }

        case "typing": {
          $("room-subtitle").textContent = `${pkt.nickname} 正在输入...`;
          clearTimeout(state.typingTimer);
          state.typingTimer = setTimeout(updateRoomSubtitle, 2200);
          break;
        }

        case "read_receipt": {
          if (state.activeRoom.type === "dm" && pkt.uid === state.activeRoom.targetId) {
            state.peerReadId = Math.max(state.peerReadId, pkt.lastReadId);
            renderMessages(false);
          }
          break;
        }

        case "kicked": {
          showToast("你已被移出该群聊", "error");
          state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
          closeActiveRoom();
          loadGroups();
          break;
        }

        case "error": {
          showToast(pkt.message, "error");
          break;
        }
      }
    };

    ws.onclose = async () => {
      clearInterval(state.roomPingTimer);
      if (!state.activeRoom || state.activeRoom.roomId !== roomId || !state.token) return;

      // 先探测是否因已删好友/被踢出群(403)导致连接被拒，避免死循环重连
      try {
        const probeRes = await fetch(
          `/api/rooms/${encodeURIComponent(roomId)}/history?beforeId=1`,
          { headers: { Authorization: `Bearer ${state.token}` } }
        );
        if (!state.activeRoom || state.activeRoom.roomId !== roomId || !state.token) return;

        if (probeRes.status === 401) {
          logout();
          return;
        }
        if (probeRes.status === 403 || probeRes.status === 404) {
          const errData = await probeRes.json().catch(() => ({}));
          showToast(errData.error || "对方已不是你的好友或你已不在该群", "error");
          state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
          fetch(`/api/conversations/${encodeURIComponent(roomId)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${state.token}` },
          }).catch(() => {});
          closeActiveRoom();
          renderSidebar();
          return;
        }
      } catch {
        // 断网情况走下方自动重连
      }

      if (!state.activeRoom || state.activeRoom.roomId !== roomId || !state.token) return;
      $("room-subtitle").textContent = "连接断开，重连中...";
      const delay = Math.min(1000 * Math.pow(2, state.roomRetry++), 30000);
      state.roomReconnectTimer = setTimeout(connectRoomWs, delay);
    };
  }

  function updateRoomSubtitle() {
    if (!state.activeRoom) return;
    if (state.activeRoom.type === "dm") {
      const peerOnline = state.onlineUsers.some((u) => u.uid === state.activeRoom.targetId);
      $("room-subtitle").textContent = peerOnline ? "🟢 对方在线" : "⚪ 离线（消息将保留至对方上线）";
    } else {
      $("room-subtitle").textContent = `当前房间在线 ${state.onlineUsers.length} 人`;
    }
  }

  function sendReadReceipt(lastReadId) {
    if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN && lastReadId > 0) {
      state.roomWs.send(JSON.stringify({ event: "read", lastReadId }));
    }
  }

  // =========================================================================
  // 渲染消息列表 & 历史消息分页加载
  // =========================================================================
  async function loadMoreHistory() {
    if (!state.activeRoom || state.loadingHistory || !state.hasMoreHistory || state.messages.length === 0) return;
    state.loadingHistory = true;
    const oldestId = state.messages[0].id;
    const container = $("messages-container");
    const prevHeight = container.scrollHeight;

    try {
      const data = await api(`/api/rooms/${encodeURIComponent(state.activeRoom.roomId)}/history?beforeId=${oldestId}`);
      const older = data.messages || [];
      if (older.length < 30) {
        state.hasMoreHistory = false;
        $("load-more-btn").classList.add("hidden");
      }
      if (older.length > 0) {
        state.messages = [...older, ...state.messages];
        renderMessages(false);
        container.scrollTop = container.scrollHeight - prevHeight;
      }
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      state.loadingHistory = false;
    }
  }

  function formatRichText(text) {
    let html = escapeHtml(text);
    html = html.replace(/@([^\s@]+)/g, `<span class="mention-tag">@$1</span>`);
    html = html.replace(
      /(https?:\/\/[^\s<]+)/g,
      `<a href="$1" target="_blank" rel="noopener noreferrer" style="color:#00d2ff;text-decoration:underline;">$1</a>`
    );
    return html;
  }

  function renderMessages(scrollToBottom) {
    const list = $("messages-list");
    list.innerHTML = "";

    let myLastMsgId = 0;
    for (let i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i].uid === state.user.uid && !state.messages[i].is_recalled) {
        myLastMsgId = state.messages[i].id;
        break;
      }
    }

    state.messages.forEach((msg) => {
      if (msg.msg_type === "system") {
        const sys = document.createElement("div");
        sys.className = "msg-system";
        sys.textContent = msg.content;
        list.appendChild(sys);
        return;
      }

      const isMine = msg.uid === state.user.uid;
      const row = document.createElement("div");
      row.className = `msg-row ${isMine ? "mine" : ""}`;
      row.dataset.msgId = msg.id;

      let bubbleContent = "";
      if (msg.is_recalled) {
        bubbleContent = `<div class="msg-bubble recalled">${escapeHtml(msg.nickname)} 撤回了一条消息</div>`;
      } else {
        const quoteHtml = msg.reply_to_id
          ? `<div class="msg-quote" data-jump="${msg.reply_to_id}">回复 ${escapeHtml(msg.reply_to_name)}: ${escapeHtml(msg.reply_to_preview)}</div>`
          : "";

        const isImg = msg.msg_type === "image" || (msg.msg_type === "text" && String(msg.content).startsWith("data:image/"));
        const isAud = msg.msg_type === "audio" || (msg.msg_type === "text" && String(msg.content).startsWith("data:audio/"));

        let bodyHtml = "";
        if (isImg) {
          bodyHtml = `<img class="msg-image" src="${escapeHtml(msg.content)}" alt="图片" />`;
        } else if (isAud) {
          bodyHtml = `
            <div class="msg-audio-wrap">
              <div class="msg-audio-meta">🎙️ 语音消息 ${msg.file_name ? `(${escapeHtml(msg.file_name)})` : ""}</div>
              <audio class="msg-audio" controls preload="metadata" src="${escapeHtml(msg.content)}"></audio>
            </div>
          `;
        } else if (msg.msg_type === "file") {
          bodyHtml = `<a class="msg-file-link" href="${escapeHtml(msg.content)}" target="_blank" download="${escapeHtml(msg.file_name)}">📄 ${escapeHtml(msg.file_name || "下载文件")}</a>`;
        } else {
          bodyHtml = `<div>${formatRichText(msg.content)}</div>`;
        }

        const canRecall = isMine && Date.now() - msg.created_at <= 120_000;
        const myGroupMember =
          state.activeRoom?.type === "group"
            ? state.groupMembers.find((m) => m.uid === state.user.uid)
            : null;
        const isGroupAdmin = myGroupMember && (myGroupMember.role === "owner" || myGroupMember.role === "admin");

        const actionsHtml = `
          <div class="msg-actions">
            <button class="msg-action-btn reply-btn" title="回复">↩️</button>
            ${canRecall || isGroupAdmin ? `<button class="msg-action-btn recall-btn" title="撤回">🗑️</button>` : ""}
          </div>
        `;

        bubbleContent = `
          <div class="msg-bubble-wrap">
            <div class="msg-bubble">${quoteHtml}${bodyHtml}</div>
            ${actionsHtml}
          </div>
        `;
      }

      const readReceiptHtml =
        state.activeRoom?.type === "dm" && isMine && msg.id === myLastMsgId
          ? `<div class="msg-read-status">${state.peerReadId >= msg.id ? "✓✓ 对方已读" : "✓ 已送达"}</div>`
          : "";

      row.innerHTML = `
        <div class="avatar" style="background:${escapeHtml(msg.avatar_color)}">${escapeHtml(msg.nickname[0]?.toUpperCase() || "U")}</div>
        <div class="msg-content-wrap">
          <div class="msg-meta">
            <span class="msg-author">${escapeHtml(msg.nickname)}</span>
            <span class="msg-time">${formatTime(msg.created_at)}</span>
          </div>
          ${bubbleContent}
          ${readReceiptHtml}
        </div>
      `;

      const img = row.querySelector(".msg-image");
      if (img) {
        img.onclick = () => {
          $("lightbox-img").src = img.src;
          $("image-modal").classList.remove("hidden");
        };
      }

      const replyBtn = row.querySelector(".reply-btn");
      if (replyBtn) {
        replyBtn.onclick = () => {
          const preview =
            msg.msg_type === "image"
              ? "[图片]"
              : msg.msg_type === "audio"
                ? "[语音]"
                : msg.msg_type === "file"
                  ? `[文件] ${msg.file_name}`
                  : msg.content.slice(0, 40);
          state.replyTo = { id: msg.id, nickname: msg.nickname, preview };
          $("reply-target-name").textContent = msg.nickname;
          $("reply-target-preview").textContent = preview;
          $("reply-bar").classList.remove("hidden");
          $("msg-input").focus();
        };
      }

      const recallBtn = row.querySelector(".recall-btn");
      if (recallBtn) {
        recallBtn.onclick = () => {
          if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
            state.roomWs.send(JSON.stringify({ event: "recall", msgId: msg.id }));
          }
        };
      }

      const quoteEl = row.querySelector(".msg-quote");
      if (quoteEl) {
        quoteEl.onclick = () => {
          const targetEl = list.querySelector(`[data-msg-id="${quoteEl.dataset.jump}"]`);
          if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        };
      }

      list.appendChild(row);
    });

    if (scrollToBottom) {
      const container = $("messages-container");
      container.scrollTop = container.scrollHeight;
      $("scroll-bottom-btn").classList.add("hidden");
    }
  }

  // =========================================================================
  // 消息发送、压缩图片、语音录制、Emoji 与 @提及
  // =========================================================================
  function clearReply() {
    state.replyTo = null;
    $("reply-bar").classList.add("hidden");
  }

  function sendChatMessage(msgType = "text", content = "", fileName = "") {
    try {
      if (!state.roomWs || state.roomWs.readyState !== WebSocket.OPEN) {
        showToast("连接尚未就绪，请稍候", "error");
        return;
      }
      const text = msgType === "text" ? $("msg-input").value.trim() : content;
      if (!text) return;

      const mentions = [];
      if (state.activeRoom?.type === "group") {
        if (text.includes("@所有人")) mentions.push("all");
        state.pendingMentions.forEach((uid, nick) => {
          if (text.includes(`@${nick}`)) mentions.push(uid);
        });
      }

      const clientMsgId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

      state.roomWs.send(
        JSON.stringify({
          event: "send",
          clientMsgId,
          msgType,
          content: text,
          fileName,
          replyToId: state.replyTo?.id || null,
          mentions,
        })
      );

      if (msgType === "text") {
        $("msg-input").value = "";
        $("msg-input").style.height = "auto";
        state.pendingMentions.clear();
      }
      clearReply();
    } catch (err) {
      showToast("发送出错: " + (err && err.message ? err.message : err), "error");
    }
  }

  async function uploadAndSendFile(file) {
    if (!file.type.startsWith("image/")) {
      showToast("当前未开通外部网盘，仅支持发送文字、图片与语音", "error");
      return;
    }

    try {
      showToast("正在压缩并发送图片...", "info");
      const dataUrl = await new Promise((resolve, reject) => {
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(objectUrl);
          const maxSize = 720;
          let { width, height } = img;
          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);

          let compressed = canvas.toDataURL("image/jpeg", 0.72);
          if (compressed.length > 180000) {
            compressed = canvas.toDataURL("image/jpeg", 0.45);
          }
          if (compressed.length > 195000) {
            reject(new Error("图片体积过大，请换一张小点的图片"));
          } else {
            resolve(compressed);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("图片读取失败"));
        };
        img.src = objectUrl;
      });

      sendChatMessage("image", dataUrl, file.name);
    } catch (err) {
      showToast(err.message || "图片处理失败", "error");
    }
  }

  function formatVoiceSeconds(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  async function startVoiceRecording() {
    if (voiceState.recorder && voiceState.recorder.state === "recording") {
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      showToast("当前浏览器不支持录音，请换 Chrome/Edge 或系统新版浏览器", "error");
      return;
    }
    if (!state.roomWs || state.roomWs.readyState !== WebSocket.OPEN) {
      showToast("连接尚未就绪，请稍候", "error");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) || "";

      let recorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 16000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 16000 });
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }

      voiceState.stream = stream;
      voiceState.recorder = recorder;
      voiceState.chunks = [];
      voiceState.seconds = 0;
      voiceState.cancelled = false;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) voiceState.chunks.push(e.data);
      };

      recorder.onstop = () => {
        clearInterval(voiceState.timer);
        $("voice-bar").classList.add("hidden");
        if (voiceState.stream) {
          voiceState.stream.getTracks().forEach((t) => t.stop());
          voiceState.stream = null;
        }
        const duration = voiceState.seconds;
        const cancelled = voiceState.cancelled;
        const chunks = voiceState.chunks;
        voiceState.recorder = null;
        voiceState.chunks = [];

        if (cancelled || chunks.length === 0) return;
        if (duration < 1) {
          showToast("录音时间太短", "error");
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || "");
          if (!dataUrl.startsWith("data:audio/")) {
            showToast("音频格式不支持", "error");
            return;
          }
          if (dataUrl.length > 295000) {
            showToast("语音文件过大，请缩短录制时间", "error");
            return;
          }
          sendChatMessage("audio", dataUrl, `${duration}秒`);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      $("voice-timer").textContent = "00:00";
      $("voice-bar").classList.remove("hidden");

      voiceState.timer = setInterval(() => {
        voiceState.seconds += 1;
        $("voice-timer").textContent = formatVoiceSeconds(voiceState.seconds);
        if (voiceState.seconds >= 60) {
          stopVoiceRecording(false);
        }
      }, 1000);
    } catch (err) {
      showToast("无法获取麦克风权限: " + (err && err.message ? err.message : err), "error");
    }
  }

  function stopVoiceRecording(cancel = false) {
    voiceState.cancelled = cancel;
    clearInterval(voiceState.timer);
    if (voiceState.recorder && voiceState.recorder.state === "recording") {
      voiceState.recorder.stop();
    } else {
      $("voice-bar").classList.add("hidden");
      if (voiceState.stream) {
        voiceState.stream.getTracks().forEach((t) => t.stop());
        voiceState.stream = null;
      }
    }
  }

  function renderEmojiPicker() {
    const box = $("emoji-popup");
    box.innerHTML = "";
    EMOJIS.forEach((em) => {
      const btn = document.createElement("button");
      btn.className = "emoji-item";
      btn.textContent = em;
      btn.onclick = () => {
        const input = $("msg-input");
        input.value += em;
        box.classList.add("hidden");
        input.focus();
      };
      box.appendChild(btn);
    });
  }

  function showMentionPopup() {
    if (state.activeRoom?.type !== "group") return;
    const popup = $("mention-popup");
    popup.innerHTML = "";

    const addOption = (uid, nickname, color = "#f0b232") => {
      const div = document.createElement("div");
      div.className = "mention-option";
      div.innerHTML = `
        <div class="avatar" style="width:24px;height:24px;font-size:11px;background:${escapeHtml(color)}">${escapeHtml(nickname[0])}</div>
        <span>${escapeHtml(nickname)}</span>
      `;
      div.onclick = () => {
        const input = $("msg-input");
        const val = input.value;
        if (val.endsWith("@")) {
          input.value = val + nickname + " ";
        } else {
          input.value = val + (val && !val.endsWith(" ") ? " " : "") + `@${nickname} `;
        }
        if (uid !== "all") state.pendingMentions.set(nickname, uid);
        popup.classList.add("hidden");
        input.focus();
      };
      popup.appendChild(div);
    };

    addOption("all", "所有人", "#f0b232");
    state.groupMembers
      .filter((m) => m.uid !== state.user.uid)
      .forEach((m) => addOption(m.uid, m.nickname, m.avatarColor));

    popup.classList.remove("hidden");
  }

  // =========================================================================
  // 右侧抽屉：房间详情、群成员管理
  // =========================================================================
  function renderDrawer() {
    if (!state.activeRoom) return;
    const drawer = $("drawer-content");
    drawer.innerHTML = "";

    if (state.activeRoom.type === "dm") {
      $("drawer-title").textContent = "好友详情";
      drawer.innerHTML = `
        <div class="drawer-block" style="text-align:center;">
          <div class="avatar" style="width:60px;height:60px;font-size:24px;margin:0 auto 10px;background:${escapeHtml(state.activeRoom.avatarColor)}">
            ${escapeHtml(state.activeRoom.name[0]?.toUpperCase())}
          </div>
          <div style="font-weight:700;font-size:16px;">${escapeHtml(state.activeRoom.name)}</div>
        </div>
        <button id="unfriend-btn" class="btn-danger full-width">删除好友</button>
      `;
      $("unfriend-btn").onclick = async () => {
        if (!confirm(`确定删除好友 ${state.activeRoom.name} 吗？`)) return;
        const targetId = state.activeRoom.targetId;
        const roomId = state.activeRoom.roomId;
        await api(`/api/friends/${encodeURIComponent(targetId)}`, { method: "DELETE" });
        showToast("已删除好友", "info");
        state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
        closeActiveRoom();
        await loadFriends();
      };
      return;
    }

    $("drawer-title").textContent = "群聊信息";
    const grp = state.groups.find((g) => g.id === state.activeRoom.targetId) || {};
    const myMember = state.groupMembers.find((m) => m.uid === state.user.uid);
    const isAdmin = myMember && (myMember.role === "owner" || myMember.role === "admin");

    const codeBlock = document.createElement("div");
    codeBlock.className = "drawer-block";
    codeBlock.innerHTML = `
      <h4>群邀请码（点击复制）</h4>
      <div class="invite-code-box">
        <span>${escapeHtml(grp.inviteCode || state.activeRoom.inviteCode)}</span>
        <button class="btn-secondary copy-code-btn" style="padding:4px 8px;font-size:12px;">复制</button>
      </div>
    `;
    codeBlock.querySelector(".copy-code-btn").onclick = () => {
      navigator.clipboard.writeText(grp.inviteCode || state.activeRoom.inviteCode);
      showToast("邀请码已复制", "success");
    };
    drawer.appendChild(codeBlock);

    if (isAdmin) {
      const noticeBlock = document.createElement("div");
      noticeBlock.className = "drawer-block";
      noticeBlock.innerHTML = `
        <h4>修改群公告</h4>
        <textarea id="edit-notice-input" rows="2" style="width:100%;margin-bottom:8px;">${escapeHtml(grp.notice || "")}</textarea>
        <button id="save-notice-btn" class="btn-primary full-width" style="padding:6px;">保存公告</button>
      `;
      noticeBlock.querySelector("#save-notice-btn").onclick = async () => {
        const newNotice = $("edit-notice-input").value.trim();
        await api(`/api/groups/${encodeURIComponent(state.activeRoom.targetId)}/notice`, {
          method: "POST",
          body: { notice: newNotice },
        });
        showToast("群公告已更新", "success");
        $("group-notice-bar").classList.toggle("hidden", !newNotice);
        $("group-notice-text").textContent = newNotice;
        await loadGroups();
      };
      drawer.appendChild(noticeBlock);
    }

    const membersBlock = document.createElement("div");
    membersBlock.className = "drawer-block";
    membersBlock.innerHTML = `<h4>群成员 (${state.groupMembers.length})</h4>`;

    state.groupMembers.forEach((m) => {
      const isOnline = state.onlineUsers.some((u) => u.uid === m.uid);
      const canManage =
        isAdmin &&
        m.uid !== state.user.uid &&
        (myMember.role === "owner" || m.role === "member");
      const isMuted = m.mutedUntil > Date.now();

      const item = document.createElement("div");
      item.className = "member-item";
      item.innerHTML = `
        <div class="member-left">
          <span class="status-dot ${isOnline ? "online" : "offline"}"></span>
          <div class="avatar" style="width:26px;height:26px;font-size:11px;background:${escapeHtml(m.avatarColor)}">${escapeHtml(m.nickname[0])}</div>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(m.nickname)}</span>
          <span class="member-role ${m.role}">${m.role === "owner" ? "群主" : "管理"}</span>
          ${isMuted ? `<span style="font-size:10px;color:var(--red)">禁言中</span>` : ""}
        </div>
        ${
          canManage
            ? `<div style="display:flex;gap:4px;">
                 <button class="icon-btn mute-btn" title="${isMuted ? "解除禁言" : "禁言10分钟"}" style="font-size:11px;">${isMuted ? "🔊" : "🔇"}</button>
                 <button class="icon-btn kick-btn" title="移出群聊" style="font-size:11px;color:var(--red);">踢出</button>
               </div>`
            : ""
        }
      `;

      if (canManage) {
        item.querySelector(".mute-btn").onclick = async () => {
          await api(`/api/groups/${encodeURIComponent(state.activeRoom.targetId)}/mute`, {
            method: "POST",
            body: { targetUid: m.uid, minutes: isMuted ? 0 : 10 },
          });
          showToast(isMuted ? "已解除禁言" : "已禁言 10 分钟", "info");
          await loadGroupMembers(state.activeRoom.targetId);
        };
        item.querySelector(".kick-btn").onclick = async () => {
          if (!confirm(`确定将 ${m.nickname} 移出群聊？`)) return;
          await api(`/api/groups/${encodeURIComponent(state.activeRoom.targetId)}/kick`, {
            method: "POST",
            body: { targetUid: m.uid },
          });
          await loadGroupMembers(state.activeRoom.targetId);
        };
      }
      membersBlock.appendChild(item);
    });
    drawer.appendChild(membersBlock);

    const leaveBtn = document.createElement("button");
    leaveBtn.className = "btn-danger full-width";
    leaveBtn.textContent = "退出群聊";
    leaveBtn.onclick = async () => {
      if (!confirm("确定退出该群聊吗？")) return;
      const targetId = state.activeRoom.targetId;
      const roomId = state.activeRoom.roomId;
      await api(`/api/groups/${encodeURIComponent(targetId)}/leave`, { method: "POST" });
      showToast("已退出群聊", "info");
      state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
      closeActiveRoom();
      await loadGroups();
    };
    drawer.appendChild(leaveBtn);
  }

  // =========================================================================
  // 弹窗与交互事件初始化
  // =========================================================================
  function initAppEvents() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderSidebar();
      });
    });

    $("sidebar-search").addEventListener("input", renderSidebar);

    $("mobile-back-btn").addEventListener("click", () => {
      $("app-screen").classList.remove("mobile-chat-open");
    });

    $("room-info-btn").addEventListener("click", () => {
      const drawer = $("info-drawer");
      drawer.classList.toggle("hidden");
      if (!drawer.classList.contains("hidden")) renderDrawer();
    });
    $("close-drawer-btn").addEventListener("click", () => $("info-drawer").classList.add("hidden"));

    $("load-more-btn").addEventListener("click", loadMoreHistory);
    $("scroll-bottom-btn").addEventListener("click", () => {
      const c = $("messages-container");
      c.scrollTop = c.scrollHeight;
      $("scroll-bottom-btn").classList.add("hidden");
    });

    const msgInput = $("msg-input");
    msgInput.addEventListener("input", () => {
      msgInput.style.height = "auto";
      msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + "px";

      if (msgInput.value.endsWith("@") && state.activeRoom?.type === "group") {
        showMentionPopup();
      } else {
        $("mention-popup").classList.add("hidden");
      }

      if (Date.now() - state.lastTypingSent > 2000 && state.roomWs?.readyState === WebSocket.OPEN) {
        state.lastTypingSent = Date.now();
        state.roomWs.send(JSON.stringify({ event: "typing" }));
      }
    });

    msgInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendChatMessage("text");
      }
    });

    msgInput.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            uploadAndSendFile(file);
            break;
          }
        }
      }
    });

    $("send-btn").addEventListener("click", () => sendChatMessage("text"));
    $("cancel-reply-btn").addEventListener("click", clearReply);

    renderEmojiPicker();
    $("emoji-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      $("emoji-popup").classList.toggle("hidden");
    });
    $("mention-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      showMentionPopup();
    });
    $("upload-btn").addEventListener("click", () => $("file-input").click());
    $("file-input").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) uploadAndSendFile(file);
      e.target.value = "";
    });

    $("voice-btn").addEventListener("click", startVoiceRecording);
    $("voice-cancel-btn").addEventListener("click", () => stopVoiceRecording(true));
    $("voice-send-btn").addEventListener("click", () => stopVoiceRecording(false));

    document.addEventListener("click", (e) => {
      if (!e.target.closest("#emoji-popup") && e.target !== $("emoji-btn")) {
        $("emoji-popup").classList.add("hidden");
      }
      if (!e.target.closest("#mention-popup") && e.target !== $("mention-btn")) {
        $("mention-popup").classList.add("hidden");
      }
    });

    $("open-add-friend-btn").addEventListener("click", () => {
      $("add-friend-modal").classList.remove("hidden");
      $("user-search-input").focus();
    });
    $("open-group-modal-btn").addEventListener("click", () => {
      $("group-modal").classList.remove("hidden");
    });
    document.querySelectorAll(".close-modal-btn").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.close).classList.add("hidden"));
    });
    $("image-modal").addEventListener("click", () => $("image-modal").classList.add("hidden"));

    $("user-search-btn").addEventListener("click", async () => {
      const q = $("user-search-input").value.trim();
      if (!q) return;
      const box = $("user-search-results");
      box.innerHTML = "搜索中...";
      try {
        const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
        box.innerHTML = "";
        if (!data.users.length) {
          box.textContent = "未找到匹配用户";
          return;
        }
        data.users.forEach((u) => {
          const item = document.createElement("div");
          item.className = "list-item";
          item.innerHTML = `
            <div class="avatar" style="background:${escapeHtml(u.avatar_color)}">${escapeHtml(u.nickname[0]?.toUpperCase())}</div>
            <div class="item-body">
              <div class="item-name">${escapeHtml(u.nickname)}</div>
              <div class="item-preview">@${escapeHtml(u.username)}</div>
            </div>
            <button class="btn-primary add-btn" style="padding:5px 10px;font-size:12px;">加好友</button>
          `;
          item.querySelector(".add-btn").onclick = async () => {
            try {
              const res = await api("/api/friends/request", { method: "POST", body: { targetId: u.id } });
              showToast(res.message, "success");
              loadFriends();
            } catch (err) {
              showToast(err.message, "error");
            }
          };
          box.appendChild(item);
        });
      } catch (err) {
        box.textContent = err.message;
      }
    });

    $("create-group-btn").addEventListener("click", async () => {
      const name = $("create-group-name").value.trim();
      const notice = $("create-group-notice").value.trim();
      if (!name) return showToast("请输入群名称", "error");
      try {
        const data = await api("/api/groups", { method: "POST", body: { name, notice } });
        $("group-modal").classList.add("hidden");
        $("create-group-name").value = "";
        $("create-group-notice").value = "";
        showToast(`建群成功，邀请码：${data.group.inviteCode}`, "success");
        await loadGroups();
        openRoom({
          type: "group",
          targetId: data.group.id,
          name: data.group.name,
          avatarColor: "#3BA55C",
          notice: data.group.notice,
          inviteCode: data.group.inviteCode,
        });
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("join-group-btn").addEventListener("click", async () => {
      const inviteCode = $("join-group-code").value.trim();
      if (!inviteCode) return showToast("请输入群邀请码", "error");
      try {
        const data = await api("/api/groups/join", { method: "POST", body: { inviteCode } });
        $("group-modal").classList.add("hidden");
        $("join-group-code").value = "";
        showToast(`已加入群聊「${data.group.name}」`, "success");
        await loadGroups();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  // =========================================================================
  // 启动入口
  // =========================================================================
  async function bootstrap() {
    initAuthEvents();
    initAppEvents();

    if (state.token) {
      try {
        const data = await api("/api/auth/me");
        state.user = data.user;
        await enterApp();
      } catch {
        logout();
      }
    }
  }

  bootstrap();
})();
