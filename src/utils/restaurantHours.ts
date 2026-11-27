export const RESTAURANT_TIMEZONE = 'Asia/Kolkata';
export const OPENING_HOUR_IST = 10; // 10:00 AM IST
export const CLOSING_HOUR_IST = 22; // 10:00 PM IST

export type RestaurantOperatingPeriod = 'before_open' | 'open' | 'after_close';

export interface IstTimeParts {
  year: number;
  month: number;
  day: number;
  hour24: number;
  minute: number;
  second: number;
  hour12: number;
  period12: 'AM' | 'PM';
  formattedTime12: string; // e.g. "07:10 AM"
  formattedTimeWithSeconds: string; // e.g. "07:10:05 AM"
  formattedDate: string; // e.g. "27 Nov 2026"
}

export interface RestaurantOperatingStatus {
  isOpen: boolean;
  period: RestaurantOperatingPeriod;
  timezone: typeof RESTAURANT_TIMEZONE;
  openingTimeLabel: string;
  closingTimeLabel: string;
  currentTimeFormatted: string; // e.g. "07:10 AM"
  currentTimeWithSeconds: string; // e.g. "07:10:05 AM"
  currentDateFormatted: string; // e.g. "27 Nov 2026"
  bannerHeadline: string;
  bannerSubtext: string;
  nextTransitionLabel: string;
  msUntilNextTransition: number;
  istParts: IstTimeParts;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/**
 * Extracts reliable Indian Standard Time (Asia/Kolkata) calendar & clock parts
 * from any UTC epoch millisecond timestamp, completely independent of the
 * browser's or server's local system timezone.
 */
export function getIstTimeParts(nowMs: number = Date.now()): IstTimeParts {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const date = new Date(safeMs);

  let year = 1970;
  let month = 1;
  let day = 1;
  let hour24 = 0;
  let minute = 0;
  let second = 0;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: RESTAURANT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const parts = formatter.formatToParts(date);
    for (const part of parts) {
      if (part.type === 'year') year = Number(part.value);
      else if (part.type === 'month') month = Number(part.value);
      else if (part.type === 'day') day = Number(part.value);
      else if (part.type === 'hour') hour24 = Number(part.value);
      else if (part.type === 'minute') minute = Number(part.value);
      else if (part.type === 'second') second = Number(part.value);
    }

    // Some JS engines emit 24 for midnight even with hourCycle: 'h23'
    if (hour24 === 24) {
      hour24 = 0;
    }
  } catch {
    // Deterministic IST fallback: UTC + 5 hours 30 minutes (no DST in India)
    const istDate = new Date(safeMs + 330 * 60 * 1000);
    year = istDate.getUTCFullYear();
    month = istDate.getUTCMonth() + 1;
    day = istDate.getUTCDate();
    hour24 = istDate.getUTCHours();
    minute = istDate.getUTCMinutes();
    second = istDate.getUTCSeconds();
  }

  const period12: 'AM' | 'PM' = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const formattedTime12 = `${pad2(hour12)}:${pad2(minute)} ${period12}`;
  const formattedTimeWithSeconds = `${pad2(hour12)}:${pad2(minute)}:${pad2(second)} ${period12}`;
  const monthLabel =
    MONTH_SHORT_NAMES[Math.max(0, Math.min(11, month - 1))] || 'Jan';
  const formattedDate = `${pad2(day)} ${monthLabel} ${year}`;

  return {
    year,
    month,
    day,
    hour24,
    minute,
    second,
    hour12,
    period12,
    formattedTime12,
    formattedTimeWithSeconds,
    formattedDate,
  };
}

/**
 * Evaluates Fusion Restaurant's daily IST operating schedule:
 * - Before 10:00:00 AM IST -> CLOSED
 * - 10:00:00 AM to 9:59:59 PM IST -> OPEN
 * - 10:00:00 PM IST onward -> CLOSED
 */
