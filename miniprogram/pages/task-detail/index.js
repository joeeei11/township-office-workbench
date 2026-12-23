const { request } = require('../../utils/request');
const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { parseDate } = require('../../utils/date');

const TYPE_LABELS = {
  supervision: '重点督办',
  routine: '常规工作',
  adhoc: '临时任务',
};

const STATUS_OPTIONS = [
  { key: 'normal', label: '正常推进' },
  { key: 'needs_coordination', label: '需协调' },
  { key: 'delayed', label: '进度滞后' },
  { key: 'pending_review', label: '待验收' },
  { key: 'completed', label: '已办结' },
];

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const dt = parseDate(isoStr);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function decorateLogs(logs) {
  if (!Array.isArray(logs)) return [];
  return logs.map((item) => Object.assign({}, item, {
    formattedTime: formatDateTime(item.createdAt),
  }));
}

function computePermissions(user, task) {
  if (!user || !task) return { canEdit: false, canDelete: false };
  const isAdmin = user.role === 'admin';
  const collabs = Array.isArray(task.collaboratorIds) ? task.collaboratorIds : [];
  const canEdit = isAdmin || task.assigneeId === user.id || task.createdBy === user.id || collabs.includes(user.id);
  const canDelete = isAdmin || (task.taskType === 'adhoc' && task.createdBy === user.id);
  return { canEdit, canDelete };
}

