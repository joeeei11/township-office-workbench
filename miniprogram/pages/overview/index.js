const { request } = require('../../utils/request');
const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { todayYmd, formatShortDate, formatWeekday } = require('../../utils/date');

const KPI_DEFS = [
  { key: 'totalMonth', label: '本月重点工作', tone: 'primary', hint: '查看明细' },
  { key: 'supervisionMonth', label: '本月督办任务', tone: 'gold', hint: '重点推进' },
  { key: 'todayTodoCount', label: '今日待办项数', tone: 'info', hint: '当日清单' },
  { key: 'completedMonth', label: '本月已完成', tone: 'done', hint: '已办结销号' },
  { key: 'incompleteMonth', label: '本月未完成', tone: 'warn', hint: '待推进' },
  { key: 'overdueCount', label: '本月逾期项', tone: 'danger', hint: '优先处理' },
];

const STATUS_META = {
  normal: { label: '正常推进', cls: 'wb-badge--normal' },
  needs_coordination: { label: '需协调', cls: 'wb-badge--warn' },
  delayed: { label: '进度滞后', cls: 'wb-badge--warn' },
  pending_review: { label: '待验收', cls: 'wb-badge--normal' },
  completed: { label: '已办结', cls: 'wb-badge--done' },
};

const TYPE_LABEL = {
  routine: '常规',
  adhoc: '临时',
  supervision: '督办',
};

const RESOURCE_CATEGORIES = [
  { slug: 'handbook', label: '办公室工作手册', shortTag: '手册' },
  { slug: 'division', label: '人员分工表', shortTag: '分工' },
  { slug: 'contacts', label: '单位通讯录', shortTag: '通讯录' },
  { slug: 'attendance', label: '日常值班签到册', shortTag: '签到' },
  { slug: 'templates', label: '公文台账模板库', shortTag: '模板' },
];

function decorateTask(task) {
  const statusMeta = STATUS_META[task.status] || STATUS_META.normal;
  return Object.assign({}, task, {
    statusLabel: statusMeta.label,
    statusClass: statusMeta.cls,
    typeLabel: TYPE_LABEL[task.taskType] || '任务',
    shortDueDate: formatShortDate(task.dueDate),
    isCompleted: task.status === 'completed',
  });
}

function buildKpiCards(kpis) {
  const safe = kpis || {};
  return KPI_DEFS.map((item) => ({
    key: item.key,
    label: item.label,
    tone: item.tone,
    hint: item.hint,
    value: typeof safe[item.key] === 'number' ? safe[item.key] : 0,
  }));
}

function formatUser(rawUser) {
  if (!rawUser) return null;
  const displayName = rawUser.displayName || rawUser.username || '办公人员';
  return Object.assign({}, rawUser, {
    displayName,
    initial: displayName.slice(0, 1),
    roleLabel: rawUser.role === 'admin' ? '管理员' : '科员',
  });
}

