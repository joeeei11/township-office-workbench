export interface Clock {
  now(): Date;
  nowIso(): string;
  /** Current local date formatted as YYYY-MM-DD in Asia/Shanghai */
  today(): string;
}

const shanghaiDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatShanghaiDate(date: Date): string {
  const parts = shanghaiDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function formatShanghaiWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  const names = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return names[dt.getUTCDay()] ?? '星期一';
}

export function formatShanghaiTime(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export const systemClock: Clock = {
  now: () => new Date(),
  nowIso: () => new Date().toISOString(),
  today: () => formatShanghaiDate(new Date()),
};

export function createFixedClock(isoString: string): Clock {
  let current = new Date(isoString);
  return {
    now: () => new Date(current.getTime()),
    nowIso: () => current.toISOString(),
    today: () => formatShanghaiDate(current),
  };
}
