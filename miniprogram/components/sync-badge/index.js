const sync = require('../../utils/sync');

Component({
  data: {
    status: 'polling',
    lastSyncTime: '',
  },

  lifetimes: {
    attached() {
      this._unsub = sync.subscribeStatus((info) => {
        this.setData({
          status: info.status,
          lastSyncTime: info.lastSyncTime || '',
        });
      });
    },
    detached() {
      if (this._unsub) {
        this._unsub();
        this._unsub = null;
      }
    },
  },
});