Page({
  data: {
    taskId: null,
    task: null,
    typeLabel: '',
    statusOptions: STATUS_OPTIONS,
    canEdit: false,
    canDelete: false,
    loading: true,
    saving: false,
    toggling: false,
    directory: [],
    assigneeNames: [],
    assigneeIndex: -1,
    form: {
      status: 'normal',
      dueDate: '',
      assigneeId: null,
      issueNote: '',
      remark: '',
    },
    dirty: false,
    auditLogs: [],
  },

  onLoad(options) {
    if (!auth.ensureLoggedIn()) return;
    const id = Number(options && options.id);
    if (!id || Number.isNaN(id)) {
      wx.showToast({ title: '无效任务 ID', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 800);
      return;
    }
    this.setData({ taskId: id });
    this.loadAll();

    this._unsubSync = sync.subscribe((evt) => {
      if (!this.data.dirty && (!evt || evt.id === this.data.taskId || evt.type === 'poll')) {
        this.loadDetail(true);
      }
    });
  },

  onUnload() {
    if (this._unsubSync) {
      this._unsubSync();
      this._unsubSync = null;
    }
  },

  onPullDownRefresh() {
    this.loadAll(true).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  async loadAll(silent = false) {
    if (!silent) {
      this.setData({ loading: true });
    }
    await Promise.all([this.loadDirectory(), this.loadDetail(true)]);
    this.syncAssigneeIndex();
    if (!silent) {
      this.setData({ loading: false });
    }
  },

  async loadDirectory() {
    try {
      const res = await request({ url: '/users/directory' });
      const items = Array.isArray(res.items) ? res.items : [];
      const assigneeNames = items.map((u) => (u.title ? `${u.displayName}（${u.title}）` : u.displayName));
      this.setData({
        directory: items,
        assigneeNames,
      });
    } catch (err) {
      // keep silent; directory picker optional if offline
    }
  },

  async loadDetail(silent = false) {
    const id = this.data.taskId;
    if (!id) return;
    if (!silent) {
      this.setData({ loading: true });
    }
    try {
      const res = await request({ url: `/tasks/${id}` });
      const task = res.task;
      const user = auth.getUser();
      const perms = computePermissions(user, task);

      this.setData({
        task,
        typeLabel: TYPE_LABELS[task.taskType] || '任务',
        canEdit: perms.canEdit,
        canDelete: perms.canDelete,
        form: {
          status: task.status,
          dueDate: task.dueDate || '',
          assigneeId: task.assigneeId || null,
          issueNote: task.issueNote || '',
          remark: task.remark || '',
        },
        dirty: false,
        auditLogs: decorateLogs(res.auditLogs),
      });
      this.syncAssigneeIndex();
    } catch (err) {
      if (!silent) {
        wx.showToast({
          title: err.message || '加载任务失败',
          icon: 'none',
        });
      }
    } finally {
      if (!silent) {
        this.setData({ loading: false });
      }
    }
  },

  syncAssigneeIndex() {
    const { directory, form } = this.data;
    if (!directory.length || !form.assigneeId) {
      this.setData({ assigneeIndex: -1 });
      return;
    }
    const idx = directory.findIndex((u) => u.id === form.assigneeId);
    this.setData({ assigneeIndex: idx });
  },

  onStatusSelect(e) {
    if (!this.data.canEdit) return;
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    this.setData({
      'form.status': key,
      dirty: true,
    });
  },

  onDueDateChange(e) {
    if (!this.data.canEdit) return;
    this.setData({
      'form.dueDate': e.detail.value,
      dirty: true,
    });
  },

  onClearDueDate() {
    if (!this.data.canEdit) return;
    this.setData({
      'form.dueDate': '',
      dirty: true,
    });
  },

  onAssigneeChange(e) {
    if (!this.data.canEdit) return;
    const idx = Number(e.detail.value);
    const selected = this.data.directory[idx];
    if (!selected) return;
    this.setData({
      assigneeIndex: idx,
      'form.assigneeId': selected.id,
      dirty: true,
    });
  },

  onIssueInput(e) {
    this.setData({
      'form.issueNote': e.detail.value,
      dirty: true,
    });
  },

  onRemarkInput(e) {
    this.setData({
      'form.remark': e.detail.value,
      dirty: true,
    });
  },

  async onSave() {
    if (!this.data.canEdit || this.data.saving || !this.data.task) return;
    this.setData({ saving: true });
    try {
      const { form, taskId } = this.data;
      const res = await request({
        url: `/tasks/${taskId}`,
        method: 'PATCH',
        data: {
          status: form.status,
          dueDate: form.dueDate || null,
          assigneeId: form.assigneeId || null,
          issueNote: form.issueNote.trim(),
          remark: form.remark.trim(),
        },
      });
      const updated = res.task;
      const perms = computePermissions(auth.getUser(), updated);
      this.setData({
        task: updated,
        canEdit: perms.canEdit,
        canDelete: perms.canDelete,
        form: {
          status: updated.status,
          dueDate: updated.dueDate || '',
          assigneeId: updated.assigneeId || null,
          issueNote: updated.issueNote || '',
          remark: updated.remark || '',
        },
        dirty: false,
        auditLogs: decorateLogs(res.auditLogs),
      });
      this.syncAssigneeIndex();
      wx.showToast({ title: '已保存修改', icon: 'success' });
    } catch (err) {
      wx.showToast({
        title: err.message || '保存失败',
        icon: 'none',
      });
    } finally {
      this.setData({ saving: false });
    }
  },

  async onToggleComplete() {
    if (!this.data.canEdit || this.data.toggling || !this.data.task) return;
    this.setData({ toggling: true });
    try {
      const res = await request({
        url: `/tasks/${this.data.taskId}/toggle-complete`,
        method: 'POST',
      });
      const updated = res.task;
      this.setData({
        task: updated,
        'form.status': updated.status,
        dirty: false,
        auditLogs: decorateLogs(res.auditLogs),
      });
      wx.showToast({
        title: updated.status === 'completed' ? '已办结销号' : '已重新打开任务',
        icon: 'success',
      });
    } catch (err) {
      wx.showToast({
        title: err.message || '操作失败',
        icon: 'none',
      });
    } finally {
      this.setData({ toggling: false });
    }
  },

  onDeleteTask() {
    if (!this.data.canDelete || !this.data.task) return;
    wx.showModal({
      title: '确认删除',
      content: `确定删除任务「${this.data.task.title}」吗？删除后无法恢复。`,
      confirmColor: '#C9353F',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await request({
            url: `/tasks/${this.data.taskId}`,
            method: 'DELETE',
          });
          wx.showToast({ title: '已删除', icon: 'success' });
          setTimeout(() => {
            wx.navigateBack();
          }, 500);
        } catch (err) {
          wx.showToast({
            title: err.message || '删除失败',
            icon: 'none',
          });
        }
      },
    });
  },
});
