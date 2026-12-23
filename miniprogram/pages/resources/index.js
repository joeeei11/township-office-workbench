const config = require('../../config');
const { request, getToken } = require('../../utils/request');
const auth = require('../../utils/auth');
const sync = require('../../utils/sync');
const { formatShortDate } = require('../../utils/date');

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];
const DOC_EXTS = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pdf'];

function getFileExt(name) {
  if (!name || typeof name !== 'string') return '';
  const parts = name.split('.');
  if (parts.length < 2) return '';
  return parts[parts.length - 1].toLowerCase();
}

function formatSize(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function decorateEntry(item) {
  const ext = getFileExt(item.originalName || item.title);
  const datePart = item.updatedAt ? String(item.updatedAt).slice(0, 10) : '';
  return Object.assign({}, item, {
    fileExt: ext ? ext.toUpperCase() : '',
    sizeText: formatSize(item.sizeBytes),
    updatedDateText: datePart ? formatShortDate(datePart) : '',
  });
}

function matchDirectoryUser(user, keyword) {
  if (!keyword) return true;
  const kw = keyword.toLowerCase();
  const fields = [
    user.displayName,
    user.title,
    user.abPartner,
    user.officePhone,
    user.mobilePhone,
  ];
  return fields.some((f) => f && String(f).toLowerCase().includes(kw));
}

Page({
  data: {
    categories: [],
    activeSlug: '',
    searchInput: '',
    keyword: '',
    entries: [],
    directoryAll: [],
    directoryFiltered: [],
    loading: false,
    downloadingId: 0,
    errorMsg: '',
  },

  onLoad() {
    if (!auth.ensureLoggedIn()) return;
    this.initAndLoad();
  },

  onShow() {
    if (!auth.ensureLoggedIn()) return;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    const app = getApp();
    const pending = app && app.globalData ? app.globalData.pendingResourceCategory : '';
    if (pending) {
      app.globalData.pendingResourceCategory = '';
      this.setData({ activeSlug: pending });
      if (this.data.categories.length > 0) {
        this.loadActiveData();
      } else {
        this.initAndLoad(pending);
      }
    }
    this.subscribeSync();
  },

  onHide() {
    this.unsubscribeSync();
  },

  onUnload() {
    this.unsubscribeSync();
  },

  async onPullDownRefresh() {
    await this.initAndLoad(this.data.activeSlug);
    wx.stopPullDownRefresh();
  },

  subscribeSync() {
    this.unsubscribeSync();
    this._unsubSync = sync.subscribe((evt) => {
      if (!evt) return;
      if (evt.entity === 'resource' || evt.type === 'poll') {
        this.loadActiveData(true);
      }
    });
  },

  unsubscribeSync() {
    if (this._unsubSync) {
      this._unsubSync();
      this._unsubSync = null;
    }
  },

  async initAndLoad(preferredSlug) {
    this.setData({ loading: true, errorMsg: '' });
    try {
      const [catRes, dirRes] = await Promise.all([
        request({ url: '/resources/categories' }),
        request({ url: '/users/directory' }),
      ]);
      const categories = (catRes && catRes.items) || [];
      const directoryAll = (dirRes && dirRes.items) || [];

      let activeSlug = preferredSlug || this.data.activeSlug;
      const exists = categories.some((c) => c.slug === activeSlug);
      if (!activeSlug || !exists) {
        activeSlug = categories.length > 0 ? categories[0].slug : '';
      }

      const kw = this.data.keyword;
      const directoryFiltered = directoryAll.filter((u) => matchDirectoryUser(u, kw));

      this.setData({
        categories,
        activeSlug,
        directoryAll,
        directoryFiltered,
      });

      await this.fetchEntries(activeSlug, kw);
    } catch (err) {
      this.setData({
        errorMsg: (err && err.message) || '加载资料失败，请稍后重试',
      });
    } finally {
      this.setData({ loading: false });
    }
  },

  async loadActiveData(silent = false) {
    if (!silent) {
      this.setData({ loading: true, errorMsg: '' });
    }
    try {
      const kw = this.data.keyword;
      const slug = this.data.activeSlug;
      if (slug === 'contacts') {
        const dirRes = await request({ url: '/users/directory' });
        const directoryAll = (dirRes && dirRes.items) || [];
        this.setData({
          directoryAll,
          directoryFiltered: directoryAll.filter((u) => matchDirectoryUser(u, kw)),
        });
      }
      await this.fetchEntries(slug, kw);
    } catch (err) {
      if (!silent) {
        this.setData({
          errorMsg: (err && err.message) || '刷新资料失败',
        });
      }
    } finally {
      if (!silent) {
        this.setData({ loading: false });
      }
    }
  },

  async fetchEntries(slug, keyword) {
    const parts = [];
    if (slug) parts.push(`categorySlug=${encodeURIComponent(slug)}`);
    if (keyword) parts.push(`q=${encodeURIComponent(keyword)}`);
    const qs = parts.length > 0 ? `?${parts.join('&')}` : '';
    const res = await request({ url: `/resources${qs}` });
    const rawItems = (res && res.items) || [];
    this.setData({
      entries: rawItems.map(decorateEntry),
    });
  },

  onCategoryTap(e) {
    const slug = e.currentTarget.dataset.slug;
    if (!slug || slug === this.data.activeSlug) return;
    this.setData({
      activeSlug: slug,
      directoryFiltered: this.data.directoryAll.filter((u) =>
        matchDirectoryUser(u, this.data.keyword)
      ),
    });
    this.loadActiveData();
  },

  onSearchInput(e) {
    const value = e.detail.value || '';
    this.setData({ searchInput: value });
    if (!value && this.data.keyword) {
      this.applyKeyword('');
    }
  },

  onSearchConfirm() {
    this.applyKeyword(this.data.searchInput.trim());
  },

  onSearchClear() {
    this.setData({ searchInput: '' });
    this.applyKeyword('');
  },

  applyKeyword(kw) {
    this.setData({
      keyword: kw,
      directoryFiltered: this.data.directoryAll.filter((u) => matchDirectoryUser(u, kw)),
    });
    this.fetchEntries(this.data.activeSlug, kw).catch((err) => {
      this.setData({ errorMsg: (err && err.message) || '检索失败' });
    });
  },

  onCallPhone(e) {
    const phone = e.currentTarget.dataset.phone;
    if (!phone) return;
    wx.makePhoneCall({
      phoneNumber: String(phone),
      fail: () => {
        // 用户取消拨号不弹错误
      },
    });
  },

  onCopyText(e) {
    const text = e.currentTarget.dataset.text;
    const label = e.currentTarget.dataset.label || '内容';
    if (!text) {
      wx.showToast({ title: `暂无可复制的${label}`, icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: String(text),
      success: () => {
        wx.showToast({ title: `已复制${label}`, icon: 'success' });
      },
    });
  },

  onOpenFile(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id || this.data.downloadingId) return;
    const entry = this.data.entries.find((item) => item.id === id);
    if (!entry) return;

    const token = getToken();
    const url = `${config.BASE_URL}${config.API_PREFIX}/resources/${id}/download`;
    this.setData({ downloadingId: id });
    wx.showLoading({ title: '正在加载附件...', mask: true });

    wx.downloadFile({
      url,
      header: {
        Authorization: `Bearer ${token}`,
      },
      success: (res) => {
        if (res.statusCode !== 200 || !res.tempFilePath) {
          wx.showToast({
            title: `下载失败 (${res.statusCode || '异常'})`,
            icon: 'none',
          });
          return;
        }
        const mime = String(entry.mimeType || '').toLowerCase();
        const ext = getFileExt(entry.originalName || entry.title);
        const isImage = mime.startsWith('image/') || IMAGE_EXTS.includes(ext);

        if (isImage) {
          wx.previewImage({
            urls: [res.tempFilePath],
            current: res.tempFilePath,
            fail: () => {
              wx.showToast({ title: '图片预览失败', icon: 'none' });
            },
          });
          return;
        }

        const openOptions = {
          filePath: res.tempFilePath,
          showMenu: true,
          fail: () => {
            wx.showToast({ title: '当前格式暂不支持直接打开', icon: 'none' });
          },
        };
        if (DOC_EXTS.includes(ext)) {
          openOptions.fileType = ext;
        }
        wx.openDocument(openOptions);
      },
      fail: () => {
        wx.showToast({ title: '网络异常，附件下载失败', icon: 'none' });
      },
      complete: () => {
        wx.hideLoading();
        this.setData({ downloadingId: 0 });
      },
    });
  },
});