export function getRestaurantOperatingStatus(
  nowMs: number = Date.now()
): RestaurantOperatingStatus {
  const istParts = getIstTimeParts(nowMs);
  const totalSeconds =
    istParts.hour24 * 3600 + istParts.minute * 60 + istParts.second;
  const openSeconds = OPENING_HOUR_IST * 3600; // 10:00:00
  const closeSeconds = CLOSING_HOUR_IST * 3600; // 22:00:00
  const daySeconds = 24 * 3600;

  if (totalSeconds < openSeconds) {
    return {
      isOpen: false,
      period: 'before_open',
      timezone: RESTAURANT_TIMEZONE,
      openingTimeLabel: '10:00 AM IST',
      closingTimeLabel: '10:00 PM IST',
      currentTimeFormatted: istParts.formattedTime12,
      currentTimeWithSeconds: istParts.formattedTimeWithSeconds,
      currentDateFormatted: istParts.formattedDate,
      bannerHeadline:
        'Online ordering starts at 10:00 AM. We will be happy to serve you soon!',
      bannerSubtext: `Online ordering is currently unavailable because it is ${istParts.formattedTime12} IST. Ordering starts at 10:00 AM.`,
      nextTransitionLabel: 'Opens today at 10:00 AM IST',
      msUntilNextTransition: (openSeconds - totalSeconds) * 1000,
      istParts,
    };
  }

  if (totalSeconds < closeSeconds) {
    return {
      isOpen: true,
      period: 'open',
      timezone: RESTAURANT_TIMEZONE,
      openingTimeLabel: '10:00 AM IST',
      closingTimeLabel: '10:00 PM IST',
      currentTimeFormatted: istParts.formattedTime12,
      currentTimeWithSeconds: istParts.formattedTimeWithSeconds,
      currentDateFormatted: istParts.formattedDate,
      bannerHeadline: 'Online ordering is open.',
      bannerSubtext: `We are accepting online orders until 10:00 PM IST. Current time: ${istParts.formattedTime12} IST.`,
      nextTransitionLabel: 'Closes today at 10:00 PM IST',
      msUntilNextTransition: (closeSeconds - totalSeconds) * 1000,
      istParts,
    };
  }

  return {
    isOpen: false,
    period: 'after_close',
    timezone: RESTAURANT_TIMEZONE,
    openingTimeLabel: '10:00 AM IST',
    closingTimeLabel: '10:00 PM IST',
    currentTimeFormatted: istParts.formattedTime12,
    currentTimeWithSeconds: istParts.formattedTimeWithSeconds,
    currentDateFormatted: istParts.formattedDate,
    bannerHeadline:
      'Sorry, we are currently closed. Online ordering will reopen tomorrow at 10:00 AM.',
    bannerSubtext: `Online ordering is currently unavailable because it is ${istParts.formattedTime12} IST. We will reopen tomorrow at 10:00 AM.`,
    nextTransitionLabel: 'Reopens tomorrow at 10:00 AM IST',
    msUntilNextTransition: (daySeconds - totalSeconds + openSeconds) * 1000,
    istParts,
  };
}

export function formatOrderDateIst(dateInput?: Date | string | number): string {
  const ms =
    typeof dateInput === 'number'
      ? dateInput
      : dateInput instanceof Date
      ? dateInput.getTime()
      : dateInput
      ? new Date(dateInput).getTime()
      : Date.now();
  return getIstTimeParts(Number.isFinite(ms) ? ms : Date.now()).formattedDate;
}

export function formatOrderTimeIst(dateInput?: Date | string | number): string {
  const ms =
    typeof dateInput === 'number'
      ? dateInput
      : dateInput instanceof Date
      ? dateInput.getTime()
      : dateInput
      ? new Date(dateInput).getTime()
      : Date.now();
  return `${
    getIstTimeParts(Number.isFinite(ms) ? ms : Date.now()).formattedTime12
  } IST`;
}

/**
 * Computes an IST epoch timestamp for a given IST calendar date & 24-hour time.
 * Helpful for deterministic unit tests across any host machine timezone.
 */
export function buildIstTimestampMs(
  year: number,
  month: number,
  day: number,
  hour24: number,
  minute: number = 0,
  second: number = 0
): number {
  const utcMs = Date.UTC(year, month - 1, day, hour24, minute, second, 0);
  // IST is UTC+05:30 permanently (no daylight saving time)
  return utcMs - 330 * 60 * 1000;
}

/**
 * Optional preview-only query helper (?simIstTime=HH:MM or HH:MM:SS) so QA and
 * automated browser checks can inspect closed/open UI and live 09:59:58 -> 10:00:00
 * transitions without altering the real production schedule.
 * Returns null whenever no valid query override is present.
 */
export function parseSimulatedIstClockOffsetMs(
  simParam: string | null | undefined,
  referenceNowMs: number = Date.now()
): number | null {
  if (!simParam) return null;
  const match = simParam.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const todayIst = getIstTimeParts(referenceNowMs);
  const simulatedStartMs = buildIstTimestampMs(
    todayIst.year,
    todayIst.month,
    todayIst.day,
    hour,
    minute,
    second
  );
  return simulatedStartMs - referenceNowMs;
}
