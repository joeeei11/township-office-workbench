const { request } = require('../../utils/request');
const auth = require('../../utils/auth');

function emptyStats() {
  return {
    routineDone: 0,
    adhocDone: 0,
    supervisionDone: 0,
    supervisionActive: 0,
    delayedOrOverdueCount: 0,
    totalSourceCount: 0,
  };
}

Page({
  data: {
    periodStart: '',
    periodEnd: '',
    title: '',
    stats: emptyStats(),
    ruleDraftText: '',
    finalText: '',
    mode: 'rule', // 'rule' | 'llm_polished' | 'edited'
    loadingDraft: false,
    polishing: false,
    errorMsg: '',
    fallbackNotice: '',
  },

  onLoad() {
    if (!auth.ensureLoggedIn()) return;
    this.generateDraft();
  },

  onStartDateChange(e) {
    const val = e.detail.value;
    if (!val) return;
    this.setData({ periodStart: val });
  },

  onEndDateChange(e) {
    const val = e.detail.value;
    if (!val) return;
    this.setData({ periodEnd: val });
  },

  async generateDraft() {
    if (this.data.loadingDraft) return;
    const { periodStart, periodEnd } = this.data;
    if (periodStart && periodEnd && periodStart > periodEnd) {
      this.setData({ errorMsg: '开始日期不能晚于结束日期' });
      return;
    }

    this.setData({
      loadingDraft: true,
      errorMsg: '',
      fallbackNotice: '',
    });

    try {
      const payload = {};
      if (periodStart) payload.periodStart = periodStart;
      if (periodEnd) payload.periodEnd = periodEnd;

      const res = await request({
        url: '/summaries/draft',
        method: 'POST',
        data: payload,
      });

      this.setData({
        periodStart: res.periodStart || periodStart,
        periodEnd: res.periodEnd || periodEnd,
        title: res.title || '办公室工作周小结',
        stats: res.stats || emptyStats(),
        ruleDraftText: res.ruleDraftText || '',
        finalText: res.ruleDraftText || '',
        mode: 'rule',
      });
    } catch (err) {
      this.setData({
        errorMsg: (err && err.message) || '生成规则初稿失败，请稍后重试',
      });
    } finally {
      this.setData({ loadingDraft: false });
    }
  },

  async onPolishTap() {
    if (this.data.polishing || this.data.loadingDraft) return;
    const { periodStart, periodEnd, ruleDraftText, stats } = this.data;
    if (!ruleDraftText) {
      wx.showToast({ title: '请先生成规则初稿', icon: 'none' });
      return;
    }

    this.setData({
      polishing: true,
      errorMsg: '',
      fallbackNotice: '',
    });

    try {
      const res = await request({
        url: '/summaries/polish',
        method: 'POST',
        data: {
          periodStart,
          periodEnd,
          ruleDraftText,
          stats,
        },
      });
      if (res && res.polishedText) {
        this.setData({
          finalText: res.polishedText,
          mode: 'llm_polished',
        });
        wx.showToast({ title: '已完成 AI 润色', icon: 'success' });
      } else {
        this.setData({
          fallbackNotice: 'AI 润色未返回有效文本，已保留当前规则初稿。',
        });
      }
    } catch (err) {
      // 非阻断式降级提示：保留当前规则初稿不被覆盖
      this.setData({
        fallbackNotice:
          (err && err.message) || 'AI 润色服务暂不可用，已为您保留当前规则初稿。',
      });
    } finally {
      this.setData({ polishing: false });
    }
  },

  onRestoreDraft() {
    if (!this.data.ruleDraftText) return;
    this.setData({
      finalText: this.data.ruleDraftText,
      mode: 'rule',
      fallbackNotice: '',
    });
    wx.showToast({ title: '已还原规则初稿', icon: 'none' });
  },

  onTextInput(e) {
    const val = e.detail.value || '';
    const nextMode =
      val === this.data.ruleDraftText
        ? 'rule'
        : this.data.mode === 'llm_polished'
        ? 'llm_polished'
        : 'edited';
    this.setData({
      finalText: val,
      mode: nextMode,
    });
  },

  onCopySummary() {
    const { title, finalText } = this.data;
    if (!finalText || !finalText.trim()) {
      wx.showToast({ title: '暂无可复制的小结内容', icon: 'none' });
      return;
    }
    const formatted = title ? `${title}\n\n${finalText.trim()}` : finalText.trim();
    wx.setClipboardData({
      data: formatted,
      success: () => {
        wx.showToast({ title: '已复制全文', icon: 'success' });
      },
    });
  },
});
