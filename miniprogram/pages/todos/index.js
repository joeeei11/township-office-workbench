const { request } = require('../../utils/request');
const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { formatWeekday } = require('../../utils/date');

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'overdue', label: '逾期' },
  { key: 'supervision', label: '督办' },
  { key: 'routine', label: '常规' },
  { key: 'adhoc', label: '临时' },
];

const SECTION_TITLES = {
  all: '今日待办与近期督办',
  supervision: '重点督办事项',
  routine: '常规工作',
  adhoc: '临时任务',
};

Page({
  data: {
    today: '',
    weekday: '',
    filters: FILTERS,
    activeFilter: 'all',
    sectionTitle: SECTION_TITLES.all,
    counts: {
      all: 0,
      overdue: 0,
      supervision: 0,
      routine: 0,
      adhoc: 0,
    },
    overdueItems: [],
    normalItems: [],
    loading: false,
    loaded: false,
    sheetVisible: false,
    undoVisible: false,
    undoMessage: '',
    undoTaskId: null,
  },

  onLoad() {
    if (!auth.ensureLoggedIn()) return;
    this._undoTimer = null;
    this._togglingIds = {};
    this._unsubSync = sync.subscribe((evt) => {
      if (!evt || evt.entity === 'task' || evt.type === 'poll') {
        this.loadTasks(true);
      }
    });
  },

  onShow() {
    if (!auth.ensureLoggedIn()) return;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this.loadTasks(this.data.loaded);
  },

  onUnload() {
    if (this._unsubSync) {
      this._unsubSync();
      this._unsubSync = null;
    }
    this.clearUndoTimer();
  },

  onPullDownRefresh() {
    this.loadTasks(true).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  clearUndoTimer() {
    if (this._undoTimer) {
      clearTimeout(this._undoTimer);
      this._undoTimer = null;
    }
  },

  async loadTasks(silent = false) {
    if (!silent) {
      this.setData({ loading: true });
    }
    const filter = this.data.activeFilter;
    try {
      const res = await request({
        url: `/tasks/today?filter=${encodeURIComponent(filter)}`,
      });
      const items = Array.isArray(res.items) ? res.items : [];
      const overdueItems = items.filter((t) => t.isOverdue && t.status !== 'completed');
      const normalItems = items.filter((t) => !(t.isOverdue && t.status !== 'completed'));
      const today = res.today || '';

      this.setData({
        today,
        weekday: today ? formatWeekday(today) : '',
        counts: res.counts || {
          all: 0,
          overdue: 0,
          supervision: 0,
          routine: 0,
          adhoc: 0,
        },
        overdueItems,
        normalItems,
        sectionTitle: SECTION_TITLES[filter] || SECTION_TITLES.all,
        loaded: true,
      });
    } catch (err) {
      if (!silent) {
        wx.showToast({
          title: err.message || '加载待办失败',
          icon: 'none',
        });
      }
    } finally {
      if (!silent) {
        this.setData({ loading: false });
      }
    }
  },

  onFilterTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.activeFilter) return;
    this.setData({
      activeFilter: key,
      sectionTitle: SECTION_TITLES[key] || SECTION_TITLES.all,
    });
    this.loadTasks(false);
  },

  findTaskLocation(taskId) {
    const overdueIdx = this.data.overdueItems.findIndex((t) => t.id === taskId);
    if (overdueIdx >= 0) {
      return { listName: 'overdueItems', index: overdueIdx, item: this.data.overdueItems[overdueIdx] };
    }
    const normalIdx = this.data.normalItems.findIndex((t) => t.id === taskId);
    if (normalIdx >= 0) {
      return { listName: 'normalItems', index: normalIdx, item: this.data.normalItems[normalIdx] };
    }
    return null;
  },

  async onTaskToggle(e) {
    const task = e.detail && e.detail.task;
    if (!task || !task.id) return;
    if (this._togglingIds[task.id]) return;

    this._togglingIds[task.id] = true;
    const loc = this.findTaskLocation(task.id);

    try {
      const res = await request({
        url: `/tasks/${task.id}/toggle-complete`,
        method: 'POST',
      });
      const updated = res.task;

      if (loc && updated) {
        // 使用 Data Path 局部更新，保留条目 5 秒以便撤销
        this.setData({
          [`${loc.listName}[${loc.index}]`]: updated,
        });
      } else {
        this.loadTasks(true);
      }

      const done = updated && updated.status === 'completed';
      this.showUndoToast(
        done ? `已办结「${task.title.slice(0, 12)}${task.title.length > 12 ? '…' : ''}」` : '已恢复任务为待办状态',
        task.id,
      );
    } catch (err) {
      wx.showToast({
        title: err.message || '操作失败',
        icon: 'none',
      });
    } finally {
      delete this._togglingIds[task.id];
    }
  },

  showUndoToast(message, taskId) {
    this.clearUndoTimer();
    this.setData({
      undoVisible: true,
      undoMessage: message,
      undoTaskId: taskId,
    });
    this._undoTimer = setTimeout(() => {
      this.setData({
        undoVisible: false,
        undoTaskId: null,
      });
      this._undoTimer = null;
      this.loadTasks(true);
    }, 5000);
  },

  async onUndoToggle() {
    const taskId = this.data.undoTaskId;
    this.clearUndoTimer();
    this.setData({
      undoVisible: false,
      undoTaskId: null,
    });
    if (!taskId) return;

    try {
      const res = await request({
        url: `/tasks/${taskId}/toggle-complete`,
        method: 'POST',
      });
      const loc = this.findTaskLocation(taskId);
      if (loc && res.task) {
        this.setData({
          [`${loc.listName}[${loc.index}]`]: res.task,
        });
      }
      wx.showToast({ title: '已撤销操作', icon: 'none' });
      this.loadTasks(true);
    } catch (err) {
      wx.showToast({
        title: err.message || '撤销失败',
        icon: 'none',
      });
    }
  },

  onUndoDismiss() {
    this.clearUndoTimer();
    this.setData({
      undoVisible: false,
      undoTaskId: null,
    });
    this.loadTasks(true);
  },

  onTaskSelect(e) {
    const task = e.detail && e.detail.task;
    if (!task || !task.id) return;
    wx.navigateTo({
      url: `/pages/task-detail/index?id=${task.id}`,
    });
  },

  onOpenQuickAdd() {
    this.setData({ sheetVisible: true });
  },

  onCloseQuickAdd() {
    this.setData({ sheetVisible: false });
  },

  onTaskCreated() {
    this.setData({ sheetVisible: false });
    this.loadTasks(true);
  },
});