Page({
  data: {
    orgName: '乡镇党政办公室协同工作台',
    today: '',
    weekday: '',
    month: '',
    loading: false,
    kpis: {
      totalMonth: 0,
      supervisionMonth: 0,
      todayTodoCount: 0,
      completedMonth: 0,
      incompleteMonth: 0,
      overdueCount: 0,
    },
    kpiCards: buildKpiCards({}),
    completionRate: '0.0',
    pulseBars: [
      { key: 'b1', h: 40, cls: 'ov-pulse__bar--dim' },
      { key: 'b2', h: 58, cls: 'ov-pulse__bar--dim' },
      { key: 'b3', h: 48, cls: 'ov-pulse__bar--mid' },
      { key: 'b4', h: 82, cls: 'ov-pulse__bar--light' },
      { key: 'b5', h: 96, cls: 'ov-pulse__bar--accent' },
      { key: 'b6', h: 72, cls: 'ov-pulse__bar--white' },
      { key: 'b7', h: 52, cls: 'ov-pulse__bar--mid' },
      { key: 'b8', h: 78, cls: 'ov-pulse__bar--light' },
    ],
    todayTasks: [],
    todayTotalCount: 0,
    resourceCategories: RESOURCE_CATEGORIES,
    user: null,
    errorMsg: '',
    // KPI drill-down modal
    drillVisible: false,
    drillLoading: false,
    drillMetric: '',
    drillLabel: '',
    drillMonth: '',
    drillItems: [],
    drillError: '',
    // Undo toast
    undoVisible: false,
    undoMessage: '',
    lastToggledTaskId: null,
    togglingTaskId: null,
  },

  onLoad() {
    const app = getApp();
    const today = todayYmd();
    this.setData({
      orgName: (app && app.globalData && app.globalData.orgName) || '乡镇党政办公室协同工作台',
      today,
      weekday: formatWeekday(today),
      month: today.slice(0, 7),
      user: formatUser(auth.getUser()),
    });

    this._unsubSync = sync.subscribe((evt) => {
      if (!evt || !auth.getToken()) return;
      if (evt.entity === 'task' || evt.entity === 'template' || evt.type === 'poll') {
        this.loadDashboard({ silent: true });
      }
    });
  },

  onShow() {
    if (!auth.ensureLoggedIn()) return;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    sync.start();
    const cachedUser = formatUser(auth.getUser());
    if (cachedUser) {
      this.setData({ user: cachedUser });
    }
    this.loadDashboard({ silent: this.data.kpiCards.length > 0 && Boolean(this._loadedOnce) });
    this.refreshUserSilently();
  },

  onUnload() {
    if (this._unsubSync) {
      this._unsubSync();
      this._unsubSync = null;
    }
    if (this._undoTimer) {
      clearTimeout(this._undoTimer);
      this._undoTimer = null;
    }
  },

  onPullDownRefresh() {
    Promise.all([
      this.loadDashboard({ silent: true }),
      this.refreshUserSilently(),
    ]).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  async refreshUserSilently() {
    if (!auth.getToken()) return;
    try {
      const fresh = await auth.refreshMe();
      this.setData({ user: formatUser(fresh) });
    } catch (err) {
      // ignore silent user refresh failures
    }
  },

  async loadDashboard(options = {}) {
    const { silent = false } = options;
    if (!auth.getToken()) return;
    if (!silent) {
      this.setData({ loading: true, errorMsg: '' });
    }
    try {
      const res = await request({
        url: `/dashboard/summary?month=${encodeURIComponent(this.data.month || todayYmd().slice(0, 7))}`,
      });
      this._loadedOnce = true;
      const today = res.today || todayYmd();
      const kpis = res.kpis || this.data.kpis;
      const rawToday = Array.isArray(res.todayTasks) ? res.todayTasks : [];
      const totalM = Number(kpis.totalMonth) || 0;
      const doneM = Number(kpis.completedMonth) || 0;
      const completionRate = totalM > 0 ? ((doneM / totalM) * 100).toFixed(1) : '0.0';
      this.setData({
        today,
        weekday: formatWeekday(today),
        month: res.month || today.slice(0, 7),
        kpis,
        completionRate,
        kpiCards: buildKpiCards(kpis),
        todayTasks: rawToday.slice(0, 5).map(decorateTask),
        todayTotalCount: rawToday.length,
        errorMsg: '',
      });
    } catch (err) {
      if (!silent) {
        this.setData({ errorMsg: err.message || '加载总览数据失败' });
      }
    } finally {
      if (!silent) {
        this.setData({ loading: false });
      }
    }
  },

  onGoOverdue() {
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.pendingTodoFilter = 'overdue';
    }
    wx.switchTab({ url: '/pages/todos/index' });
  },

  onGoTodos() {
    wx.switchTab({ url: '/pages/todos/index' });
  },

  onGoSummary() {
    wx.navigateTo({ url: '/pages/summary/index' });
  },

  onGoResourceCategory(e) {
    const slug = e.currentTarget.dataset.slug;
    if (!slug) return;
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.pendingResourceCategory = slug;
    }
    wx.switchTab({ url: '/pages/resources/index' });
  },

  onOpenTask(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/task-detail/index?id=${id}` });
  },

  async onOpenKpi(e) {
    const metric = e.currentTarget.dataset.metric;
    const label = e.currentTarget.dataset.label || '';
    if (!metric) return;

    const month = this.data.month || todayYmd().slice(0, 7);
    this.setData({
      drillVisible: true,
      drillLoading: true,
      drillMetric: metric,
      drillLabel: label,
      drillMonth: month,
      drillItems: [],
      drillError: '',
    });

    try {
      const res = await request({
        url: `/dashboard/kpi-detail?metric=${encodeURIComponent(metric)}&month=${encodeURIComponent(month)}`,
      });
      const items = Array.isArray(res.items) ? res.items.map(decorateTask) : [];
      this.setData({
        drillLabel: res.label || label,
        drillMonth: res.month || month,
        drillItems: items,
      });
    } catch (err) {
      this.setData({
        drillError: err.message || '加载指标明细失败',
      });
    } finally {
      this.setData({ drillLoading: false });
    }
  },

  closeDrillDown() {
    this.setData({ drillVisible: false });
  },

  preventBubble() {
    // prevent backdrop tap from closing modal sheet when scrolling inside
  },

  async onToggleTask(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id || this.data.togglingTaskId === id) return;

    this.setData({ togglingTaskId: id });
    try {
      const res = await request({
        url: `/tasks/${id}/toggle-complete`,
        method: 'POST',
      });
      const updated = res.task;
      const done = updated && updated.status === 'completed';
      this.showUndoToast(
        id,
        done ? `已办结「${(updated && updated.title) || '任务'}」` : `已恢复「${(updated && updated.title) || '任务'}」`,
      );
      await this.loadDashboard({ silent: true });
    } catch (err) {
      wx.showToast({
        title: err.message || '操作失败',
        icon: 'none',
      });
    } finally {
      this.setData({ togglingTaskId: null });
    }
  },

  showUndoToast(taskId, message) {
    if (this._undoTimer) {
      clearTimeout(this._undoTimer);
      this._undoTimer = null;
    }
    this.setData({
      undoVisible: true,
      undoMessage: message,
      lastToggledTaskId: taskId,
    });
    this._undoTimer = setTimeout(() => {
      this.setData({ undoVisible: false, lastToggledTaskId: null });
      this._undoTimer = null;
    }, 5000);
  },

  async onUndoToggle() {
    const id = this.data.lastToggledTaskId;
    if (this._undoTimer) {
      clearTimeout(this._undoTimer);
      this._undoTimer = null;
    }
    this.setData({ undoVisible: false, lastToggledTaskId: null });
    if (!id) return;

    try {
      await request({
        url: `/tasks/${id}/toggle-complete`,
        method: 'POST',
      });
      wx.showToast({ title: '已撤销操作', icon: 'none' });
      await this.loadDashboard({ silent: true });
    } catch (err) {
      wx.showToast({
        title: err.message || '撤销失败',
        icon: 'none',
      });
    }
  },

  onDismissUndo() {
    if (this._undoTimer) {
      clearTimeout(this._undoTimer);
      this._undoTimer = null;
    }
    this.setData({ undoVisible: false, lastToggledTaskId: null });
  },

  onUnbindWechat() {
    wx.showModal({
      title: '解绑微信',
      content: '解绑后下次需使用账号密码重新登录并绑定微信，确定解绑吗？',
      confirmColor: '#C9353F',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await auth.unbindWechatAccount();
          this.setData({ user: formatUser(auth.getUser()) });
          wx.showToast({ title: '已解绑微信', icon: 'success' });
        } catch (err) {
          wx.showToast({
            title: err.message || '解绑失败',
            icon: 'none',
          });
        }
      },
    });
  },

  onLogout() {
    wx.showModal({
      title: '退出登录',
      content: '确定要退出当前工作台账号吗？',
      confirmColor: '#164687',
      success: async (res) => {
        if (!res.confirm) return;
        sync.stop();
        await auth.logout();
      },
    });
  },
});
