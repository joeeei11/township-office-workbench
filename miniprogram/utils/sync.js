// 实时同步客户端：WebSocket (/api/v1/ws) + 心跳 + 指数退避重连 + 15s 前台轮询兜底
const config = require('../config');
const { getToken } = require('./request');
const { formatTimeHm } = require('./date');

let socketTask = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let pollTimer = null;
let retryCount = 0;
let stopped = true;
let status = 'polling'; // 'ws' | 'polling'
let lastSyncTime = '';

const eventListeners = new Set();
const statusListeners = new Set();

function notifyStatus() {
  lastSyncTime = formatTimeHm(new Date());
  statusListeners.forEach((fn) => {
    try {
      fn({ status, lastSyncTime });
    } catch (e) {
      // ignore listener errors
    }
  });
}

function notifyEvent(evt) {
  lastSyncTime = formatTimeHm(new Date());
  eventListeners.forEach((fn) => {
    try {
      fn(evt);
    } catch (e) {
      // ignore listener errors
    }
  });
  notifyStatus();
}

function clearTimers() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPollingFallback() {
  if (pollTimer || stopped) return;
  status = 'polling';
  notifyStatus();
  pollTimer = setInterval(() => {
    if (stopped || !getToken()) return;
    notifyEvent({ type: 'poll', entity: 'task', ts: new Date().toISOString() });
  }, config.POLL_INTERVAL_MS);
}

function stopPollingFallback() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function scheduleReconnect() {
  if (stopped || reconnectTimer) return;
  const delay = Math.min(30000, 1500 * Math.pow(2, retryCount));
  retryCount = Math.min(retryCount + 1, 5);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect() {
  const token = getToken();
  if (!token || stopped) return;

  if (socketTask) {
    try {
      socketTask.close({ code: 1000 });
    } catch (e) {
      // ignore
    }
    socketTask = null;
  }

  try {
    const task = wx.connectSocket({
      url: `${config.WS_URL}${config.API_PREFIX}/ws?token=${encodeURIComponent(token)}`,
      fail: () => {
        startPollingFallback();
        scheduleReconnect();
      },
    });
    socketTask = task;

    task.onOpen(() => {
      retryCount = 0;
      status = 'ws';
      stopPollingFallback();
      notifyStatus();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        if (socketTask) {
          socketTask.send({ data: JSON.stringify({ type: 'ping' }) });
        }
      }, config.WS_HEARTBEAT_MS);
    });

    task.onMessage((res) => {
      try {
        const msg = JSON.parse(res.data);
        if (msg.type === 'pong' || msg.type === 'connected') {
          lastSyncTime = formatTimeHm(new Date());
          return;
        }
        notifyEvent(msg);
      } catch (e) {
        // ignore invalid json
      }
    });

    task.onClose(() => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      socketTask = null;
      if (!stopped) {
        startPollingFallback();
        scheduleReconnect();
      }
    });

    task.onError(() => {
      if (!stopped) {
        startPollingFallback();
        scheduleReconnect();
      }
    });
  } catch (e) {
    startPollingFallback();
    scheduleReconnect();
  }
}

function start() {
  stopped = false;
  if (!getToken()) return;
  connect();
}

function stop() {
  stopped = true;
  clearTimers();
  if (socketTask) {
    try {
      socketTask.close({ code: 1000 });
    } catch (e) {
      // ignore
    }
    socketTask = null;
  }
}

function subscribe(fn) {
  eventListeners.add(fn);
  return () => eventListeners.delete(fn);
}

function subscribeStatus(fn) {
  statusListeners.add(fn);
  fn({ status, lastSyncTime });
  return () => statusListeners.delete(fn);
}

function getStatus() {
  return { status, lastSyncTime };
}

module.exports = {
  start,
  stop,
  subscribe,
  subscribeStatus,
  getStatus,
};
