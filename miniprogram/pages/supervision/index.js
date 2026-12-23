const { request } = require('../../utils/request');
const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { todayYmd, formatShortDate } = require('../../utils/date');

const STATUS_META = {
  normal: { label: '正常推进', badgeClass: 'wb-badge--normal' },
  needs_coordination: { label: '需协调', badgeClass: 'wb-badge--warn' },
  delayed: { label: '进度滞后', badgeClass: 'wb-badge--overdue' },
  pending_review: { label: '待验收', badgeClass: 'wb-badge--supervision' },
  completed: { label: '已办结', badgeClass: 'wb-badge--done' },
};

const FILTER_DEFS = [
  { key: 'all', label: '全部' },
  { key: 'overdue', label: '已逾期' },
  { key: 'normal', label: '正常推进' },
  { key: 'needs_coordination', label: '需协调' },
  { key: 'delayed', label: '进度滞后' },
  { key: 'pending_review', label: '待验收' },
  { key: 'completed', label: '已办结' },
];

const STATUS_OPTIONS = [
  { value: 'normal', label: '正常推进' },
  { value: 'needs_coordination', label: '需协调' },
  { value: 'delayed', label: '进度滞后' },
  { value: 'pending_review', label: '待验收' },
  { value: 'completed', label: '已办结' },
];

function decorateTask(task) {
  const meta = STATUS_META[task.status] || { label: task.status || '推进中', badgeClass: 'wb-badge--normal' };
  const issueText = task.issueNote ? String(task.issueNote).trim() : '';
  const PROGRESS_MAP = {
    completed: { percent: 100, color: '#15803D' },
    pending_review: { percent: 90, color: '#3B5BDB' },
    delayed: { percent: 65, color: '#141518' },
    normal: { percent: 50, color: '#141518' },
    needs_coordination: { percent: 45, color: '#141518' },
  };
  const prog = PROGRESS_MAP[task.status] || PROGRESS_MAP.normal;
  return Object.assign({}, task, {
    statusLabel: meta.label,
    statusBadgeClass: meta.badgeClass,
    dueDateShort: task.dueDate ? formatShortDate(task.dueDate) : '未设定',
    dueDateDisplay: task.dueDate || '未设定',
    assigneeDisplay: task.assigneeName || '未指派',
    issueExcerpt: issueText,
    progressPercent: prog.percent,
    progressColor: task.isOverdue ? '#DC2626' : prog.color,
  });
}

function buildFilterTabs(counts) {
  return FILTER_DEFS.map((def) => ({
    key: def.key,
    label: def.label,
    count: Number(counts[def.key] || 0),
  }));
}

function computeCounts(items) {
  return {
    all: items.length,
    overdue: items.filter((t) => t.isOverdue).length,
    normal: items.filter((t) => t.status === 'normal').length,
    needs_coordination: items.filter((t) => t.status === 'needs_coordination').length,
    delayed: items.filter((t) => t.status === 'delayed').length,
    pending_review: items.filter((t) => t.status === 'pending_review').length,
    completed: items.filter((t) => t.status === 'completed').length,
  };
}

