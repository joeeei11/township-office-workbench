Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/overview/index', text: '总览' },
      { pagePath: '/pages/todos/index', text: '待办' },
      { pagePath: '/pages/supervision/index', text: '督办' },
      { pagePath: '/pages/resources/index', text: '资料' },
    ],
  },

  methods: {
    onSwitchTab(e) {
      const idx = Number(e.currentTarget.dataset.index);
      const item = this.data.list[idx];
      if (!item) return;
      this.setData({ selected: idx });
      wx.switchTab({ url: item.pagePath });
    },
  },
});
