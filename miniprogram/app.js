const sync = require('./utils/sync');
const { getToken } = require('./utils/request');

App({
  globalData: {
    orgName: '乡镇党政办公室协同工作台',
  },

  onLaunch() {
    if (getToken()) {
      sync.start();
    }
  },

  onShow() {
    if (getToken()) {
      sync.start();
    }
  },

  onHide() {
    sync.stop();
  },
});