Page({
  data: {
    loading: true,
    refreshing: false,
    isAdmin: false,
    today: '',
    activeFilter: 'all',
    keyword: '',
    filterTabs: buildFilterTabs({}),
    counts: {
      all: 0,
      overdue: 0,
      normal: 0,
      needs_coordination: 0,
      delayed: 0,
      pending_review: 0,
      completed: 0,
    },
    filteredTasks: [],
    errorMsg: '',
    // Bottom sheet for admin quick-add supervision
    showAddSheet: false,
    submitting: false,
    directory: [],
    assigneeIndex: 0,
    statusOptions: STATUS_OPTIONS,
    statusIndex: 0,
    form: {
      title: '',
      dueDate: '',
      issueNote: '',
      remark: '',
    },
  },

  onLoad() {
    this._allTasks = [];
    this._unsubSync = sync.subscribe((evt) => {
      if (!evt || !evt.entity || evt.entity === 'task' || evt.type === 'poll') {
        this.loadData({ silent: true });
      }
    });
  },

  onShow() {
    if (!auth.ensureLoggedIn()) return;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    const user = auth.getUser();
    const isAdmin = Boolean(user && user.role === 'admin');
    this.setData({ isAdmin });
    this.loadData({ silent: this._allTasks.length > 0 });
    this.loadDirectory();
  },

  onUnload() {
    if (this._unsubSync) {
      this._unsubSync();
      this._unsubSync = null;
    }
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
  },

  onPullDownRefresh() {
    this.setData({ refreshing: true });
    Promise.all([this.loadData({ silent: true }), this.loadDirectory()]).finally(() => {
      this.setData({ refreshing: false });
      wx.stopPullDownRefresh();
    });
  },

  async loadData(options = {}) {
    const { silent = false } = options;
    if (!silent) {
      this.setData({ loading: true, errorMsg: '' });
    }
    try {
      const res = await request({ url: '/tasks?taskType=supervision' });
      const rawItems = Array.isArray(res && res.items) ? res.items : [];
      const supervisionItems = rawItems
        .filter((t) => !t.taskType || t.taskType === 'supervision')
        .map(decorateTask);

      this._allTasks = supervisionItems;
      const counts = res && res.counts ? res.counts : computeCounts(supervisionItems);
      const today = (res && res.today) || todayYmd();

      this.setData({
        loading: false,
        errorMsg: '',
        today,
        counts,
        filterTabs: buildFilterTabs(counts),
      });
      this.applyFilters();
    } catch (err) {
      this.setData({
        loading: false,
        errorMsg: (err && err.message) || '督办台账加载失败，请稍后重试',
      });
    }
  },

  async loadDirectory() {
    try {
      const res = await request({ url: '/users/directory' });
      const items = Array.isArray(res && res.items) ? res.items : [];
      const user = auth.getUser();
      let assigneeIndex = this.data.assigneeIndex || 0;
      if (items.length > 0 && assigneeIndex >= items.length) {
        assigneeIndex = 0;
      }
      if (user && items.length > 0 && !this._directoryInitialized) {
        const matchedIdx = items.findIndex((u) => u.id === user.id);
        if (matchedIdx >= 0) assigneeIndex = matchedIdx;
        this._directoryInitialized = true;
      }
      this.setData({ directory: items, assigneeIndex });
    } catch (e) {
      // Directory is only needed for picking assignee on create
    }
  },

  applyFilters() {
    const filter = this.data.activeFilter;
    const kw = String(this.data.keyword || '').trim().toLowerCase();

    const filtered = (this._allTasks || []).filter((item) => {
      if (filter === 'overdue' && !item.isOverdue) return false;
      if (filter !== 'all' && filter !== 'overdue' && item.status !== filter) return false;
      if (kw) {
        const haystack = [
          item.title,
          item.assigneeDisplay,
          item.issueNote,
          item.remark,
          item.dueDate,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });

    this.setData({ filteredTasks: filtered });
  },

  onFilterTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.activeFilter) return;
    this.setData({ activeFilter: key }, () => {
      this.applyFilters();
    });
  },

  onSearchInput(e) {
    const val = (e.detail && e.detail.value) || '';
    this.setData({ keyword: val });
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
    }
    this._searchTimer = setTimeout(() => {
      this._searchTimer = null;
      this.applyFilters();
    }, 150);
  },

  onSearchClear() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    this.setData({ keyword: '' }, () => {
      this.applyFilters();
    });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages/task-detail/index?id=${id}`,
    });
  },

  openAddSheet() {
    if (!this.data.isAdmin) return;
    const defaultDate = this.data.today || todayYmd();
    this.setData({
      showAddSheet: true,
      submitting: false,
      statusIndex: 0,
      'form.title': '',
      'form.dueDate': defaultDate,
      'form.issueNote': '',
      'form.remark': '',
    });
    if (this.data.directory.length === 0) {
      this.loadDirectory();
    }
  },

  closeAddSheet() {
    if (this.data.submitting) return;
    this.setData({ showAddSheet: false });
  },

  noop() {},

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = (e.detail && e.detail.value) || '';
    this.setData({ [`form.${field}`]: value });
  },

  onDateChange(e) {
    const value = (e.detail && e.detail.value) || '';
    this.setData({ 'form.dueDate': value });
  },

  onAssigneeChange(e) {
    const idx = Number(e.detail && e.detail.value);
    this.setData({ assigneeIndex: Number.isNaN(idx) ? 0 : idx });
  },

  onStatusChange(e) {
    const idx = Number(e.detail && e.detail.value);
    this.setData({ statusIndex: Number.isNaN(idx) ? 0 : idx });
  },

  async submitNewSupervision() {
    if (this.data.submitting) return;
    const title = String(this.data.form.title || '').trim();
    if (!title) {
      wx.showToast({ title: '请填写督办事项内容', icon: 'none' });
      return;
    }

    const assignee = this.data.directory[this.data.assigneeIndex];
    const statusOpt = this.data.statusOptions[this.data.statusIndex] || STATUS_OPTIONS[0];
    const payload = {
      taskType: 'supervision',
      title,
      dueDate: this.data.form.dueDate || this.data.today || todayYmd(),
      assigneeId: assignee ? assignee.id : undefined,
      status: statusOpt.value,
      issueNote: String(this.data.form.issueNote || '').trim(),
      remark: String(this.data.form.remark || '').trim(),
      frequencyLabel: '单次',
    };

    this.setData({ submitting: true });
    try {
      await request({
        url: '/tasks',
        method: 'POST',
        data: payload,
      });
      this.setData({ showAddSheet: false, submitting: false });
      wx.showToast({ title: '督办已创建', icon: 'success' });
      await this.loadData({ silent: true });
    } catch (err) {
      this.setData({ submitting: false });
      wx.showToast({
        title: (err && err.message) || '创建失败，请重试',
        icon: 'none',
      });
    }
  },
});
