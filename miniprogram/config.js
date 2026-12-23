// 小程序后端地址配置
// 本地联调默认使用微信开发者工具测试号 + 本地 Node 服务；
// 正式上线时请改为已备案的 HTTPS / WSS 域名。
module.exports = {
  BASE_URL: 'http://127.0.0.1:3001',
  WS_URL: 'ws://127.0.0.1:3001',
  API_PREFIX: '/api/v1',
  POLL_INTERVAL_MS: 15000,
  WS_HEARTBEAT_MS: 30000,
};
