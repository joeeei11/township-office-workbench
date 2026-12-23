const config = require('../config');

const TOKEN_KEY = 'govern_mp_token';
const USER_KEY = 'govern_mp_user';

let redirectingToLogin = false;

function getToken() {
  try {
    return wx.getStorageSync(TOKEN_KEY) || '';
  } catch (e) {
    return '';
  }
}

function setToken(token) {
  try {
    if (token) {
      wx.setStorageSync(TOKEN_KEY, token);
    } else {
      wx.removeStorageSync(TOKEN_KEY);
    }
  } catch (e) {
    // ignore storage errors
  }
}

function getUser() {
  try {
    return wx.getStorageSync(USER_KEY) || null;
  } catch (e) {
    return null;
  }
}

function setUser(user) {
  try {
    if (user) {
      wx.setStorageSync(USER_KEY, user);
    } else {
      wx.removeStorageSync(USER_KEY);
    }
  } catch (e) {
    // ignore storage errors
  }
}

function redirectToLogin() {
  if (redirectingToLogin) return;
  const pages = getCurrentPages();
  const current = pages[pages.length - 1];
  if (current && current.route === 'pages/login/index') return;

  redirectingToLogin = true;
  wx.reLaunch({
    url: '/pages/login/index',
    complete: () => {
      setTimeout(() => {
        redirectingToLogin = false;
      }, 500);
    },
  });
}

function request(options) {
  const { url, method = 'GET', data, header = {}, skipAuth = false } = options;
  const token = getToken();
  const reqHeader = Object.assign({ 'Content-Type': 'application/json' }, header);
  if (token && !skipAuth) {
    reqHeader.Authorization = `Bearer ${token}`;
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.BASE_URL}${config.API_PREFIX}${url}`,
      method,
      data,
      header: reqHeader,
      timeout: 25000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        const payload = res.data || {};
        if (res.statusCode === 401 && !skipAuth) {
          setToken('');
          setUser(null);
          redirectToLogin();
        }
        const err = new Error(payload.message || `请求失败 (${res.statusCode})`);
        err.statusCode = res.statusCode;
        err.code = payload.error || 'REQUEST_FAILED';
        err.payload = payload;
        reject(err);
      },
      fail: (err) => {
        const error = new Error('网络异常，请检查后端服务是否已启动');
        error.code = 'NETWORK_ERROR';
        error.raw = err;
        reject(error);
      },
    });
  });
}

module.exports = {
  TOKEN_KEY,
  USER_KEY,
  getToken,
  setToken,
  getUser,
  setUser,
  request,
  redirectToLogin,
};
