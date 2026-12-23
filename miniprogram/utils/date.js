// 兼容 iOS 的日期工具：所有带 `-` 的日期字符串传给 new Date() 前统一替换为 `/`
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function parseDate(str) {
  if (!str) return new Date();
  if (str instanceof Date) return str;
  const normalized = String(str).trim().replace(/-/g, '/').replace('T', ' ');
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
}

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function todayYmd() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function formatTimeHm(dateInput) {
  const dt = parseDate(dateInput);
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function formatShortDate(dateStr) {
  if (!dateStr) return '未设定';
  const parts = String(dateStr).split('-');
  if (parts.length < 3) return dateStr;
  return `${parts[1]}-${parts[2]}`;
}

function formatWeekday(dateStr) {
  const dt = parseDate(dateStr);
  return WEEKDAYS[dt.getDay()] || '';
}

module.exports = {
  parseDate,
  todayYmd,
  formatTimeHm,
  formatShortDate,
  formatWeekday,
};
