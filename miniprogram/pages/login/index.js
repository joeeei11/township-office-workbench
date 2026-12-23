const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { request } = require('../../utils/request');

Page({
  data: {
    orgName: '乡镇党政办公室协同工作台',
    mode: 'login', // 'login' | 'bind'
    showPasswordForm: false,
    username: '',
    password: '',
    bindTicket: '',
    submitting: false,
    wxLoading: false,
    errorMsg: '',
    tipMsg: '',
  },

  onLoad() {
    request({ url: '/settings/public', skipAuth: true })
      .then((res) => {
        if (res && res.orgName) {
          this.setData({ orgName: res.orgName });
          getApp().globalData.orgName = res.orgName;
        }
      })
      .catch(() => {});
  },

  onShowPasswordForm() {
    this.setData({ showPasswordForm: true, errorMsg: '' });
  },

  onUsernameInput(e) {
    this.setData({ username: e.detail.value, errorMsg: '' });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value, errorMsg: '' });
  },

  async onSubmitPassword() {
    const { mode, username, password, bindTicket } = this.data;
    if (!username.trim() || !password) {
      this.setData({ errorMsg: '请输入登录账号和密码' });
      return;
    }

    this.setData({ submitting: true, errorMsg: '', tipMsg: '' });
    try {
      if (mode === 'bind') {
        await auth.bindWechatAccount(bindTicket, username.trim(), password);
        wx.showToast({ title: '微信绑定成功', icon: 'success' });
      } else {
        await auth.loginWithPassword(username.trim(), password);
      }
      sync.start();
      wx.switchTab({ url: '/pages/overview/index' });
    } catch (err) {
      this.setData({ errorMsg: err.message || '登录失败' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  async onWechatLogin() {
    this.setData({ wxLoading: true, errorMsg: '', tipMsg: '' });
    try {
      const res = await auth.loginWithWechat();
      if (res.status === 'authenticated') {
        sync.start();
        wx.switchTab({ url: '/pages/overview/index' });
        return;
      }
      if (res.status === 'unbound' && res.bindTicket) {
        this.setData({
          mode: 'bind',
          showPasswordForm: true,
          bindTicket: res.bindTicket,
          tipMsg: '当前微信尚未绑定办公室账号，请输入一次现有账号密码完成绑定（5分钟内有效）。',
        });
      }
    } catch (err) {
      if (err.code === 'WECHAT_NOT_CONFIGURED') {
        this.setData({
          showPasswordForm: true,
          tipMsg: '服务端尚未配置正式 AppID/AppSecret，请先使用下方账号密码登录联调。',
        });
      } else {
        this.setData({ errorMsg: err.message || '微信登录失败' });
      }
    } finally {
      this.setData({ wxLoading: false });
    }
  },

  onCancelBind() {
    this.setData({
      mode: 'login',
      showPasswordForm: false,
      bindTicket: '',
      tipMsg: '',
      errorMsg: '',
    });
  },
});
