const { request, getToken, setToken, getUser, setUser, redirectToLogin } = require('./request');

function ensureLoggedIn() {
  if (!getToken()) {
    redirectToLogin();
    return false;
  }
  return true;
}

async function loginWithPassword(username, password) {
  const res = await request({
    url: '/auth/login',
    method: 'POST',
    data: { username, password },
    skipAuth: true,
  });
  setToken(res.token);
  setUser(res.user);
  return res;
}

function getWxLoginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (res.code) {
          resolve(res.code);
        } else {
          reject(new Error('未获取到微信登录凭证 code'));
        }
      },
      fail: () => reject(new Error('微信登录调用失败')),
    });
  });
}

async function loginWithWechat() {
  const code = await getWxLoginCode();
  const res = await request({
    url: '/auth/wechat',
    method: 'POST',
    data: { code },
    skipAuth: true,
  });
  if (res.status === 'authenticated') {
    setToken(res.token);
    setUser(res.user);
  }
  return res;
}

async function bindWechatAccount(bindTicket, username, password) {
  const res = await request({
    url: '/auth/wechat/bind',
    method: 'POST',
    data: { bindTicket, username, password },
    skipAuth: true,
  });
  setToken(res.token);
  setUser(res.user);
  return res;
}

async function unbindWechatAccount() {
  await request({
    url: '/auth/wechat/bind',
    method: 'DELETE',
  });
  const cur = getUser();
  if (cur) {
    cur.wechatOpenidBound = false;
    setUser(cur);
  }
}

async function refreshMe() {
  const res = await request({ url: '/auth/me' });
  setUser(res.user);
  return res.user;
}

async function logout() {
  try {
    await request({ url: '/auth/logout', method: 'POST' });
  } catch (e) {
    // ignore error on logout
  }
  setToken('');
  setUser(null);
  redirectToLogin();
}

module.exports = {
  getToken,
  getUser,
  ensureLoggedIn,
  loginWithPassword,
  loginWithWechat,
  bindWechatAccount,
  unbindWechatAccount,
  refreshMe,
  logout,
};
