export function formatChatTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fa-IR', {
    calendar: 'persian',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatChatDateTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fa-IR', {
    calendar: 'persian',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeChatTime(value?: string | null): string {
  if (!value) return '';
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return '';

  const differenceSeconds = Math.round((Date.now() - timestamp) / 1000);
  const absoluteSeconds = Math.abs(differenceSeconds);
  const isFuture = differenceSeconds < 0;
  const suffix = isFuture ? 'دیگر' : 'قبل';
  if (absoluteSeconds < 60) return `کمتر از یک دقیقه ${suffix}`;

  let relativeValue: number;
  let unit: string;
  if (absoluteSeconds < 60 * 60) {
    relativeValue = Math.round(absoluteSeconds / 60);
    unit = 'دقیقه';
  } else if (absoluteSeconds < 24 * 60 * 60) {
    relativeValue = Math.round(absoluteSeconds / (60 * 60));
    unit = 'ساعت';
  } else if (absoluteSeconds < 30 * 24 * 60 * 60) {
    relativeValue = Math.round(absoluteSeconds / (24 * 60 * 60));
    unit = 'روز';
  } else if (absoluteSeconds < 365 * 24 * 60 * 60) {
    relativeValue = Math.round(absoluteSeconds / (30 * 24 * 60 * 60));
    unit = 'ماه';
  } else {
    relativeValue = Math.round(absoluteSeconds / (365 * 24 * 60 * 60));
    unit = 'سال';
  }

  const persianValue = String(relativeValue).replace(/\d/g, (digit) =>
    String.fromCharCode(0x06f0 + Number(digit)),
  );
  return `${persianValue} ${unit} ${suffix}`;
}
