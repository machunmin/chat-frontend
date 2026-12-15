// =========================================================================
// EdgeChat 客户端核心应用驱动脚本 (完整生产版)
// =========================================================================

(function () {
  "use strict";

  // ---------------- 全局状态 ----------------
  const state = {
    token: localStorage.getItem("token") || "",
    currentUser: null,
    currentTab: "chats", // chats | friends | groups
    conversations: [],
    friends: [],
    friendRequests: [],
    groups: [],
    activeRoom: null, // { id, type, targetId, name, avatarColor }
    roomMembers: [],
    inboxWs: null,
    roomWs: null,
    hasMoreHistory: false,
    oldestMsgId: null,
    replyTarget: null,
    mediaRecorder: null,
    audioChunks: [],
    voiceTimerInterval: null,
    voiceStartTime: 0,
    rtcPeer: null,
    localStream: null,
    callType: null, // audio | video
    callPeerUid: null,
    callPeerRoomId: null,
    callTimerInterval: null,
    callStartTime: 0,
    isMuted: false,
    isCamOff: false,
    incomingCallData: null,
    pushConfig: {
      enabled: false,
      channel: "bark",
      config: {}
    }
  };

  // 10 种推送渠道对应表单项配置规范
  const PUSH_CHANNEL_FIELDS = {
    bark: [
      { key: "deviceKey", label: "Device Key (必填)", type: "text", placeholder: "例如: bArK_kEy_xxx", required: true },
      { key: "serverUrl", label: "Bark 服务器地址", type: "text", placeholder: "留空默认: https://api.day.app" },
      { key: "group", label: "推送分组名称", type: "text", placeholder: "留空默认: EdgeChat" },
      { key: "sound", label: "推送铃声", type: "text", placeholder: "例如: minuet / chime / glass" }
    ],
    pushplus: [
      { key: "token", label: "PushPlus Token (必填)", type: "text", placeholder: "一对一推送 Token", required: true },
      { key: "topic", label: "群组编码 Topic (选填)", type: "text", placeholder: "如需一对多推送请填" },
      { key: "template", label: "消息模板", type: "select", options: [
        { label: "纯文本 (txt)", value: "txt" },
        { label: "HTML富文本", value: "html" },
        { label: "Markdown", value: "markdown" }
      ]}
    ],
    serverchan: [
      { key: "sendKey", label: "Server酱 SendKey (必填)", type: "text", placeholder: "SCTxxxxxx", required: true }
    ],
    dingtalk: [
      { key: "webhookUrl", label: "钉钉机器人 Webhook 地址 (必填)", type: "text", placeholder: "https://oapi.dingtalk.com/robot/send?access_token=xxx", required: true },
      { key: "secret", label: "加签密钥 Secret (选填)", type: "text", placeholder: "SECxxxxxx (若开启加签安全设置)" }
    ],
    wecom: [
      { key: "webhookUrl", label: "企业微信 Webhook 地址或 Key (必填)", type: "text", placeholder: "完整 Webhook URL 或 key 字符串", required: true }
    ],
    feishu: [
      { key: "webhookUrl", label: "飞书机器人 Webhook 地址 (必填)", type: "text", placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/xxx", required: true },
      { key: "secret", label: "安全校验 Secret (选填)", type: "text", placeholder: "飞书机器人签名密钥" }
    ],
    discord: [
      { key: "webhookUrl", label: "Discord Webhook 地址 (必填)", type: "text", placeholder: "https://discord.com/api/webhooks/xxx/xxx", required: true }
    ],
    telegram: [
      { key: "botToken", label: "Telegram Bot Token (必填)", type: "text", placeholder: "例如: 123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11", required: true },
      { key: "chatId", label: "Chat ID (必填)", type: "text", placeholder: "例如: 987654321 或 @channelname", required: true }
    ],
    webhook: [
      { key: "url", label: "自定义 POST Webhook URL (必填)", type: "text", placeholder: "https://your-api.com/notify", required: true },
      { key: "headersJson", label: "自定义 Headers JSON (选填)", type: "textarea", placeholder: '{"Authorization": "Bearer token", "X-Key": "123"}' }
    ],
    email: [
      { key: "apiKey", label: "邮件 API Key (如 Resend Key) (必填)", type: "text", placeholder: "re_xxxxxxxxxxxx", required: true },
      { key: "toEmail", label: "接收通知的邮箱 (必填)", type: "text", placeholder: "your-email@example.com", required: true },
      { key: "fromEmail", label: "发件人邮箱 (选填)", type: "text", placeholder: "EdgeChat <onboarding@resend.dev>" },
      { key: "serviceUrl", label: "邮件服务 REST 接口", type: "text", placeholder: "留空默认: https://api.resend.com/emails" }
    ]
  };

  const AVATAR_COLORS = [
    "#5865F2", "#3BA55C", "#FAA61A", "#ED4245",
    "#EB459E", "#00AFF4", "#9B59B6", "#1ABC9C"
  ];

  const EMOJIS = ["😀", "😁", "😂", "🤣", "😃", "😄", "😅", "😆", "😉", "😊", "😋", "😎", "😍", "😘", "🥰", "😗", "😙", "😚", "🙂", "🤗", "🤩", "🤔", "🤨", "😐", "😑", "😶", "🙄", "😏", "😣", "😥", "😮", "🤐", "😯", "😪", "😫", "🥱", "😴", "😌", "😛", "😜", "😝", "🤤", "😒", "😓", "😔", "😕", "🙃", "🤑", "😲", "☹️", "🙁", "😖", "😞", "😟", "😤", "😢", "😭", "😦", "😧", "😨", "😩", "🤯", "😬", "😰", "😱", "🥵", "🥶", "😳", "🤪", "😵", "🥴", "😠", "😡", "🤬", "😷", "🤒", "🤕", "🤢", "🤮", "🤧", "😇", "🥳", "🥺", "🤠", "🤡", "🤥", "🤫", "🤭", "🧐", "🤓", "😈", "👿", "👹", "👺", "💀", "👻", "👽", "🤖", "💩", "👍", "👎", "👏", "🙌", "👐", "🤲", "🤝", "🙏", "✌️", "🤞", "🤟", "🤘", "👌", "🤌", "🤏", "👈", "👉", "👆", "👇", "☝️", "✋", "🤚", "🖐️", "🖖", "👋", "🤙", "💪", "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "🔥", "✨", "🎉", "🎊", "💯"];

  // ---------------- DOM 节点工具 ----------------
  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => document.querySelectorAll(sel);

  function showToast(message, type = "info") {
    const container = $("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(-10px)";
      toast.style.transition = "all 0.3s ease";
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatTime(timestamp) {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    const now = new Date();
    const isSameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    if (isSameDay) return `${hh}:${mm}`;

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${month}-${day} ${hh}:${mm}`;
  }

  function formatDuration(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  // ---------------- API 请求封装 ----------------
  async function api(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (state.token) {
      headers["Authorization"] = `Bearer ${state.token}`;
    }
    const res = await fetch(path, { ...options, headers });
    if (res.status === 401) {
      handleLogout("登录凭证已失效，请重新登录");
      throw new Error("Unauthorized");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "请求失败");
    }
    return data;
  }

  // ---------------- 身份验证与登录注册 ----------------
  async function initAuth() {
    try {
      const config = await api("/api/auth/config", { method: "GET" });
      if (config.requireInviteCode) {
        $("register-code-group")?.classList.remove("hidden");
      }
    } catch {}

    if (state.token) {
      try {
        const data = await api("/api/auth/me");
        state.currentUser = data.user;
        enterApp();
      } catch {
        state.token = "";
        localStorage.removeItem("token");
      }
    }

    // 绑定登录/注册 Tab
    $$("[data-auth-tab]").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        $$("[data-auth-tab]").forEach((b) => b.classList.remove("active"));
        tabBtn.classList.add("active");
        const isRegister = tabBtn.dataset.authTab === "register";
        if (isRegister) {
          $("nickname-group")?.classList.remove("hidden");
          $("auth-submit-btn").textContent = "立即注册并登录";
        } else {
          $("nickname-group")?.classList.add("hidden");
          $("auth-submit-btn").textContent = "立即登录";
        }
        $("auth-error").classList.add("hidden");
      });
    });

    // 提交认证表单
    $("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const isRegister = document.querySelector("[data-auth-tab].active")?.dataset.authTab === "register";
      const username = $("auth-username").value.trim();
      const password = $("auth-password").value;
      const nickname = $("auth-nickname")?.value.trim();
      const inviteCode = $("auth-invite-code")?.value.trim();

      $("auth-error").classList.add("hidden");
      const submitBtn = $("auth-submit-btn");
      submitBtn.disabled = true;
      submitBtn.textContent = "正在处理...";

      try {
        let res;
        if (isRegister) {
          res = await api("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ username, nickname, password, inviteCode })
          });
        } else {
          res = await api("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password })
          });
        }
        state.token = res.token;
        state.currentUser = res.user;
        localStorage.setItem("token", res.token);
        enterApp();
      } catch (err) {
        $("auth-error").textContent = err.message;
        $("auth-error").classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = isRegister ? "立即注册并登录" : "立即登录";
      }
    });

    $("logout-btn").addEventListener("click", () => handleLogout("已安全退出登录"));
  }

  function handleLogout(msg) {
    if (state.inboxWs) state.inboxWs.close();
    if (state.roomWs) state.roomWs.close();
    state.token = "";
    state.currentUser = null;
    localStorage.removeItem("token");
    $("app-screen").classList.add("hidden");
    $("auth-screen").classList.remove("hidden");
    if (msg) showToast(msg, "info");
  }

  // ---------------- 进入主界面与初始化信箱 ----------------
  function enterApp() {
    $("auth-screen").classList.add("hidden");
    $("app-screen").classList.remove("hidden");

    renderMyProfile();
    connectInboxWebSocket();
    loadFriends();
    loadGroups();
    loadPushConfig();
  }

  function renderMyProfile() {
    if (!state.currentUser) return;
    $("my-nickname").textContent = state.currentUser.nickname;
    $("my-username").textContent = `@${state.currentUser.username}`;
    renderAvatar($("my-avatar"), state.currentUser.avatarColor, state.currentUser.nickname, state.currentUser.avatarUrl);
  }

  function renderAvatar(el, color, name, avatarUrl) {
    if (!el) return;
    el.style.backgroundColor = color || "#5865F2";
    if (avatarUrl) {
      el.innerHTML = `<img src="${avatarUrl}" alt="${escapeHtml(name)}" />`;
    } else {
      el.textContent = (name || "U").trim().charAt(0).toUpperCase();
    }
  }

  // ---------------- 全局信箱 WebSocket ----------------
  function connectInboxWebSocket() {
    if (state.inboxWs) {
      try { state.inboxWs.close(); } catch {}
    }

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/inbox?token=${encodeURIComponent(state.token)}`;
    const ws = new WebSocket(wsUrl);
    state.inboxWs = ws;

    const pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: "ping" }));
      }
    }, 25000);

    ws.onopen = () => {
      $("inbox-status").className = "status-dot online";
    };

    ws.onclose = () => {
      $("inbox-status").className = "status-dot offline";
      clearInterval(pingTimer);
      if (state.token) setTimeout(connectInboxWebSocket, 4000);
    };

    ws.onerror = () => {
      $("inbox-status").className = "status-dot offline";
    };

    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }

      if (msg.event === "inbox_init") {
        state.conversations = msg.conversations || [];
        renderSidebarList();
        updateTotalUnreadBadge();
      } else if (msg.event === "conversation_update") {
        const item = msg.data;
        const idx = state.conversations.findIndex((c) => c.room_id === item.room_id);
        if (idx !== -1) {
          state.conversations.splice(idx, 1);
        }
        state.conversations.unshift(item);
        state.conversations.sort((a, b) => (b.is_pinned - a.is_pinned) || (b.last_time - a.last_time));
        renderSidebarList();
        updateTotalUnreadBadge();

        if (msg.playSound && (!state.activeRoom || state.activeRoom.id !== item.room_id)) {
          showToast(`[${item.display_name}] ${msg.senderName}: 新消息`, "info");
        }
      } else if (msg.event === "conversation_pinned") {
        const row = msg.data;
        const idx = state.conversations.findIndex((c) => c.room_id === row.room_id);
        if (idx !== -1) {
          state.conversations[idx] = row;
        } else {
          state.conversations.unshift(row);
        }
        state.conversations.sort((a, b) => (b.is_pinned - a.is_pinned) || (b.last_time - a.last_time));
        renderSidebarList();
      } else if (msg.event === "conversation_removed") {
        state.conversations = state.conversations.filter((c) => c.room_id !== msg.roomId);
        renderSidebarList();
        updateTotalUnreadBadge();
      } else if (msg.event === "unread_cleared") {
        const c = state.conversations.find((item) => item.room_id === msg.roomId);
        if (c) {
          c.unread_count = 0;
          c.mention_count = 0;
          renderSidebarList();
          updateTotalUnreadBadge();
        }
      } else if (msg.event === "friend_request") {
        showToast(`收到来自 ${msg.from} 的好友申请！`, "info");
        loadFriends();
      } else if (msg.event === "friend_accepted") {
        showToast(`${msg.by} 通过了你的好友申请！`, "success");
        loadFriends();
      } else if (msg.event === "friend_refresh") {
        loadFriends();
      } else if (msg.event === "group_refresh") {
        loadGroups();
      } else if (msg.event === "incoming_call") {
        handleIncomingCall(msg);
      } else if (msg.event === "call_ended") {
        closeIncomingModal();
        if (state.rtcPeer) closeCallOverlay();
      } else if (msg.event === "account_deleted") {
        handleLogout("该账号已被注销");
      }
    };
  }

  function updateTotalUnreadBadge() {
    const total = state.conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);
    const badge = $("total-unread-badge");
    if (!badge) return;
    if (total > 0) {
      badge.textContent = total > 99 ? "99+" : total;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  // ---------------- 侧边栏与 Tab 切换 ----------------
  function initSidebarTabs() {
    $$(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        $$(".nav-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        state.currentTab = tab.dataset.tab;
        renderSidebarList();
      });
    });

    $("sidebar-search").addEventListener("input", (e) => {
      renderSidebarList(e.target.value.trim());
    });
  }

  function renderSidebarList(filterText = "") {
    const listEl = $("sidebar-list");
    listEl.innerHTML = "";
    const filter = filterText.toLowerCase();

    if (state.currentTab === "chats") {
      const filtered = state.conversations.filter((c) =>
        c.display_name.toLowerCase().includes(filter) || c.last_msg.toLowerCase().includes(filter)
      );

      if (filtered.length === 0) {
        listEl.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-muted);font-size:13px;">无会话记录</div>`;
        return;
      }

      filtered.forEach((c) => {
        const item = document.createElement("div");
        item.className = `list-item ${state.activeRoom && state.activeRoom.id === c.room_id ? "active" : ""} ${c.is_pinned ? "pinned" : ""}`;
        item.innerHTML = `
          <div class="avatar" style="background-color:${c.avatar_color}">
            ${escapeHtml(c.display_name.charAt(0).toUpperCase())}
          </div>
          <div class="item-body">
            <div class="item-top">
              <span class="item-name">${c.is_pinned ? '<span class="pin-tag">📌</span>' : ""}${escapeHtml(c.display_name)}</span>
              <span class="item-time">${formatTime(c.last_time)}</span>
            </div>
            <div class="item-bottom">
              <span class="item-preview">
                ${c.mention_count > 0 ? '<span class="item-mention">[@有人提到你]</span>' : ""}
                ${c.last_sender ? `${escapeHtml(c.last_sender)}: ` : ""}${escapeHtml(c.last_msg || "暂无消息")}
              </span>
              <div class="item-actions">
                ${c.unread_count > 0 ? `<span class="badge">${c.unread_count > 99 ? "99+" : c.unread_count}</span>` : ""}
              </div>
            </div>
          </div>
        `;
        item.addEventListener("click", () => {
          openRoom({
            id: c.room_id,
            type: c.room_type,
            targetId: c.target_id,
            name: c.display_name,
            avatarColor: c.avatar_color
          });
        });
        listEl.appendChild(item);
      });
    } else if (state.currentTab === "friends") {
      if (state.friendRequests.length > 0) {
        const title = document.createElement("div");
        title.className = "list-section-title";
        title.textContent = `好友申请 (${state.friendRequests.length})`;
        listEl.appendChild(title);

        state.friendRequests.forEach((req) => {
          const item = document.createElement("div");
          item.className = "list-item";
          item.innerHTML = `
            <div class="avatar" style="background-color:${req.avatarColor}">${escapeHtml(req.nickname.charAt(0).toUpperCase())}</div>
            <div class="item-body">
              <div class="item-top"><span class="item-name">${escapeHtml(req.nickname)}</span></div>
              <div class="item-bottom"><span class="item-preview">@${escapeHtml(req.username)}</span></div>
            </div>
            <div style="display:flex;gap:4px;">
              <button class="btn-success accept-req-btn" style="padding:4px 8px;font-size:12px;">通过</button>
              <button class="btn-secondary reject-req-btn" style="padding:4px 8px;font-size:12px;">拒绝</button>
            </div>
          `;
          item.querySelector(".accept-req-btn").addEventListener("click", (e) => {
            e.stopPropagation();
            respondFriendRequest(req.uid, "accept");
          });
          item.querySelector(".reject-req-btn").addEventListener("click", (e) => {
            e.stopPropagation();
            respondFriendRequest(req.uid, "reject");
          });
          listEl.appendChild(item);
        });
      }

      const fTitle = document.createElement("div");
      fTitle.className = "list-section-title";
      fTitle.textContent = `我的好友 (${state.friends.length})`;
      listEl.appendChild(fTitle);

      const filtered = state.friends.filter((f) =>
        f.nickname.toLowerCase().includes(filter) || f.username.toLowerCase().includes(filter)
      );

      if (filtered.length === 0) {
        listEl.innerHTML += `<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:13px;">暂无好友</div>`;
        return;
      }

      filtered.forEach((f) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `
          <div class="avatar" style="background-color:${f.avatarColor}">${escapeHtml(f.nickname.charAt(0).toUpperCase())}</div>
          <div class="item-body">
            <div class="item-top"><span class="item-name">${escapeHtml(f.nickname)}</span></div>
            <div class="item-bottom"><span class="item-preview">@${escapeHtml(f.username)}</span></div>
          </div>
        `;
        item.addEventListener("click", () => {
          openDmWithUser(f);
        });
        listEl.appendChild(item);
      });
    } else if (state.currentTab === "groups") {
      const gTitle = document.createElement("div");
      gTitle.className = "list-section-title";
      gTitle.textContent = `我的群聊 (${state.groups.length})`;
      listEl.appendChild(gTitle);

      const filtered = state.groups.filter((g) => g.name.toLowerCase().includes(filter));
      if (filtered.length === 0) {
        listEl.innerHTML += `<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:13px;">未加入群聊</div>`;
        return;
      }

      filtered.forEach((g) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `
          <div class="avatar" style="background-color:#3BA55C;">#</div>
          <div class="item-body">
            <div class="item-top">
              <span class="item-name">${escapeHtml(g.name)}</span>
              <span class="item-time">${g.memberCount} 人</span>
            </div>
            <div class="item-bottom"><span class="item-preview">${escapeHtml(g.notice || "暂无公告")}</span></div>
          </div>
        `;
        item.addEventListener("click", () => {
          openGroupRoom(g);
        });
        listEl.appendChild(item);
      });
    }
  }

  // ---------------- 加载好友与群聊 ----------------
  async function loadFriends() {
    try {
      const data = await api("/api/friends");
      state.friends = data.friends || [];
      state.friendRequests = data.requests || [];
      const badge = $("friend-req-badge");
      if (badge) {
        if (state.friendRequests.length > 0) {
          badge.textContent = state.friendRequests.length;
          badge.classList.remove("hidden");
        } else {
          badge.classList.add("hidden");
        }
      }
      if (state.currentTab === "friends") renderSidebarList();
    } catch {}
  }

  async function respondFriendRequest(requesterId, action) {
    try {
      await api("/api/friends/respond", {
        method: "POST",
        body: JSON.stringify({ requesterId, action })
      });
      showToast(action === "accept" ? "已同意好友申请" : "已拒绝好友申请", "success");
      loadFriends();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function loadGroups() {
    try {
      const data = await api("/api/groups");
      state.groups = data.groups || [];
      if (state.currentTab === "groups") renderSidebarList();
    } catch {}
  }

  function openDmWithUser(user) {
    const sorted = [state.currentUser.uid, user.uid].sort();
    const roomId = `dm_${sorted[0]}_${sorted[1]}`;
    openRoom({
      id: roomId,
      type: "dm",
      targetId: user.uid,
      name: user.nickname,
      avatarColor: user.avatarColor
    });
  }

  function openGroupRoom(group) {
    const roomId = `group_${group.id}`;
    openRoom({
      id: roomId,
      type: "group",
      targetId: group.id,
      name: group.name,
      avatarColor: "#3BA55C"
    });
  }

  // ---------------- 聊天房间 WebSocket 与消息渲染 ----------------
  function openRoom(roomInfo) {
    state.activeRoom = roomInfo;
    state.hasMoreHistory = false;
    state.oldestMsgId = null;
    clearReply();

    $("empty-state").classList.add("hidden");
    $("chat-view").classList.remove("hidden");
    document.querySelector(".app-container").classList.add("mobile-chat-open");

    $("room-title").textContent = roomInfo.name;
    $("room-subtitle").textContent = "正在连接...";
    renderAvatar($("room-avatar"), roomInfo.avatarColor, roomInfo.name);

    if (roomInfo.type === "dm") {
      $("call-audio-btn").classList.remove("hidden");
      $("call-video-btn").classList.remove("hidden");
      $("mention-btn").classList.add("hidden");
      $("group-notice-bar").classList.add("hidden");
    } else {
      $("call-audio-btn").classList.add("hidden");
      $("call-video-btn").classList.add("hidden");
      $("mention-btn").classList.remove("hidden");
      loadGroupNotice(roomInfo.targetId);
      loadGroupMembers(roomInfo.targetId);
    }

    $("messages-list").innerHTML = "";

    // 清除信箱未读并通知后端
    if (state.inboxWs && state.inboxWs.readyState === WebSocket.OPEN) {
      state.inboxWs.send(JSON.stringify({ event: "mark_read", roomId: roomInfo.id }));
    }

    connectRoomWebSocket(roomInfo);
  }

  async function loadGroupNotice(groupId) {
    const g = state.groups.find((x) => x.id === groupId);
    if (g && g.notice) {
      $("group-notice-text").textContent = g.notice;
      $("group-notice-bar").classList.remove("hidden");
    } else {
      $("group-notice-bar").classList.add("hidden");
    }
  }

  async function loadGroupMembers(groupId) {
    try {
      const data = await api(`/api/groups/${encodeURIComponent(groupId)}/members`);
      state.roomMembers = data.members || [];
    } catch {
      state.roomMembers = [];
    }
  }

  function connectRoomWebSocket(roomInfo) {
    if (state.roomWs) {
      try { state.roomWs.close(); } catch {}
    }

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/ws/room?type=${roomInfo.type}&target=${roomInfo.targetId}&token=${encodeURIComponent(state.token)}`;
    const ws = new WebSocket(url);
    state.roomWs = ws;

    const pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: "ping" }));
      }
    }, 25000);

    ws.onopen = () => {
      $("room-subtitle").textContent = "就绪";
    };

    ws.onclose = () => {
      $("room-subtitle").textContent = "连接断开";
      clearInterval(pingTimer);
    };

    ws.onerror = () => {
      $("room-subtitle").textContent = "连接错误";
    };

    ws.onmessage = (e) => {
      let packet;
      try { packet = JSON.parse(e.data); } catch { return; }

      if (packet.event === "history") {
        renderHistoryMessages(packet.data || [], packet.hasMore);
      } else if (packet.event === "message") {
        appendMessage(packet.data, true);
        if (packet.data.uid !== state.currentUser.uid) {
          sendReadReceipt(packet.data.id);
        }
      } else if (packet.event === "recalled") {
        handleMessageRecalled(packet.msgId, packet.byName);
      } else if (packet.event === "history_cleared") {
        $("messages-list").innerHTML = "";
        showToast("聊天记录已被清空", "info");
      } else if (packet.event === "presence") {
        $("room-subtitle").textContent = `${packet.onlineCount} 人在线`;
      } else if (packet.event === "typing") {
        $("room-subtitle").textContent = `${packet.nickname} 正在输入...`;
        setTimeout(() => { $("room-subtitle").textContent = "就绪"; }, 2500);
      } else if (packet.event === "read_receipt") {
        updateReadStatus(packet.lastReadId);
      } else if (packet.event === "kicked") {
        showToast("你已被移出该群聊", "error");
        closeRoomView();
      } else if (packet.event && packet.event.startsWith("rtc_")) {
        handleRtcSignaling(packet);
      }
    };
  }

  function renderHistoryMessages(messages, hasMore) {
    state.hasMoreHistory = hasMore;
    const loadMoreBtn = $("load-more-btn");
    if (loadMoreBtn) {
      if (hasMore) loadMoreBtn.classList.remove("hidden");
      else loadMoreBtn.classList.add("hidden");
    }

    if (messages.length > 0) {
      state.oldestMsgId = messages[0].id;
    }

    messages.forEach((msg) => appendMessage(msg, false));
    scrollMessagesToBottom();
  }

  function appendMessage(msg, isNew = false) {
    const list = $("messages-list");
    if (!list) return;

    if (msg.msg_type === "system") {
      const sys = document.createElement("div");
      sys.className = "msg-system";
      sys.textContent = msg.content;
      list.appendChild(sys);
      if (isNew) scrollMessagesToBottom();
      return;
    }

    const isMine = msg.uid === state.currentUser.uid;
    const row = document.createElement("div");
    row.className = `msg-row ${isMine ? "mine" : ""}`;
    row.id = `msg-${msg.id}`;

    let bodyContent = "";
    if (msg.is_recalled) {
      bodyContent = `<div class="msg-bubble recalled">[消息已撤回]</div>`;
    } else if (msg.msg_type === "image") {
      bodyContent = `<div class="msg-bubble"><img src="${msg.content}" class="msg-image" alt="图片" /></div>`;
    } else if (msg.msg_type === "audio") {
      bodyContent = `
        <div class="msg-bubble">
          <div class="msg-audio-wrap">
            <span class="msg-audio-meta">🎤 语音消息</span>
            <audio controls src="${msg.content}" class="msg-audio"></audio>
          </div>
        </div>`;
    } else if (msg.msg_type === "file") {
      bodyContent = `
        <div class="msg-bubble">
          <a href="${msg.content}" download="${escapeHtml(msg.file_name || "file")}" class="msg-file-link">
            📁 ${escapeHtml(msg.file_name || "下载文件")}
          </a>
        </div>`;
    } else if (msg.msg_type === "call") {
      const isVideo = msg.file_name === "video";
      const icon = isVideo ? "📹" : "📞";
      bodyContent = `
        <div class="msg-bubble">
          <div class="msg-call-wrap" data-call-type="${isVideo ? "video" : "audio"}">
            <span class="msg-call-icon">${icon}</span>
            <span class="msg-call-text">${escapeHtml(msg.content)}</span>
          </div>
        </div>`;
    } else {
      let rendered = escapeHtml(msg.content);
      rendered = rendered.replace(/@([^\s]+)/g, `<span class="mention-tag">@$1</span>`);
      bodyContent = `<div class="msg-bubble">${rendered}</div>`;
    }

    let quoteHtml = "";
    if (msg.reply_to_id && !msg.is_recalled) {
      quoteHtml = `
        <div class="msg-quote" data-target-id="${msg.reply_to_id}">
          <strong>${escapeHtml(msg.reply_to_name || "用户")}:</strong> ${escapeHtml(msg.reply_to_preview || "原消息")}
        </div>`;
    }

    row.innerHTML = `
      <div class="avatar" style="background-color:${msg.avatar_color}">
        ${escapeHtml((msg.nickname || "U").charAt(0).toUpperCase())}
      </div>
      <div class="msg-content-wrap">
        <div class="msg-meta">
          <span class="msg-author">${escapeHtml(msg.nickname)}</span>
          <span class="msg-time">${formatTime(msg.created_at)}</span>
        </div>
        <div class="msg-bubble-wrap">
          <div style="display:flex;flex-direction:column;max-width:100%;">
            ${quoteHtml}
            ${bodyContent}
          </div>
          <div class="msg-actions">
            ${!msg.is_recalled ? `<button class="msg-action-btn reply-btn" title="回复">↩️</button>` : ""}
            ${!msg.is_recalled && (isMine || state.activeRoom?.type === "group") ? `<button class="msg-action-btn recall-btn" title="撤回">🗑️</button>` : ""}
          </div>
        </div>
        ${isMine ? `<div class="msg-read-status" id="read-status-${msg.id}"></div>` : ""}
      </div>
    `;

    // 绑定放大图片灯箱
    const img = row.querySelector(".msg-image");
    if (img) {
      img.addEventListener("click", () => {
        $("lightbox-img").src = img.src;
        $("image-modal").classList.remove("hidden");
      });
    }

    // 绑定重拨通话气泡
    const callCard = row.querySelector(".msg-call-wrap");
    if (callCard && state.activeRoom?.type === "dm") {
      callCard.addEventListener("click", () => {
        startOutgoingCall(callCard.dataset.callType || "audio");
      });
    }

    // 绑定回复按钮
    const replyBtn = row.querySelector(".reply-btn");
    if (replyBtn) {
      replyBtn.addEventListener("click", () => {
        setReplyTarget({
          id: msg.id,
          name: msg.nickname,
          preview: msg.msg_type === "image" ? "[图片]" : msg.msg_type === "audio" ? "[语音]" : msg.content.slice(0, 40)
        });
      });
    }

    // 绑定撤回按钮
    const recallBtn = row.querySelector(".recall-btn");
    if (recallBtn) {
      recallBtn.addEventListener("click", () => {
        if (confirm("确定要撤回该消息吗？")) {
          if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
            state.roomWs.send(JSON.stringify({ event: "recall", msgId: msg.id }));
          }
        }
      });
    }

    list.appendChild(row);
    if (isNew) scrollMessagesToBottom();
  }

  function handleMessageRecalled(msgId, byName) {
    const el = $(`msg-${msgId}`);
    if (!el) return;
    const bubbleWrap = el.querySelector(".msg-bubble-wrap");
    if (bubbleWrap) {
      bubbleWrap.innerHTML = `<div class="msg-bubble recalled">[${escapeHtml(byName || "用户")} 撤回了一条消息]</div>`;
    }
  }

  function sendReadReceipt(msgId) {
    if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
      state.roomWs.send(JSON.stringify({ event: "read", lastReadId: msgId }));
    }
  }

  function updateReadStatus(lastReadId) {
    const st = $(`read-status-${lastReadId}`);
    if (st) st.textContent = "✓ 已读";
  }

  function scrollMessagesToBottom() {
    const c = $("messages-container");
    if (c) c.scrollTop = c.scrollHeight;
  }

  function closeRoomView() {
    if (state.roomWs) {
      try { state.roomWs.close(); } catch {}
    }
    state.activeRoom = null;
    $("chat-view").classList.add("hidden");
    $("empty-state").classList.remove("hidden");
    document.querySelector(".app-container").classList.remove("mobile-chat-open");
  }

  // ---------------- 消息发送区与工具 ----------------
  function initComposer() {
    const input = $("msg-input");
    const sendBtn = $("send-btn");

    sendBtn.addEventListener("click", sendTextMessage);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendTextMessage();
      }
    });

    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({ event: "typing" }));
      }
    });

    // 表情弹窗
    const emojiPopup = $("emoji-popup");
    emojiPopup.innerHTML = EMOJIS.map((e) => `<span class="emoji-item clickable">${e}</span>`).join("");
    $("emoji-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      emojiPopup.classList.toggle("hidden");
      $("mention-popup").classList.add("hidden");
    });
    emojiPopup.addEventListener("click", (e) => {
      if (e.target.classList.contains("emoji-item")) {
        input.value += e.target.textContent;
        emojiPopup.classList.add("hidden");
        input.focus();
      }
    });

    // 图片上传
    $("upload-btn").addEventListener("click", () => $("file-input").click());
    $("file-input").addEventListener("change", handleImageUpload);

    // 录音语音
    $("voice-btn").addEventListener("click", toggleVoiceRecorder);
    $("voice-cancel-btn").addEventListener("click", cancelVoiceRecorder);
    $("voice-send-btn").addEventListener("click", sendVoiceMessage);

    // @群成员
    $("mention-btn").addEventListener("click", showMentionPopup);

    // 取消回复
    $("cancel-reply-btn").addEventListener("click", clearReply);

    // 返回列表 (移动端)
    $("mobile-back-btn").addEventListener("click", closeRoomView);

    // 房间搜索
    $("toggle-search-btn").addEventListener("click", () => {
      $("room-search-bar").classList.toggle("hidden");
    });
    $("close-search-btn").addEventListener("click", () => {
      $("room-search-bar").classList.add("hidden");
    });
    $("room-search-btn").addEventListener("click", searchRoomHistory);

    // 房间抽屉详情
    $("room-info-btn").addEventListener("click", openRoomInfoDrawer);
    $("close-drawer-btn").addEventListener("click", () => {
      $("info-drawer").classList.add("hidden");
    });

    // 拨号按钮
    $("call-audio-btn").addEventListener("click", () => startOutgoingCall("audio"));
    $("call-video-btn").addEventListener("click", () => startOutgoingCall("video"));

    // 点击空白关闭弹窗
    document.addEventListener("click", () => {
      emojiPopup.classList.add("hidden");
      $("mention-popup").classList.add("hidden");
    });
  }

  function setReplyTarget(target) {
    state.replyTarget = target;
    $("reply-target-name").textContent = target.name;
    $("reply-target-preview").textContent = target.preview;
    $("reply-bar").classList.remove("hidden");
    $("msg-input").focus();
  }

  function clearReply() {
    state.replyTarget = null;
    $("reply-bar").classList.add("hidden");
  }

  function sendTextMessage() {
    const input = $("msg-input");
    const content = input.value.trim();
    if (!content || !state.roomWs || state.roomWs.readyState !== WebSocket.OPEN) return;

    const mentions = [];
    const mentionMatches = content.match(/@([^\s]+)/g);
    if (mentionMatches) {
      mentionMatches.forEach((m) => {
        const name = m.slice(1);
        const member = state.roomMembers.find((u) => u.nickname === name || u.username === name);
        if (member) mentions.push(member.uid);
      });
    }

    const payload = {
      event: "send",
      msgType: "text",
      content,
      mentions,
      replyToId: state.replyTarget ? state.replyTarget.id : null
    };

    state.roomWs.send(JSON.stringify(payload));
    input.value = "";
    input.style.height = "auto";
    clearReply();
  }

  function handleImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showToast("请选择有效的图片文件", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const MAX_WIDTH = 1200;
        let w = img.width;
        let h = img.height;
        if (w > MAX_WIDTH) {
          h = Math.round((h * MAX_WIDTH) / w);
          w = MAX_WIDTH;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const base64 = canvas.toDataURL("image/jpeg", 0.75);

        if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
          state.roomWs.send(JSON.stringify({
            event: "send",
            msgType: "image",
            content: base64,
            fileName: file.name
          }));
        }
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  // ---------------- 语音录音 ----------------
  async function toggleVoiceRecorder() {
    if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
      state.mediaRecorder.stop();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.audioChunks = [];
      state.mediaRecorder = new MediaRecorder(stream);

      state.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) state.audioChunks.push(e.data);
      };

      state.mediaRecorder.onstart = () => {
        state.voiceStartTime = Date.now();
        $("voice-bar").classList.remove("hidden");
        state.voiceTimerInterval = setInterval(() => {
          const sec = Math.floor((Date.now() - state.voiceStartTime) / 1000);
          $("voice-timer").textContent = formatDuration(sec);
          if (sec >= 60) cancelVoiceRecorder();
        }, 500);
      };

      state.mediaRecorder.onstop = () => {
        clearInterval(state.voiceTimerInterval);
        stream.getTracks().forEach((t) => t.stop());
      };

      state.mediaRecorder.start();
    } catch {
      showToast("无法获取麦克风权限", "error");
    }
  }

  function cancelVoiceRecorder() {
    if (state.mediaRecorder) {
      try { state.mediaRecorder.stop(); } catch {}
    }
    clearInterval(state.voiceTimerInterval);
    state.audioChunks = [];
    $("voice-bar").classList.add("hidden");
  }

  function sendVoiceMessage() {
    if (!state.mediaRecorder || state.mediaRecorder.state !== "recording") return;

    state.mediaRecorder.onstop = () => {
      clearInterval(state.voiceTimerInterval);
      const audioBlob = new Blob(state.audioChunks, { type: "audio/webm" });
      const reader = new FileReader();
      reader.onload = () => {
        if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
          state.roomWs.send(JSON.stringify({
            event: "send",
            msgType: "audio",
            content: reader.result
          }));
        }
        $("voice-bar").classList.add("hidden");
      };
      reader.readAsDataURL(audioBlob);
    };
    state.mediaRecorder.stop();
  }

  function showMentionPopup(e) {
    e.stopPropagation();
    const popup = $("mention-popup");
    popup.innerHTML = "";

    const allOption = document.createElement("div");
    allOption.className = "mention-option";
    allOption.innerHTML = `<strong>@all</strong> <span style="font-size:12px;color:var(--text-muted);">(全员提醒)</span>`;
    allOption.addEventListener("click", () => {
      $("msg-input").value += "@all ";
      popup.classList.add("hidden");
      $("msg-input").focus();
    });
    popup.appendChild(allOption);

    state.roomMembers.forEach((m) => {
      if (m.uid === state.currentUser.uid) return;
      const opt = document.createElement("div");
      opt.className = "mention-option";
      opt.innerHTML = `
        <div class="avatar" style="width:24px;height:24px;font-size:11px;background-color:${m.avatarColor}">${escapeHtml(m.nickname.charAt(0))}</div>
        <span>${escapeHtml(m.nickname)}</span>
      `;
      opt.addEventListener("click", () => {
        $("msg-input").value += `@${m.nickname} `;
        popup.classList.add("hidden");
        $("msg-input").focus();
      });
      popup.appendChild(opt);
    });

    popup.classList.remove("hidden");
  }

  async function searchRoomHistory() {
    const q = $("room-search-input").value.trim();
    if (!q || !state.activeRoom) return;
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(state.activeRoom.id)}/search?q=${encodeURIComponent(q)}`);
      const resultsEl = $("room-search-results");
      resultsEl.innerHTML = "";
      if (!data.messages || data.messages.length === 0) {
        resultsEl.innerHTML = `<div style="padding:8px;font-size:12px;color:var(--text-muted);">未找到匹配的消息记录</div>`;
      } else {
        data.messages.forEach((m) => {
          const item = document.createElement("div");
          item.className = "search-result-item";
          item.innerHTML = `
            <div class="search-result-meta">${escapeHtml(m.nickname)} · ${formatTime(m.created_at)}</div>
            <div>${escapeHtml(m.content)}</div>
          `;
          item.addEventListener("click", () => {
            const el = $(`msg-${m.id}`);
            if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
          });
          resultsEl.appendChild(item);
        });
      }
      resultsEl.classList.remove("hidden");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  // ---------------- 房间抽屉与管理 ----------------
  async function openRoomInfoDrawer() {
    if (!state.activeRoom) return;
    const drawer = $("info-drawer");
    const content = $("drawer-content");
    content.innerHTML = "";

    const conv = state.conversations.find((c) => c.room_id === state.activeRoom.id);
    const isPinned = conv ? conv.is_pinned : 0;

    const blockPin = document.createElement("div");
    blockPin.className = "drawer-block";
    blockPin.innerHTML = `
      <h4>会话选项</h4>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span>置顶会话</span>
        <button id="drawer-pin-btn" class="btn-secondary" style="font-size:12px;">${isPinned ? "取消置顶" : "置顶"}</button>
      </div>
    `;
    blockPin.querySelector("#drawer-pin-btn").addEventListener("click", async () => {
      try {
        const res = await api(`/api/conversations/${encodeURIComponent(state.activeRoom.id)}/pin`, {
          method: "POST",
          body: JSON.stringify({
            roomType: state.activeRoom.type,
            targetId: state.activeRoom.targetId,
            displayName: state.activeRoom.name,
            avatarColor: state.activeRoom.avatarColor
          })
        });
        showToast(res.isPinned ? "已置顶该会话" : "已取消置顶", "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    content.appendChild(blockPin);

    if (state.activeRoom.type === "group") {
      const g = state.groups.find((x) => x.id === state.activeRoom.targetId);
      const myRole = g ? g.role : "member";

      const blockGroup = document.createElement("div");
      blockGroup.className = "drawer-block";
      blockGroup.innerHTML = `
        <h4>群邀请码</h4>
        <div class="invite-code-box">
          <span>${g?.inviteCode || "--------"}</span>
          <button id="copy-invite-code-btn" class="btn-secondary" style="font-size:12px;">复制</button>
        </div>
      `;
      blockGroup.querySelector("#copy-invite-code-btn").addEventListener("click", () => {
        if (g?.inviteCode) {
          navigator.clipboard.writeText(g.inviteCode);
          showToast("群邀请码已复制到剪贴板！", "success");
        }
      });
      content.appendChild(blockGroup);

      // 群成员列表
      const blockMembers = document.createElement("div");
      blockMembers.className = "drawer-block";
      blockMembers.innerHTML = `<h4>群成员 (${state.roomMembers.length})</h4><div id="drawer-members-list"></div>`;
      const mList = blockMembers.querySelector("#drawer-members-list");

      state.roomMembers.forEach((m) => {
        const mRow = document.createElement("div");
        mRow.className = "member-item";
        mRow.innerHTML = `
          <div class="member-left">
            <div class="avatar" style="width:26px;height:26px;font-size:11px;background-color:${m.avatarColor}">
              ${escapeHtml(m.nickname.charAt(0))}
            </div>
            <span>${escapeHtml(m.nickname)}</span>
            <span class="member-role ${m.role}">${m.role === "owner" ? "群主" : m.role === "admin" ? "管理员" : ""}</span>
          </div>
          <div>
            ${myRole === "owner" && m.uid !== state.currentUser.uid ? `<button class="btn-link kick-btn" style="color:var(--red);">踢出</button>` : ""}
          </div>
        `;
        const kickBtn = mRow.querySelector(".kick-btn");
        if (kickBtn) {
          kickBtn.addEventListener("click", async () => {
            if (confirm(`确定将 ${m.nickname} 移出群聊吗？`)) {
              try {
                await api(`/api/groups/${encodeURIComponent(state.activeRoom.targetId)}/kick`, {
                  method: "POST",
                  body: JSON.stringify({ targetUid: m.uid })
                });
                showToast("已成功移出成员", "success");
                loadGroupMembers(state.activeRoom.targetId);
              } catch (err) {
                showToast(err.message, "error");
              }
            }
          });
        }
        mList.appendChild(mRow);
      });
      content.appendChild(blockMembers);

      // 退出群聊按钮
      const blockLeave = document.createElement("div");
      blockLeave.className = "drawer-block";
      blockLeave.innerHTML = `<button id="leave-group-btn" class="btn-danger full-width">退出此群聊</button>`;
      blockLeave.querySelector("#leave-group-btn").addEventListener("click", async () => {
        if (confirm("确定要退出该群聊吗？")) {
          try {
            await api(`/api/groups/${encodeURIComponent(state.activeRoom.targetId)}/leave`, { method: "POST" });
            showToast("已退出群聊", "info");
            drawer.classList.add("hidden");
            closeRoomView();
            loadGroups();
          } catch (err) {
            showToast(err.message, "error");
          }
        }
      });
      content.appendChild(blockLeave);
    }

    drawer.classList.remove("hidden");
  }

  // ---------------- WebRTC 音视频通话 ----------------
  async function startOutgoingCall(type) {
    if (!state.activeRoom || state.activeRoom.type !== "dm") return;
    state.callType = type;
    state.callPeerUid = state.activeRoom.targetId;
    state.callPeerRoomId = state.activeRoom.id;

    openCallOverlay(state.activeRoom.name, "正在呼叫对方...", type);

    try {
      const iceData = await api("/api/rtc/ice");
      const peer = new RTCPeerConnection({ iceServers: iceData.iceServers });
      state.rtcPeer = peer;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === "video"
      });
      state.localStream = stream;

      if (type === "video") {
        $("local-video").srcObject = stream;
        $("local-video").classList.remove("hidden");
      }

      stream.getTracks().forEach((track) => peer.addTrack(track, stream));

      peer.onicecandidate = (event) => {
        if (event.candidate && state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
          state.roomWs.send(JSON.stringify({
            event: "rtc_candidate",
            candidate: event.candidate
          }));
        }
      };

      peer.ontrack = (event) => {
        if (type === "video") {
          $("remote-video").srcObject = event.streams[0];
          $("remote-video").classList.remove("hidden");
        } else {
          $("remote-audio").srcObject = event.streams[0];
        }
        startCallTimer();
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);

      if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({
          event: "rtc_invite",
          callType: type,
          offer
        }));
      }
    } catch {
      showToast("无法获取音视频媒体设备或呼叫失败", "error");
      closeCallOverlay();
    }
  }

  function handleIncomingCall(data) {
    state.incomingCallData = data;
    $("incoming-call-name").textContent = data.fromName || "好友";
    $("incoming-call-type").textContent = data.callType === "video" ? "邀请你进行视频通话..." : "邀请你进行语音通话...";
    renderAvatar($("incoming-call-avatar"), data.avatarColor, data.fromName);
    $("incoming-call-modal").classList.remove("hidden");
  }

  function closeIncomingModal() {
    $("incoming-call-modal").classList.add("hidden");
    state.incomingCallData = null;
  }

  async function acceptIncomingCall() {
    const data = state.incomingCallData;
    if (!data) return;
    closeIncomingModal();

    state.callType = data.callType;
    state.callPeerUid = data.fromUid;
    state.callPeerRoomId = data.roomId;

    openCallOverlay(data.fromName, "正在接通...", data.callType);

    try {
      const iceData = await api("/api/rtc/ice");
      const peer = new RTCPeerConnection({ iceServers: iceData.iceServers });
      state.rtcPeer = peer;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: data.callType === "video"
      });
      state.localStream = stream;

      if (data.callType === "video") {
        $("local-video").srcObject = stream;
        $("local-video").classList.remove("hidden");
      }

      stream.getTracks().forEach((track) => peer.addTrack(track, stream));

      peer.onicecandidate = (event) => {
        if (event.candidate && state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
          state.roomWs.send(JSON.stringify({
            event: "rtc_candidate",
            candidate: event.candidate
          }));
        }
      };

      peer.ontrack = (event) => {
        if (data.callType === "video") {
          $("remote-video").srcObject = event.streams[0];
          $("remote-video").classList.remove("hidden");
        } else {
          $("remote-audio").srcObject = event.streams[0];
        }
        startCallTimer();
      };

      if (state.activeRoom?.id !== data.roomId) {
        openRoom({
          id: data.roomId,
          type: "dm",
          targetId: data.fromUid,
          name: data.fromName,
          avatarColor: data.avatarColor
        });
      }

      if (data.offer) {
        await peer.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);

        if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
          state.roomWs.send(JSON.stringify({
            event: "rtc_accept",
            answer
          }));
        }
      }
    } catch {
      showToast("接听通话失败", "error");
      closeCallOverlay();
    }
  }

  function handleRtcSignaling(packet) {
    if (packet.event === "rtc_invite") {
      packet.offer = packet.offer || null;
      handleIncomingCall(packet);
    } else if (packet.event === "rtc_accept" && state.rtcPeer) {
      state.rtcPeer.setRemoteDescription(new RTCSessionDescription(packet.answer));
      $("call-status-text").textContent = "已接通";
      if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({ event: "rtc_connected" }));
      }
    } else if (packet.event === "rtc_candidate" && state.rtcPeer) {
      state.rtcPeer.addIceCandidate(new RTCIceCandidate(packet.candidate));
    } else if (packet.event === "rtc_reject" || packet.event === "rtc_hangup") {
      showToast("对方已挂断通话", "info");
      closeIncomingModal();
      closeCallOverlay();
    }
  }

  function openCallOverlay(peerName, statusText, type) {
    $("call-peer-name").textContent = peerName;
    $("call-status-text").textContent = statusText;
    $("call-timer").classList.add("hidden");
    $("call-modal").classList.remove("hidden");

    if (type === "video") {
      $("call-cam-btn").classList.remove("hidden");
    } else {
      $("call-cam-btn").classList.add("hidden");
    }
  }

  function startCallTimer() {
    $("call-status-text").textContent = "通话进行中";
    $("call-timer").classList.remove("hidden");
    state.callStartTime = Date.now();
    state.callTimerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - state.callStartTime) / 1000);
      $("call-timer").textContent = formatDuration(sec);
    }, 1000);
  }

  function closeCallOverlay() {
    clearInterval(state.callTimerInterval);
    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = null;
    }
    if (state.rtcPeer) {
      state.rtcPeer.close();
      state.rtcPeer = null;
    }

    $("call-modal").classList.add("hidden");
    $("remote-video").classList.add("hidden");
    $("local-video").classList.add("hidden");
    $("remote-video").srcObject = null;
    $("local-video").srcObject = null;
    $("remote-audio").srcObject = null;
    state.isMuted = false;
    state.isCamOff = false;
  }

  function initCallControls() {
    $("accept-call-btn").addEventListener("click", acceptIncomingCall);
    $("reject-call-btn").addEventListener("click", () => {
      const data = state.incomingCallData;
      if (data && data.roomId) {
        api("/api/rtc/reject", {
          method: "POST",
          body: JSON.stringify({ roomId: data.roomId })
        }).catch(() => {});
      }
      closeIncomingModal();
    });

    $("call-hangup-btn").addEventListener("click", () => {
      if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({ event: "rtc_hangup" }));
      }
      closeCallOverlay();
    });

    $("call-mute-btn").addEventListener("click", () => {
      if (!state.localStream) return;
      state.isMuted = !state.isMuted;
      state.localStream.getAudioTracks().forEach((t) => (t.enabled = !state.isMuted));
      $("call-mute-btn").classList.toggle("active", state.isMuted);
    });

    $("call-cam-btn").addEventListener("click", () => {
      if (!state.localStream) return;
      state.isCamOff = !state.isCamOff;
      state.localStream.getVideoTracks().forEach((t) => (t.enabled = !state.isCamOff));
      $("call-cam-btn").classList.toggle("active", state.isCamOff);
    });
  }

  // ---------------- 个人设置与【离线推送配置】 ----------------
  function initProfileAndPushModal() {
    $("open-profile-btn").addEventListener("click", openProfileModal);
    $("open-profile-trigger").addEventListener("click", openProfileModal);

    // 设置 Tab 切换 (基本资料 vs 离线推送)
    $$("[data-profile-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$("[data-profile-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (btn.dataset.profileTab === "basic") {
          $("profile-panel-basic").classList.remove("hidden");
          $("profile-panel-push").classList.add("hidden");
        } else {
          $("profile-panel-basic").classList.add("hidden");
          $("profile-panel-push").classList.remove("hidden");
        }
      });
    });

    // 渲染颜色选择器
    const colorPicker = $("profile-color-picker");
    colorPicker.innerHTML = AVATAR_COLORS.map(
      (c) => `<div class="color-swatch clickable" style="background-color:${c}" data-color="${c}"></div>`
    ).join("");

    colorPicker.addEventListener("click", (e) => {
      const color = e.target.dataset.color;
      if (color) {
        $$(".color-swatch").forEach((s) => s.classList.remove("active"));
        e.target.classList.add("active");
        $("profile-avatar-preview").style.backgroundColor = color;
      }
    });

    // 头像图片选择
    $("profile-upload-avatar-btn").addEventListener("click", () => $("profile-avatar-input").click());
    $("profile-avatar-input").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const preview = $("profile-avatar-preview");
        preview.innerHTML = `<img src="${ev.target.result}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`;
        preview.dataset.avatarUrl = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    $("profile-clear-avatar-btn").addEventListener("click", () => {
      const preview = $("profile-avatar-preview");
      preview.innerHTML = (state.currentUser?.nickname || "U").charAt(0).toUpperCase();
      preview.dataset.avatarUrl = "";
    });

    // 主题切换
    $("theme-dark-opt").addEventListener("click", () => setTheme("dark"));
    $("theme-light-opt").addEventListener("click", () => setTheme("light"));
    $("theme-toggle-btn").addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "dark";
      setTheme(current === "dark" ? "light" : "dark");
    });

    // 保存资料
    $("save-profile-btn").addEventListener("click", async () => {
      const nickname = $("profile-nickname-input").value.trim();
      const activeColor = document.querySelector(".color-swatch.active")?.dataset.color || state.currentUser?.avatarColor;
      const avatarUrl = $("profile-avatar-preview").dataset.avatarUrl || "";

      try {
        const res = await api("/api/auth/profile", {
          method: "POST",
          body: JSON.stringify({ nickname, avatarColor: activeColor, avatarUrl })
        });
        state.currentUser = res.user;
        state.token = res.token;
        localStorage.setItem("token", res.token);
        renderMyProfile();
        showToast("个人资料已更新！", "success");
        $("profile-modal").classList.add("hidden");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // 注销账号弹窗
    $("open-delete-account-btn").addEventListener("click", () => {
      $("delete-account-modal").classList.remove("hidden");
    });
    $("confirm-delete-account-btn").addEventListener("click", async () => {
      const pwd = $("delete-account-password").value;
      if (!pwd) {
        showToast("请输入密码以确认注销", "error");
        return;
      }
      try {
        await api("/api/auth/delete-account", {
          method: "POST",
          body: JSON.stringify({ password: pwd })
        });
        $("delete-account-modal").classList.add("hidden");
        handleLogout("账号已永久注销！");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // 离线推送渠道切换与表单事件
    $("push-channel-select").addEventListener("change", (e) => {
      renderPushFormFields(e.target.value);
    });

    $("save-push-btn").addEventListener("click", savePushConfig);
    $("test-push-btn").addEventListener("click", testCurrentPushConfig);
  }

  function setTheme(theme) {
    if (theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
      $("theme-light-opt")?.classList.add("active");
      $("theme-dark-opt")?.classList.remove("active");
      $("theme-toggle-btn").textContent = "☀️";
    } else {
      document.documentElement.removeAttribute("data-theme");
      $("theme-dark-opt")?.classList.add("active");
      $("theme-light-opt")?.classList.remove("active");
      $("theme-toggle-btn").textContent = "🌙";
    }
    localStorage.setItem("theme", theme);
  }

  function openProfileModal() {
    if (!state.currentUser) return;
    $("profile-nickname-input").value = state.currentUser.nickname;
    renderAvatar($("profile-avatar-preview"), state.currentUser.avatarColor, state.currentUser.nickname, state.currentUser.avatarUrl);
    $("profile-avatar-preview").dataset.avatarUrl = state.currentUser.avatarUrl || "";

    $$(".color-swatch").forEach((s) => {
      s.classList.toggle("active", s.dataset.color === state.currentUser.avatarColor);
    });

    $("profile-modal").classList.remove("hidden");
  }

  // 渲染推送专属动态输入项
  function renderPushFormFields(channel, currentValues = {}) {
    const container = $("push-dynamic-inputs");
    container.innerHTML = "";
    const fields = PUSH_CHANNEL_FIELDS[channel] || [];

    fields.forEach((f) => {
      const group = document.createElement("div");
      group.className = "form-group";
      const val = currentValues[f.key] !== undefined ? currentValues[f.key] : "";

      if (f.type === "select") {
        group.innerHTML = `
          <label>${escapeHtml(f.label)}</label>
          <select id="push-field-${f.key}">
            ${f.options.map((opt) => `<option value="${opt.value}" ${val === opt.value ? "selected" : ""}>${escapeHtml(opt.label)}</option>`).join("")}
          </select>
        `;
      } else if (f.type === "textarea") {
        group.innerHTML = `
          <label>${escapeHtml(f.label)}</label>
          <textarea id="push-field-${f.key}" rows="3" placeholder="${escapeHtml(f.placeholder || "")}">${escapeHtml(val)}</textarea>
        `;
      } else {
        group.innerHTML = `
          <label>${escapeHtml(f.label)}</label>
          <input type="text" id="push-field-${f.key}" value="${escapeHtml(val)}" placeholder="${escapeHtml(f.placeholder || "")}" />
        `;
      }
      container.appendChild(group);
    });
  }

  // 获取当前表单收集到的推送配置
  function gatherPushConfigFromForm() {
    const channel = $("push-channel-select").value;
    const fields = PUSH_CHANNEL_FIELDS[channel] || [];
    const config = {};
    for (const f of fields) {
      const input = $(`push-field-${f.key}`);
      if (input) {
        config[f.key] = input.value.trim();
      }
    }
    return {
      enabled: $("push-enabled-toggle").checked,
      channel,
      config
    };
  }

  async function loadPushConfig() {
    try {
      const data = await api("/api/push/config");
      state.pushConfig = data;
      $("push-enabled-toggle").checked = Boolean(data.enabled);
      $("push-channel-select").value = data.channel || "bark";
      renderPushFormFields(data.channel || "bark", data.config || {});
    } catch {}
  }

  async function savePushConfig() {
    const payload = gatherPushConfigFromForm();
    const btn = $("save-push-btn");
    btn.disabled = true;
    btn.textContent = "保存中...";
    try {
      await api("/api/push/config", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      state.pushConfig = payload;
      showToast("离线推送设置已成功保存！", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "保存推送设置";
    }
  }

  async function testCurrentPushConfig() {
    const payload = gatherPushConfigFromForm();
    const btn = $("test-push-btn");
    btn.disabled = true;
    btn.textContent = "测试中...";
    try {
      const res = await api("/api/push/test", {
        method: "POST",
        body: JSON.stringify({
          channel: payload.channel,
          config: payload.config
        })
      });
      showToast(res.message || "测试推送发送成功！", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "发送测试消息";
    }
  }

  // ---------------- 添加好友与建群弹窗 ----------------
  function initModals() {
    // 关闭所有模态框按钮
    $$(".close-modal-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const modalId = btn.dataset.close;
        if (modalId) $(modalId)?.classList.add("hidden");
      });
    });

    // 点击灯箱关闭
    $("image-modal").addEventListener("click", () => {
      $("image-modal").classList.add("hidden");
    });

    // 加好友
    $("open-add-friend-btn").addEventListener("click", () => {
      $("add-friend-modal").classList.remove("hidden");
      $("user-search-results").innerHTML = "";
    });

    $("user-search-btn").addEventListener("click", async () => {
      const q = $("user-search-input").value.trim();
      if (!q) return;
      try {
        const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
        const resultsEl = $("user-search-results");
        resultsEl.innerHTML = "";
        if (!data.users || data.users.length === 0) {
          resultsEl.innerHTML = `<div style="padding:12px;color:var(--text-muted);font-size:13px;text-align:center;">未找到匹配的用户</div>`;
          return;
        }
        data.users.forEach((u) => {
          const item = document.createElement("div");
          item.className = "list-item";
          item.innerHTML = `
            <div class="avatar" style="background-color:${u.avatar_color}">${escapeHtml(u.nickname.charAt(0))}</div>
            <div class="item-body">
              <div class="item-top"><span class="item-name">${escapeHtml(u.nickname)}</span></div>
              <div class="item-bottom"><span class="item-preview">@${escapeHtml(u.username)}</span></div>
            </div>
            <button class="btn-primary add-user-btn" style="padding:4px 10px;font-size:12px;">+ 添加</button>
          `;
          item.querySelector(".add-user-btn").addEventListener("click", async () => {
            try {
              const res = await api("/api/friends/request", {
                method: "POST",
                body: JSON.stringify({ targetId: u.id })
              });
              showToast(res.message || "好友申请已发送", "success");
            } catch (err) {
              showToast(err.message, "error");
            }
          });
          resultsEl.appendChild(item);
        });
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // 群聊模态框
    $("open-group-modal-btn").addEventListener("click", () => {
      $("group-modal").classList.remove("hidden");
    });

    // 创建群聊
    $("create-group-btn").addEventListener("click", async () => {
      const name = $("create-group-name").value.trim();
      const notice = $("create-group-notice").value.trim();
      if (!name) {
        showToast("请输入群聊名称", "error");
        return;
      }
      try {
        const res = await api("/api/groups", {
          method: "POST",
          body: JSON.stringify({ name, notice })
        });
        showToast(`群聊「${res.group.name}」创建成功！`, "success");
        $("group-modal").classList.add("hidden");
        $("create-group-name").value = "";
        $("create-group-notice").value = "";
        loadGroups();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // 邀请码入群
    $("join-group-btn").addEventListener("click", async () => {
      const inviteCode = $("join-group-code").value.trim();
      if (!inviteCode) {
        showToast("请输入群邀请码", "error");
        return;
      }
      try {
        const res = await api("/api/groups/join", {
          method: "POST",
          body: JSON.stringify({ inviteCode })
        });
        showToast(`成功加入群聊「${res.group.name}」！`, "success");
        $("group-modal").classList.add("hidden");
        $("join-group-code").value = "";
        loadGroups();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  // ---------------- 全局启动初始化 ----------------
  document.addEventListener("DOMContentLoaded", () => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) setTheme(savedTheme);

    initAuth();
    initSidebarTabs();
    initComposer();
    initCallControls();
    initProfileAndPushModal();
    initModals();
  });
})();
