const { request } = require('../../utils/request');
const auth = require('../../utils/auth');
const { todayYmd } = require('../../utils/date');

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    defaultType: {
      type: String,
      value: 'adhoc',
    },
    defaultDueDate: {
      type: String,
      value: '',
    },
  },

  data: {
    isAdmin: false,
    taskType: 'adhoc',
    title: '',
    dueDate: '',
    description: '',
    issueNote: '',
    remark: '',
    frequencyLabel: '单次',
    directory: [],
    assigneeNames: [],
    assigneeIndex: 0,
    loadingDirectory: false,
    submitting: false,
  },

  observers: {
    visible(val) {
      if (val) {
        this.initSheet();
      }
    },
  },

  methods: {
    initSheet() {
      const user = auth.getUser();
      const isAdmin = Boolean(user && user.role === 'admin');
      const requested = this.data.defaultType === 'supervision' ? 'supervision' : 'adhoc';
      const taskType = isAdmin ? requested : 'adhoc';
      const dueDate = this.data.defaultDueDate || todayYmd();

      this.setData({
        isAdmin,
        taskType,
        title: '',
        dueDate,
        description: '',
        issueNote: '',
        remark: '',
        frequencyLabel: '单次',
        submitting: false,
      });

      this.fetchDirectory(user ? user.id : null);
    },

    async fetchDirectory(currentUserId) {
      this.setData({ loadingDirectory: true });
      try {
        const res = await request({ url: '/users/directory' });
        const items = Array.isArray(res.items) ? res.items : [];
        const assigneeNames = items.map((u) => (u.title ? `${u.displayName}（${u.title}）` : u.displayName));
        let assigneeIndex = 0;
        if (currentUserId) {
          const found = items.findIndex((u) => u.id === currentUserId);
          if (found >= 0) assigneeIndex = found;
        }
        this.setData({
          directory: items,
          assigneeNames,
          assigneeIndex,
        });
      } catch (err) {
        wx.showToast({
          title: err.message || '加载人员列表失败',
          icon: 'none',
        });
      } finally {
        this.setData({ loadingDirectory: false });
      }
    },

    noop() {},

    onClose() {
      if (this.data.submitting) return;
      this.triggerEvent('close');
    },

    onTypeSelect(e) {
      const type = e.currentTarget.dataset.type;
      if (!this.data.isAdmin && type !== 'adhoc') return;
      this.setData({ taskType: type });
    },

    onTitleInput(e) {
      this.setData({ title: e.detail.value });
    },

    onDueDateChange(e) {
      this.setData({ dueDate: e.detail.value });
    },

    onAssigneeChange(e) {
      this.setData({ assigneeIndex: Number(e.detail.value) || 0 });
    },

    onDescriptionInput(e) {
      this.setData({ description: e.detail.value });
    },

    onIssueNoteInput(e) {
      this.setData({ issueNote: e.detail.value });
    },

    onRemarkInput(e) {
      this.setData({ remark: e.detail.value });
    },

    async onSubmit() {
      if (this.data.submitting) return;
      const title = this.data.title.trim();
      if (!title) {
        wx.showToast({ title: '请输入任务内容', icon: 'none' });
        return;
      }

      const selectedUser = this.data.directory[this.data.assigneeIndex];
      const payload = {
        taskType: this.data.isAdmin ? this.data.taskType : 'adhoc',
        title,
        dueDate: this.data.dueDate || todayYmd(),
        assigneeId: selectedUser ? selectedUser.id : undefined,
        description: this.data.description.trim(),
        issueNote: this.data.issueNote.trim(),
        remark: this.data.remark.trim(),
        frequencyLabel: this.data.frequencyLabel || '单次',
      };

      this.setData({ submitting: true });
      try {
        const res = await request({
          url: '/tasks',
          method: 'POST',
          data: payload,
        });
        wx.showToast({ title: '创建成功', icon: 'success' });
        this.triggerEvent('created', { task: res.task });
        this.triggerEvent('close');
      } catch (err) {
        wx.showToast({
          title: err.message || '创建失败，请重试',
          icon: 'none',
        });
      } finally {
        this.setData({ submitting: false });
      }
    },
  },
});
