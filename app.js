(() => {
  "use strict";

  const EMOJIS = [
    "😀", "😂", "🥰", "😎", "🤔", "😭", "😡", "🥳",
    "👍", "👎", "👏", "🙏", "🔥", "🎉", "❤️", "💔",
    "✨", "💯", "🚀", "👀", "🤝", "☕", "🍻", "🎈"
  ];

  const AVATAR_COLORS = [
    "#5865F2", "#3BA55C", "#FAA61A", "#ED4245",
    "#EB459E", "#00AFF4", "#9B59B6", "#1ABC9C"
  ];

  const RTC_CONFIG = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun.cloudflare.com:3478" }
    ]
  };

  // 10 种离线推送渠道表单字段配置
  const PUSH_CHANNEL_FIELDS = {
    bark: [
      { key: "deviceKey", label: "Device Key (必填)", type: "text", placeholder: "例如: bArK_kEy_xxx", required: true },
      { key: "serverUrl", label: "Bark 服务器地址", type: "text", placeholder: "留空默认: https://api.day.app" },
      { key: "group", label: "推送分组", type: "text", placeholder: "留空默认: EdgeChat" },
      { key: "sound", label: "推送铃声", type: "text", placeholder: "例如: minuet / chime / glass" }
    ],
    pushplus: [
      { key: "token", label: "PushPlus Token (必填)", type: "text", placeholder: "微信一对一推送 Token", required: true },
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
      { key: "webhookUrl", label: "钉钉机器人 Webhook (必填)", type: "text", placeholder: "https://oapi.dingtalk.com/robot/send?access_token=xxx", required: true },
      { key: "secret", label: "加签密钥 Secret (选填)", type: "text", placeholder: "SECxxxxxx (若机器人开启了加签安全设置)" }
    ],
    wecom: [
      { key: "webhookUrl", label: "企业微信 Webhook 地址或 Key (必填)", type: "text", placeholder: "完整 Webhook 地址或 key 字符串", required: true }
    ],
    feishu: [
      { key: "webhookUrl", label: "飞书机器人 Webhook (必填)", type: "text", placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/xxx", required: true },
      { key: "secret", label: "安全校验 Secret (选填)", type: "text", placeholder: "飞书机器人加签密钥" }
    ],
    discord: [
      { key: "webhookUrl", label: "Discord Webhook (必填)", type: "text", placeholder: "https://discord.com/api/webhooks/xxx/xxx", required: true }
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
      { key: "fromEmail", label: "发件人邮箱 (选填)", type: "text", placeholder: "EdgeChat <onboarding@resend.dev> (留空使用默认)" },
      { key: "serviceUrl", label: "邮件服务 REST 接口", type: "text", placeholder: "留空默认: https://api.resend.com/emails" }
    ]
  };

  const state = {
    token: localStorage.getItem("edgechat_token") || "",
    theme: localStorage.getItem("edgechat_theme") || "dark",
    requireInviteCode: false,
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

  const pushConfigDraft = {
    enabled: false,
    channel: "bark",
    config: {},
  };

  const voiceState = {
    recorder: null,
    stream: null,
    chunks: [],
    timer: null,
    seconds: 0,
    cancelled: false,
  };

  const profileDraft = {
    avatarColor: "#5865F2",
    avatarUrl: "",
  };

  const rtcState = {
    active: false,
    pc: null,
    localStream: null,
    iceServers: RTC_CONFIG.iceServers,
    callType: "audio",
    roomId: "",
    peerUid: "",
    peerName: "",
    peerColor: "#5865F2",
    peerAvatarUrl: "",
    pendingAccept: false,
    pendingIce: [],
    muted: false,
    camOff: false,
    timer: null,
    seconds: 0,
    incoming: null,
    ringTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // 工具与主题函数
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

  function formatDuration(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function showToast(msg, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    $("toast-container").appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function playNotifyBeep(freq = 880) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } catch {
      // ignore
    }
  }

  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    localStorage.setItem("edgechat_theme", state.theme);
    if (state.theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
      $("theme-toggle-btn").textContent = "🌙";
    } else {
      document.documentElement.removeAttribute("data-theme");
      $("theme-toggle-btn").textContent = "☀️";
    }
    $("theme-dark-opt").classList.toggle("active", state.theme === "dark");
    $("theme-light-opt").classList.toggle("active", state.theme === "light");
  }

  function getUserAvatarUrl(uid) {
    if (!uid) return "";
    if (state.user && uid === state.user.uid) return state.user.avatarUrl || "";
    const f = state.friends.find((x) => x.uid === uid);
    if (f && f.avatarUrl) return f.avatarUrl;
    const m = state.groupMembers.find((x) => x.uid === uid);
    if (m && m.avatarUrl) return m.avatarUrl;
    return "";
  }

  function renderAvatarHtml(nickname, color, avatarUrl) {
    if (avatarUrl) {
      return `<img src="${escapeHtml(avatarUrl)}" alt="avatar" />`;
    }
    return escapeHtml((nickname || "U")[0]?.toUpperCase() || "U");
  }

  function setAvatarElement(el, nickname, color, avatarUrl) {
    el.style.backgroundColor = color || "#5865F2";
    if (avatarUrl) {
      el.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="avatar" />`;
    } else {
      el.textContent = (nickname || "U")[0]?.toUpperCase() || "U";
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
  // 离线推送设置：双重回显（本地缓存 0ms 回填 + 云端 D1 校验）
  // =========================================================================
  function renderPushFormFields(channel, currentValues = {}) {
    const container = $("push-dynamic-inputs");
    if (!container) return;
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

  function gatherPushConfigFromInputs() {
    const channel = $("push-channel-select")?.value || "bark";
    const fields = PUSH_CHANNEL_FIELDS[channel] || [];
    const config = {};
    for (const f of fields) {
      const el = $(`push-field-${f.key}`);
      if (el) {
        config[f.key] = el.value.trim();
      }
    }
    return {
      enabled: Boolean($("push-enabled-toggle")?.checked),
      channel,
      config,
    };
  }

  function syncPushConfigToDom() {
    if ($("push-enabled-toggle")) {
      $("push-enabled-toggle").checked = pushConfigDraft.enabled;
    }
    if ($("push-channel-select")) {
      $("push-channel-select").value = pushConfigDraft.channel;
    }
    renderPushFormFields(pushConfigDraft.channel, pushConfigDraft.config);
  }

  async function loadPushConfig() {
    try {
      const local = localStorage.getItem("edgechat_push_config");
      if (local) {
        const parsed = JSON.parse(local);
        pushConfigDraft.enabled = Boolean(parsed.enabled);
        pushConfigDraft.channel = parsed.channel || "bark";
        pushConfigDraft.config = parsed.config || {};
        syncPushConfigToDom();
      }
    } catch {}

    try {
      const data = await api("/api/push/config");
      if (data && typeof data.enabled !== "undefined") {
        pushConfigDraft.enabled = Boolean(data.enabled);
        pushConfigDraft.channel = data.channel || "bark";
        pushConfigDraft.config = data.config || {};
        localStorage.setItem("edgechat_push_config", JSON.stringify(pushConfigDraft));
        syncPushConfigToDom();
      }
    } catch {}
  }

  async function savePushConfig() {
    const payload = gatherPushConfigFromInputs();
    const btn = $("save-push-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "保存中...";
    }
    try {
      await api("/api/push/config", {
        method: "POST",
        body: payload,
      });
      pushConfigDraft.enabled = payload.enabled;
      pushConfigDraft.channel = payload.channel;
      pushConfigDraft.config = payload.config;
      localStorage.setItem("edgechat_push_config", JSON.stringify(payload));
      syncPushConfigToDom();
      showToast("离线推送设置已成功保存！", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "保存推送设置";
      }
    }
  }

  async function testPushConfig() {
    const payload = gatherPushConfigFromInputs();
    const btn = $("test-push-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "测试中...";
    }
    try {
      const res = await api("/api/push/test", {
        method: "POST",
        body: {
          channel: payload.channel,
          config: payload.config,
        },
      });
      showToast(res.message || "测试消息发送成功！", "success");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "发送测试消息";
      }
    }
  }

  function switchProfileTab(tabName) {
    document.querySelectorAll("[data-profile-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.profileTab === tabName);
    });
    if ($("profile-panel-basic")) {
      $("profile-panel-basic").classList.toggle("hidden", tabName !== "basic");
    }
    if ($("profile-panel-push")) {
      $("profile-panel-push").classList.toggle("hidden", tabName !== "push");
      if (tabName === "push") {
        syncPushConfigToDom();
      }
    }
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
        const isReg = state.authMode === "register";
        $("nickname-group").classList.toggle("hidden", !isReg);
        $("register-code-group").classList.toggle("hidden", !isReg || !state.requireInviteCode);
        $("auth-submit-btn").textContent = isReg ? "注册并登录" : "立即登录";
        $("auth-error").classList.add("hidden");
      });
    });

    $("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = $("auth-username").value.trim();
      const nickname = $("auth-nickname").value.trim();
      const password = $("auth-password").value;
      const inviteCode = $("auth-invite-code").value.trim();
      const errBox = $("auth-error");
      errBox.classList.add("hidden");

      try {
        $("auth-submit-btn").disabled = true;
        const endpoint = state.authMode === "login" ? "/api/auth/login" : "/api/auth/register";
        const payload =
          state.authMode === "login"
            ? { username, password }
            : { username, nickname, password, inviteCode };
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
    endCallCleanup(true);
    hideIncomingCall();
    state.token = "";
    state.user = null;
    state.activeRoom = null;
    state.conversations = [];
    state.friends = [];
    state.friendRequests = [];
    state.groups = [];
    localStorage.removeItem("edgechat_token");
    closeAllSockets();
    $("profile-modal").classList.add("hidden");
    $("delete-account-modal").classList.add("hidden");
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
    if (rtcState.active && !rtcState.pendingAccept) {
      endCallCleanup(true);
    }
    clearInterval(state.roomPingTimer);
    clearTimeout(state.roomReconnectTimer);
    if (state.roomWs) {
      state.roomWs.onclose = null;
      state.roomWs.close();
      state.roomWs = null;
    }
    state.activeRoom = null;
    $("room-search-bar").classList.add("hidden");
    $("info-drawer").classList.add("hidden");
    $("chat-view").classList.add("hidden");
    $("empty-state").classList.remove("hidden");
    $("app-screen").classList.remove("mobile-chat-open");
  }

  function renderMyProfileHeader() {
    if (!state.user) return;
    setAvatarElement($("my-avatar"), state.user.nickname, state.user.avatarColor, state.user.avatarUrl);
    $("my-nickname").textContent = state.user.nickname;
    $("my-username").textContent = `@${state.user.username}`;
  }

  async function enterApp() {
    $("auth-screen").classList.add("hidden");
    $("app-screen").classList.remove("hidden");
    renderMyProfileHeader();

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    connectInboxWs();
    await Promise.all([loadFriends(), loadGroups()]);
    renderSidebar();
    loadPushConfig();
  }

  // =========================================================================
  // 个人设置（改昵称、改头像、主题、离线推送、注销入口）
  // =========================================================================
  function openProfileModal() {
    if (!state.user) return;
    profileDraft.avatarColor = state.user.avatarColor || "#5865F2";
    profileDraft.avatarUrl = state.user.avatarUrl || "";
    $("profile-nickname-input").value = state.user.nickname;
    updateProfilePreview();
    renderColorPicker();

    switchProfileTab("basic");
    loadPushConfig();

    $("profile-modal").classList.remove("hidden");
  }

  function updateProfilePreview() {
    const nick = $("profile-nickname-input").value.trim() || state.user?.nickname || "U";
    setAvatarElement($("profile-avatar-preview"), nick, profileDraft.avatarColor, profileDraft.avatarUrl);
  }

  function renderColorPicker() {
    const box = $("profile-color-picker");
    box.innerHTML = "";
    AVATAR_COLORS.forEach((col) => {
      const btn = document.createElement("button");
      btn.className = `color-swatch ${profileDraft.avatarColor === col ? "active" : ""}`;
      btn.style.backgroundColor = col;
      btn.onclick = () => {
        profileDraft.avatarColor = col;
        renderColorPicker();
        updateProfilePreview();
      };
      box.appendChild(btn);
    });
  }

  async function compressAvatarFile(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
        if (dataUrl.length > 140_000) {
          reject(new Error("头像压缩后仍过大"));
        } else {
          resolve(dataUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error("图片读取失败"));
      };
      img.src = objUrl;
    });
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
          const existing = state.conversations.find((c) => c.room_id === conv.room_id);
          if (existing && typeof conv.is_pinned !== "number") {
            conv.is_pinned = existing.is_pinned || 0;
          }
          state.conversations = state.conversations.filter((c) => c.room_id !== conv.room_id);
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

        case "conversation_pinned": {
          const updated = pkt.data;
          const idx = state.conversations.findIndex((c) => c.room_id === updated.room_id);
          if (idx >= 0) {
            state.conversations[idx].is_pinned = updated.is_pinned;
          } else {
            state.conversations.push(updated);
          }
          renderSidebar();
          if (!$("info-drawer").classList.contains("hidden")) renderDrawer();
          break;
        }

        case "conversation_removed": {
          state.conversations = state.conversations.filter((c) => c.room_id !== pkt.roomId);
          if (state.activeRoom && state.activeRoom.roomId === pkt.roomId) {
            showToast("会话已结束（对方已解除好友、注销账号或已离开群聊）", "info");
            closeActiveRoom();
          }
          renderSidebar();
          break;
        }

        case "account_deleted":
          showToast("账号已永久注销", "info");
          logout();
          break;

        case "unread_cleared": {
          const c = state.conversations.find((x) => x.room_id === pkt.roomId);
          if (c) {
            c.unread_count = 0;
            c.mention_count = 0;
            renderSidebar();
          }
          break;
        }

        case "incoming_call":
          handleIncomingCall(pkt);
          break;

        case "call_ended":
          if (rtcState.incoming && rtcState.incoming.roomId === pkt.roomId) {
            hideIncomingCall();
            showToast("对方已取消通话", "info");
          }
          break;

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
      const sorted = [...state.conversations].sort((a, b) => {
        const pinDiff = (b.is_pinned || 0) - (a.is_pinned || 0);
        if (pinDiff !== 0) return pinDiff;
        return (b.last_time || 0) - (a.last_time || 0);
      });
      const filtered = sorted.filter((c) => c.display_name.toLowerCase().includes(keyword));
      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="list-section-title">暂无会话，去好友或群聊tab发起对话</div>`;
        return;
      }
      filtered.forEach((c) => {
        const div = document.createElement("div");
        const isActive = state.activeRoom?.roomId === c.room_id;
        div.className = `list-item ${isActive ? "active" : ""} ${c.is_pinned ? "pinned" : ""}`;
        const mentionHtml = c.mention_count > 0 ? `<span class="item-mention">[有人@你]</span>` : "";
        const badgeHtml = c.unread_count > 0 ? `<span class="badge">${c.unread_count}</span>` : "";
        const pinHtml = c.is_pinned ? `<span class="pin-tag">📌</span>` : "";

        let avatarInner = "";
        if (c.room_type === "group") {
          avatarInner = "#";
        } else {
          const friend = state.friends.find((f) => f.uid === c.target_id);
          avatarInner = renderAvatarHtml(c.display_name, c.avatar_color, friend?.avatarUrl || "");
        }

        div.innerHTML = `
          <div class="avatar" style="background:${escapeHtml(c.avatar_color)}">${avatarInner}</div>
          <div class="item-body">
            <div class="item-top">
              <span class="item-name">${pinHtml}${escapeHtml(c.display_name)}</span>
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
          const friend = c.room_type === "dm" ? state.friends.find((f) => f.uid === c.target_id) : null;
          openRoom({
            type: c.room_type,
            targetId: c.target_id,
            name: grp ? grp.name : friend ? friend.nickname : c.display_name,
            avatarColor: friend?.avatarColor || c.avatar_color,
            avatarUrl: friend?.avatarUrl || "",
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
            <div class="avatar" style="background:${escapeHtml(req.avatarColor)}">${renderAvatarHtml(req.nickname, req.avatarColor, req.avatarUrl)}</div>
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
            <div class="avatar" style="background:${escapeHtml(f.avatarColor)}">${renderAvatarHtml(f.nickname, f.avatarColor, f.avatarUrl)}</div>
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
              avatarUrl: f.avatarUrl || "",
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
  async function openRoom({ type, targetId, name, avatarColor, avatarUrl = "", notice = "", inviteCode = "" }) {
    stopVoiceRecording(true);
    if (rtcState.active && !rtcState.pendingAccept) {
      endCallCleanup(true);
    }

    const roomId = type === "dm" ? makeDmRoomId(state.user.uid, targetId) : makeGroupRoomId(targetId);

    state.activeRoom = { roomId, type, targetId, name, avatarColor, avatarUrl, notice, inviteCode };
    state.messages = [];
    state.hasMoreHistory = true;
    state.onlineUsers = [];
    state.groupMembers = [];
    state.peerReadId = 0;
    state.roomRetry = 0;
    clearReply();
    $("info-drawer").classList.add("hidden");
    $("room-search-bar").classList.add("hidden");
    $("room-search-results").classList.add("hidden");
    $("room-search-input").value = "";

    $("empty-state").classList.add("hidden");
    $("chat-view").classList.remove("hidden");
    $("app-screen").classList.add("mobile-chat-open");

    if (type === "group") {
      setAvatarElement($("room-avatar"), "#", avatarColor || "#3BA55C", "");
    } else {
      setAvatarElement($("room-avatar"), name, avatarColor, avatarUrl);
    }
    $("room-title").textContent = name;
    $("room-subtitle").textContent = "正在连接...";
    $("mention-btn").classList.toggle("hidden", type !== "group");
    $("call-audio-btn").classList.toggle("hidden", type !== "dm");
    $("call-video-btn").classList.toggle("hidden", type !== "dm");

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
      renderMessages(false);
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

      if (rtcState.active && rtcState.pendingAccept && rtcState.roomId === roomId) {
        rtcState.pendingAccept = false;
        ws.send(JSON.stringify({ event: "rtc_accept", callType: rtcState.callType }));
      }
    };

    ws.onmessage = (e) => {
      const pkt = JSON.parse(e.data);
      if (!state.activeRoom || state.activeRoom.roomId !== roomId) return;

      if (typeof pkt.event === "string" && pkt.event.startsWith("rtc_")) {
        handleRoomRtcSignal(pkt);
        return;
      }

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

        case "history_cleared": {
          state.messages = [];
          state.hasMoreHistory = false;
          $("load-more-btn").classList.add("hidden");
          renderMessages(true);
          showToast("当前房间聊天记录已清空", "info");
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
          showToast("你已离开或被移出该聊天", "error");
          state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
          closeActiveRoom();
          loadGroups();
          loadFriends();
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
        // 断网重连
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
  // WebRTC 1对1 实时语音 / 视频通话
  // =========================================================================
  async function refreshIceServers() {
    try {
      const data = await api("/api/rtc/ice");
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        rtcState.iceServers = data.iceServers;
        return;
      }
    } catch {
      // 降级使用默认 STUN
    }
    rtcState.iceServers = RTC_CONFIG.iceServers;
  }

  async function startCall(callType) {
    if (!state.activeRoom || state.activeRoom.type !== "dm") return;
    if (!state.roomWs || state.roomWs.readyState !== WebSocket.OPEN) {
      showToast("连接未就绪，请稍候", "error");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      showToast("当前浏览器不支持音视频通话", "error");
      return;
    }
    if (rtcState.active) return;

    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === "video",
        }),
        refreshIceServers(),
      ]);

      rtcState.active = true;
      rtcState.callType = callType;
      rtcState.localStream = stream;
      rtcState.roomId = state.activeRoom.roomId;
      rtcState.peerUid = state.activeRoom.targetId;
      rtcState.peerName = state.activeRoom.name;
      rtcState.peerColor = state.activeRoom.avatarColor;
      rtcState.peerAvatarUrl = state.activeRoom.avatarUrl || "";
      rtcState.pendingAccept = false;
      rtcState.pendingIce = [];
      rtcState.muted = false;
      rtcState.camOff = false;

      showCallOverlay("正在呼叫对方...");
      state.roomWs.send(JSON.stringify({ event: "rtc_invite", callType }));
    } catch (err) {
      showToast("无法获取麦克风/摄像头权限: " + (err.message || err), "error");
    }
  }

  function handleIncomingCall(pkt) {
    if (rtcState.active) {
      api("/api/rtc/reject", { method: "POST", body: { roomId: pkt.roomId } }).catch(() => {});
      return;
    }
    rtcState.incoming = {
      roomId: pkt.roomId,
      fromUid: pkt.fromUid,
      fromName: pkt.fromName,
      avatarColor: pkt.avatarColor || "#5865F2",
      avatarUrl: getUserAvatarUrl(pkt.fromUid),
      callType: pkt.callType === "video" ? "video" : "audio",
    };

    setAvatarElement(
      $("incoming-call-avatar"),
      rtcState.incoming.fromName,
      rtcState.incoming.avatarColor,
      rtcState.incoming.avatarUrl
    );
    $("incoming-call-name").textContent = rtcState.incoming.fromName;
    $("incoming-call-type").textContent =
      rtcState.incoming.callType === "video" ? "邀请你进行视频通话..." : "邀请你进行语音通话...";
    $("incoming-call-modal").classList.remove("hidden");

    clearInterval(rtcState.ringTimer);
    playNotifyBeep(660);
    rtcState.ringTimer = setInterval(() => playNotifyBeep(660), 2000);
  }

  function hideIncomingCall() {
    clearInterval(rtcState.ringTimer);
    rtcState.incoming = null;
    $("incoming-call-modal").classList.add("hidden");
  }

  async function acceptIncomingCall() {
    const inc = rtcState.incoming;
    if (!inc) return;
    hideIncomingCall();

    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      showToast("当前浏览器不支持音视频通话", "error");
      return;
    }

    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: true,
          video: inc.callType === "video",
        }),
        refreshIceServers(),
      ]);

      rtcState.active = true;
      rtcState.callType = inc.callType;
      rtcState.localStream = stream;
      rtcState.roomId = inc.roomId;
      rtcState.peerUid = inc.fromUid;
      rtcState.peerName = inc.fromName;
      rtcState.peerColor = inc.avatarColor;
      rtcState.peerAvatarUrl = inc.avatarUrl;
      rtcState.pendingIce = [];
      rtcState.muted = false;
      rtcState.camOff = false;

      showCallOverlay("正在连接通话...");

      if (state.activeRoom?.roomId === inc.roomId && state.roomWs?.readyState === WebSocket.OPEN) {
        rtcState.pendingAccept = false;
        state.roomWs.send(JSON.stringify({ event: "rtc_accept", callType: inc.callType }));
      } else {
        rtcState.pendingAccept = true;
        await openRoom({
          type: "dm",
          targetId: inc.fromUid,
          name: inc.fromName,
          avatarColor: inc.avatarColor,
          avatarUrl: inc.avatarUrl,
        });
      }
    } catch (err) {
      showToast("无法开启麦克风/摄像头: " + (err.message || err), "error");
      api("/api/rtc/reject", { method: "POST", body: { roomId: inc.roomId } }).catch(() => {});
    }
  }

  async function rejectIncomingCall() {
    const inc = rtcState.incoming;
    if (!inc) return;
    hideIncomingCall();

    if (state.activeRoom?.roomId === inc.roomId && state.roomWs?.readyState === WebSocket.OPEN) {
      state.roomWs.send(JSON.stringify({ event: "rtc_reject" }));
    } else {
      api("/api/rtc/reject", { method: "POST", body: { roomId: inc.roomId } }).catch(() => {});
    }
  }

  function createPeerConnection() {
    if (rtcState.pc) {
      rtcState.pc.close();
    }
    const pc = new RTCPeerConnection({
      iceServers: rtcState.iceServers || RTC_CONFIG.iceServers,
    });
    rtcState.pc = pc;

    if (rtcState.localStream) {
      rtcState.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, rtcState.localStream);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && state.roomWs?.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({ event: "rtc_ice", candidate: e.candidate }));
      }
    };

    pc.ontrack = (e) => {
      const [remoteStream] = e.streams;
      if (!remoteStream) return;
      if (rtcState.callType === "video") {
        $("remote-video").srcObject = remoteStream;
      } else {
        $("remote-audio").srcObject = remoteStream;
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
        onCallConnected();
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        onCallConnected();
      } else if (pc.connectionState === "failed") {
        showToast("通话连接失败（可能受限于网络防火墙）", "error");
        endCallCleanup(true);
      }
    };

    return pc;
  }

  function onCallConnected() {
    $("call-status-text").textContent = "通话中";
    $("call-timer").classList.remove("hidden");
    if (rtcState.callType === "video") {
      $("remote-video").classList.remove("hidden");
      $("call-audio-stage").classList.add("hidden");
    }
    if (!rtcState.timer) {
      if (state.roomWs && state.roomWs.readyState === WebSocket.OPEN) {
        state.roomWs.send(JSON.stringify({ event: "rtc_connected" }));
      }
      rtcState.seconds = 0;
      $("call-timer").textContent = "00:00";
      rtcState.timer = setInterval(() => {
        rtcState.seconds += 1;
        $("call-timer").textContent = formatDuration(rtcState.seconds);
      }, 1000);
    }
  }

  async function handleRoomRtcSignal(pkt) {
    switch (pkt.event) {
      case "rtc_invite":
        handleIncomingCall(pkt);
        break;

      case "rtc_accept": {
        if (!rtcState.active) return;
        $("call-status-text").textContent = "对方已接听，连接中...";
        const pc = createPeerConnection();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        state.roomWs.send(
          JSON.stringify({ event: "rtc_offer", sdp: offer, callType: rtcState.callType })
        );
        break;
      }

      case "rtc_offer": {
        if (!rtcState.active) return;
        const pc = createPeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(pkt.sdp));
        for (const c of rtcState.pendingIce) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        rtcState.pendingIce = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        state.roomWs.send(JSON.stringify({ event: "rtc_answer", sdp: answer }));
        break;
      }

      case "rtc_answer": {
        if (!rtcState.pc) return;
        await rtcState.pc.setRemoteDescription(new RTCSessionDescription(pkt.sdp));
        for (const c of rtcState.pendingIce) {
          await rtcState.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        rtcState.pendingIce = [];
        break;
      }

      case "rtc_ice": {
        if (!pkt.candidate) return;
        if (rtcState.pc && rtcState.pc.remoteDescription) {
          await rtcState.pc.addIceCandidate(new RTCIceCandidate(pkt.candidate)).catch(() => {});
        } else {
          rtcState.pendingIce.push(pkt.candidate);
        }
        break;
      }

      case "rtc_reject":
        showToast("对方已拒绝通话", "info");
        endCallCleanup(false);
        break;

      case "rtc_hangup":
        if (rtcState.incoming && rtcState.incoming.roomId === pkt.roomId) {
          hideIncomingCall();
        }
        if (rtcState.active) {
          showToast("对方已挂断", "info");
          endCallCleanup(false);
        }
        break;
    }
  }

  function showCallOverlay(statusText) {
    setAvatarElement(
      $("call-peer-avatar"),
      rtcState.peerName,
      rtcState.peerColor,
      rtcState.peerAvatarUrl
    );
    $("call-peer-name").textContent = rtcState.peerName;
    $("call-status-text").textContent = statusText;
    $("call-timer").classList.add("hidden");
    $("call-audio-stage").classList.remove("hidden");
    $("remote-video").classList.add("hidden");
    $("call-mute-btn").classList.remove("active");
    $("call-cam-btn").classList.remove("active");

    if (rtcState.callType === "video") {
      $("local-video").srcObject = rtcState.localStream;
      $("local-video").classList.remove("hidden");
      $("call-cam-btn").classList.remove("hidden");
    } else {
      $("local-video").classList.add("hidden");
      $("call-cam-btn").classList.add("hidden");
    }

    $("call-modal").classList.remove("hidden");
  }

  function endCallCleanup(notifyPeer = false) {
    if (notifyPeer && state.roomWs?.readyState === WebSocket.OPEN && state.activeRoom?.roomId === rtcState.roomId) {
      state.roomWs.send(JSON.stringify({ event: "rtc_hangup" }));
    }
    clearInterval(rtcState.timer);
    rtcState.timer = null;
    rtcState.seconds = 0;
    rtcState.active = false;
    rtcState.pendingAccept = false;
    rtcState.pendingIce = [];

    if (rtcState.pc) {
      rtcState.pc.close();
      rtcState.pc = null;
    }
    if (rtcState.localStream) {
      rtcState.localStream.getTracks().forEach((t) => t.stop());
      rtcState.localStream = null;
    }
    $("local-video").srcObject = null;
    $("remote-video").srcObject = null;
    $("remote-audio").srcObject = null;
    $("call-modal").classList.add("hidden");
  }

  // =========================================================================
  // 渲染消息列表、历史加载与关键词搜索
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

  async function searchRoomMessages() {
    if (!state.activeRoom) return;
    const q = $("room-search-input").value.trim();
    const resBox = $("room-search-results");
    if (!q) {
      resBox.classList.add("hidden");
      return;
    }
    resBox.classList.remove("hidden");
    resBox.innerHTML = `<div class="search-result-meta">搜索中...</div>`;

    try {
      const data = await api(`/api/rooms/${encodeURIComponent(state.activeRoom.roomId)}/search?q=${encodeURIComponent(q)}`);
      const rows = data.messages || [];
      resBox.innerHTML = "";
      if (rows.length === 0) {
        resBox.innerHTML = `<div class="search-result-meta">没有找到包含「${escapeHtml(q)}」的消息</div>`;
        return;
      }
      rows.forEach((m) => {
        const div = document.createElement("div");
        div.className = "search-result-item";
        div.innerHTML = `
          <div class="search-result-meta">${escapeHtml(m.nickname)} · ${formatTime(m.created_at)}</div>
          <div>${escapeHtml(m.content)}</div>
        `;
        div.onclick = () => {
          const targetEl = $("messages-list").querySelector(`[data-msg-id="${m.id}"]`);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
            $("room-search-results").classList.add("hidden");
          } else {
            showToast("该消息在更早的历史记录中，请点击顶部加载更早消息", "info");
          }
        };
        resBox.appendChild(div);
      });
    } catch (err) {
      resBox.innerHTML = `<div class="search-result-meta">${escapeHtml(err.message)}</div>`;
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

      const isImg = msg.msg_type === "image" || (msg.msg_type === "text" && String(msg.content).startsWith("data:image/"));
      const isAud = msg.msg_type === "audio" || (msg.msg_type === "text" && String(msg.content).startsWith("data:audio/"));
      const isCall = msg.msg_type === "call";

      let bubbleContent = "";
      if (msg.is_recalled) {
        bubbleContent = `<div class="msg-bubble recalled">${escapeHtml(msg.nickname)} 撤回了一条消息</div>`;
      } else if ((isImg || isAud) && !msg.content) {
        const expiredLabel = isImg ? "[图片已超过30天过期清理]" : "[语音已超过30天过期清理]";
        bubbleContent = `<div class="msg-bubble recalled">${expiredLabel}</div>`;
      } else {
        const quoteHtml = msg.reply_to_id
          ? `<div class="msg-quote" data-jump="${msg.reply_to_id}">回复 ${escapeHtml(msg.reply_to_name)}: ${escapeHtml(msg.reply_to_preview)}</div>`
          : "";

        let bodyHtml = "";
        if (isImg) {
          bodyHtml = `<img class="msg-image" src="${escapeHtml(msg.content)}" alt="图片" />`;
        } else if (isAud) {
          // 微信同款极简语音胶囊：仅显示声波图标与录音时长
          const durText = msg.file_name || "语音";
          bodyHtml = `
            <div class="msg-voice-wrap">
              <span class="msg-voice-icon">🔊</span>
              <span class="msg-voice-duration">${escapeHtml(durText)}</span>
              <audio class="hidden-audio hidden" preload="auto" src="${escapeHtml(msg.content)}"></audio>
            </div>
          `;
        } else if (isCall) {
          const isVideoCall = msg.file_name === "video" || String(msg.content).includes("视频");
          const callIcon = isVideoCall ? "📹" : "📞";
          // 使用正则 /u 完整匹配去除 Emoji 前缀，彻底杜绝 Unicode 截断导致的黑色问号菱形乱码 
          const cleanCallText = String(msg.content || "").replace(/^(?:📞|📹)\s*/u, "");
          bodyHtml = `
            <div class="msg-call-wrap" data-call-type="${isVideoCall ? "video" : "audio"}">
              <span class="msg-call-icon">${callIcon}</span>
              <span class="msg-call-text">${escapeHtml(cleanCallText)}</span>
            </div>
          `;
        } else if (msg.msg_type === "file") {
          bodyHtml = `<a class="msg-file-link" href="${escapeHtml(msg.content)}" target="_blank" download="${escapeHtml(msg.file_name)}">📄 ${escapeHtml(msg.file_name || "下载文件")}</a>`;
        } else {
          bodyHtml = `<div>${formatRichText(msg.content)}</div>`;
        }

        const canRecall = !isCall && isMine && Date.now() - msg.created_at <= 120_000;
        const myGroupMember =
          state.activeRoom?.type === "group"
            ? state.groupMembers.find((m) => m.uid === state.user.uid)
            : null;
        const isGroupAdmin = myGroupMember && (myGroupMember.role === "owner" || myGroupMember.role === "admin");

        const actionsHtml = `
          <div class="msg-actions">
            <button class="msg-action-btn reply-btn" title="回复">↩️</button>
            ${!isCall && (canRecall || isGroupAdmin) ? `<button class="msg-action-btn recall-btn" title="撤回">🗑️</button>` : ""}
          </div>
        `;

        // 通话气泡与语音气泡挂载专属微信紧凑型类名
        const isDm = state.activeRoom?.type === "dm";
        const callBubbleClasses = isCall ? `msg-call-bubble ${isDm ? "msg-call-clickable" : ""}` : "";
        const voiceBubbleClass = isAud ? "msg-voice-bubble clickable" : "";
        const extraBubbleClasses = [callBubbleClasses, voiceBubbleClass].filter(Boolean).join(" ");

        bubbleContent = `
          <div class="msg-bubble-wrap">
            <div class="msg-bubble ${extraBubbleClasses}">${quoteHtml}${bodyHtml}</div>
            ${actionsHtml}
          </div>
        `;
      }

      const readReceiptHtml =
        state.activeRoom?.type === "dm" && isMine && msg.id === myLastMsgId
          ? `<div class="msg-read-status">${state.peerReadId >= msg.id ? "✓✓ 对方已读" : "✓ 已送达"}</div>`
          : "";

      const msgAvatarUrl = getUserAvatarUrl(msg.uid);
      row.innerHTML = `
        <div class="avatar" style="background:${escapeHtml(msg.avatar_color)}">${renderAvatarHtml(msg.nickname, msg.avatar_color, msgAvatarUrl)}</div>
        <div class="msg-content-wrap">
          <div class="msg-meta">
            <span class="msg-author">${escapeHtml(msg.nickname)}</span>
            <span class="msg-time">${formatTime(msg.created_at)}</span>
          </div>
          ${bubbleContent}
          ${readReceiptHtml}
        </div>
      `;

      // 1. 微信同款紧凑语音气泡：直接点击播放或暂停
      if (isAud) {
        const voiceBubble = row.querySelector(".msg-bubble.msg-voice-bubble");
        const audioEl = row.querySelector(".hidden-audio");
        if (voiceBubble && audioEl) {
          voiceBubble.onclick = (e) => {
            e.stopPropagation();
            if (!audioEl.paused) {
              audioEl.pause();
              voiceBubble.classList.remove("playing");
              return;
            }
            // 暂停聊天室中其他正在播放的语音
            document.querySelectorAll("audio.hidden-audio").forEach((a) => {
              if (a !== audioEl) {
                a.pause();
                a.currentTime = 0;
                a.closest(".msg-voice-bubble")?.classList.remove("playing");
              }
            });
            audioEl.currentTime = 0;
            audioEl.play().then(() => {
              voiceBubble.classList.add("playing");
            }).catch(() => {
              showToast("音频播放失败", "error");
              voiceBubble.classList.remove("playing");
            });

            audioEl.onended = () => voiceBubble.classList.remove("playing");
            audioEl.onpause = () => voiceBubble.classList.remove("playing");
          };
        }
      }

      // 2. 通话卡片：直接点击整个通话气泡发起一键回拨
      if (isCall && state.activeRoom?.type === "dm") {
        const callBubble = row.querySelector(".msg-bubble.msg-call-clickable");
        if (callBubble) {
          callBubble.onclick = (e) => {
            e.stopPropagation();
            const isVideoCall = msg.file_name === "video" || String(msg.content).includes("视频");
            startCall(isVideoCall ? "video" : "audio");
          };
        }
      }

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
            isImg
              ? "[图片]"
              : isAud
                ? "[语音]"
                : isCall
                  ? msg.content.slice(0, 40)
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

  async function startVoiceRecording() {
    if (voiceState.recorder && voiceState.recorder.state === "recording") return;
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
        $("voice-timer").textContent = formatDuration(voiceState.seconds);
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

    const addOption = (uid, nickname, color = "#f0b232", avatarUrl = "") => {
      const div = document.createElement("div");
      div.className = "mention-option";
      div.innerHTML = `
        <div class="avatar" style="width:24px;height:24px;font-size:11px;background:${escapeHtml(color)}">${renderAvatarHtml(nickname, color, avatarUrl)}</div>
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
      .forEach((m) => addOption(m.uid, m.nickname, m.avatarColor, m.avatarUrl));

    popup.classList.remove("hidden");
  }

  // =========================================================================
  // 右侧抽屉：房间详情、置顶会话、清空记录、群成员管理
  // =========================================================================
  function renderDrawer() {
    if (!state.activeRoom) return;
    const drawer = $("drawer-content");
    drawer.innerHTML = "";

    const conv = state.conversations.find((c) => c.room_id === state.activeRoom.roomId);
    const isPinned = Boolean(conv && conv.is_pinned);

    const pinBtn = document.createElement("button");
    pinBtn.className = "btn-secondary full-width";
    pinBtn.textContent = isPinned ? "📌 取消置顶此会话" : "📌 置顶此会话";
    pinBtn.onclick = async () => {
      try {
        await api(`/api/conversations/${encodeURIComponent(state.activeRoom.roomId)}/pin`, {
          method: "POST",
          body: {
            roomType: state.activeRoom.type,
            targetId: state.activeRoom.targetId,
            displayName: state.activeRoom.name,
            avatarColor: state.activeRoom.avatarColor,
          },
        });
        showToast(isPinned ? "已取消置顶" : "已置顶该会话", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };

    const clearBtn = document.createElement("button");
    clearBtn.className = "btn-secondary full-width";
    clearBtn.style.color = "var(--red)";
    clearBtn.textContent = "🗑️ 清空聊天记录";
    clearBtn.onclick = async () => {
      if (!confirm("确定永久清空本房间的全部聊天记录吗？此操作不可恢复，对方记录也会同步清空。")) return;
      try {
        await api(`/api/rooms/${encodeURIComponent(state.activeRoom.roomId)}/clear`, {
          method: "POST",
        });
        state.messages = [];
        state.hasMoreHistory = false;
        $("load-more-btn").classList.add("hidden");
        renderMessages(true);
        $("info-drawer").classList.add("hidden");
        showToast("聊天记录已清空", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };

    if (state.activeRoom.type === "dm") {
      $("drawer-title").textContent = "好友详情";
      const infoBlock = document.createElement("div");
      infoBlock.className = "drawer-block";
      infoBlock.style.textAlign = "center";
      infoBlock.innerHTML = `
        <div class="avatar" style="width:64px;height:64px;font-size:24px;margin:0 auto 10px;background:${escapeHtml(state.activeRoom.avatarColor)}">
          ${renderAvatarHtml(state.activeRoom.name, state.activeRoom.avatarColor, state.activeRoom.avatarUrl)}
        </div>
        <div style="font-weight:700;font-size:16px;">${escapeHtml(state.activeRoom.name)}</div>
      `;
      drawer.appendChild(infoBlock);
      drawer.appendChild(pinBtn);
      drawer.appendChild(clearBtn);

      const unfriendBtn = document.createElement("button");
      unfriendBtn.className = "btn-danger full-width";
      unfriendBtn.textContent = "删除好友";
      unfriendBtn.onclick = async () => {
        if (!confirm(`确定删除好友 ${state.activeRoom.name} 吗？`)) return;
        const targetId = state.activeRoom.targetId;
        const roomId = state.activeRoom.roomId;
        await api(`/api/friends/${encodeURIComponent(targetId)}`, { method: "DELETE" });
        showToast("已删除好友", "info");
        state.conversations = state.conversations.filter((c) => c.room_id !== roomId);
        closeActiveRoom();
        await loadFriends();
      };
      drawer.appendChild(unfriendBtn);
      return;
    }

    $("drawer-title").textContent = "群聊信息";
    drawer.appendChild(pinBtn);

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
          <div class="avatar" style="width:26px;height:26px;font-size:11px;background:${escapeHtml(m.avatarColor)}">${renderAvatarHtml(m.nickname, m.avatarColor, m.avatarUrl)}</div>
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

    if (isAdmin) {
      drawer.appendChild(clearBtn);
    }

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

    $("theme-toggle-btn").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });
    $("theme-dark-opt").addEventListener("click", () => applyTheme("dark"));
    $("theme-light-opt").addEventListener("click", () => applyTheme("light"));

    $("open-profile-trigger").addEventListener("click", openProfileModal);
    $("open-profile-btn").addEventListener("click", openProfileModal);
    $("profile-nickname-input").addEventListener("input", updateProfilePreview);
    $("profile-upload-avatar-btn").addEventListener("click", () => $("profile-avatar-input").click());
    $("profile-avatar-input").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      e.target.value = "";
      try {
        profileDraft.avatarUrl = await compressAvatarFile(file);
        updateProfilePreview();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    $("profile-clear-avatar-btn").addEventListener("click", () => {
      profileDraft.avatarUrl = "";
      updateProfilePreview();
    });
    $("save-profile-btn").addEventListener("click", async () => {
      const nickname = $("profile-nickname-input").value.trim();
      if (!nickname) return showToast("请输入昵称", "error");
      try {
        $("save-profile-btn").disabled = true;
        const data = await api("/api/auth/profile", {
          method: "POST",
          body: {
            nickname,
            avatarColor: profileDraft.avatarColor,
            avatarUrl: profileDraft.avatarUrl,
          },
        });
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem("edgechat_token", data.token);
        renderMyProfileHeader();
        renderMessages(false);
        $("profile-modal").classList.add("hidden");
        showToast("个人资料已保存", "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        $("save-profile-btn").disabled = false;
      }
    });

    // 个人设置内部 Tab 切换
    document.querySelectorAll("[data-profile-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchProfileTab(btn.dataset.profileTab));
    });

    // 离线推送设置：渠道切换回填、保存与测试按钮
    $("push-channel-select")?.addEventListener("change", (e) => {
      const selected = e.target.value;
      const initialValues = pushConfigDraft.channel === selected ? (pushConfigDraft.config || {}) : {};
      renderPushFormFields(selected, initialValues);
    });
    $("save-push-btn")?.addEventListener("click", savePushConfig);
    $("test-push-btn")?.addEventListener("click", testPushConfig);

    $("open-delete-account-btn").addEventListener("click", () => {
      $("profile-modal").classList.add("hidden");
      $("delete-account-password").value = "";
      $("delete-account-modal").classList.remove("hidden");
      $("delete-account-password").focus();
    });

    $("confirm-delete-account-btn").addEventListener("click", async () => {
      const password = $("delete-account-password").value;
      if (!password) return showToast("请输入当前密码以确认注销", "error");
      if (!confirm("最后确认：真的要永久注销账号吗？注销后所有数据不可恢复！")) return;

      try {
        $("confirm-delete-account-btn").disabled = true;
        await api("/api/auth/delete-account", {
          method: "POST",
          body: { password },
        });
        $("delete-account-modal").classList.add("hidden");
        showToast("账号已永久注销", "info");
        logout();
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        $("confirm-delete-account-btn").disabled = false;
      }
    });

    $("call-audio-btn").addEventListener("click", () => startCall("audio"));
    $("call-video-btn").addEventListener("click", () => startCall("video"));
    $("accept-call-btn").addEventListener("click", acceptIncomingCall);
    $("reject-call-btn").addEventListener("click", rejectIncomingCall);
    $("call-hangup-btn").addEventListener("click", () => endCallCleanup(true));
    $("call-mute-btn").addEventListener("click", () => {
      if (!rtcState.localStream) return;
      rtcState.muted = !rtcState.muted;
      rtcState.localStream.getAudioTracks().forEach((t) => (t.enabled = !rtcState.muted));
      $("call-mute-btn").classList.toggle("active", rtcState.muted);
    });
    $("call-cam-btn").addEventListener("click", () => {
      if (!rtcState.localStream) return;
      rtcState.camOff = !rtcState.camOff;
      rtcState.localStream.getVideoTracks().forEach((t) => (t.enabled = !rtcState.camOff));
      $("call-cam-btn").classList.toggle("active", rtcState.camOff);
    });

    $("toggle-search-btn").addEventListener("click", () => {
      const bar = $("room-search-bar");
      bar.classList.toggle("hidden");
      if (!bar.classList.contains("hidden")) $("room-search-input").focus();
    });
    $("close-search-btn").addEventListener("click", () => {
      $("room-search-bar").classList.add("hidden");
      $("room-search-results").classList.add("hidden");
    });
    $("room-search-btn").addEventListener("click", searchRoomMessages);
    $("room-search-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") searchRoomMessages();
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
            <div class="avatar" style="background:${escapeHtml(u.avatar_color)}">${renderAvatarHtml(u.nickname, u.avatar_color, u.avatar_url)}</div>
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
    applyTheme(state.theme);
    initAuthEvents();
    initAppEvents();

    api("/api/auth/config")
      .then((cfg) => {
        state.requireInviteCode = Boolean(cfg.requireInviteCode);
        if (state.authMode === "register") {
          $("register-code-group").classList.toggle("hidden", !state.requireInviteCode);
        }
      })
      .catch(() => {});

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
