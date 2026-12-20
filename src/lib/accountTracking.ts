/**
 * Account activity tracking (founder order 2026-12-20).
 *
 * Records what a signed-in account does on wonderlandsworld.com — page
 * views (URL, title, seconds on page), clicks (element label and, for
 * links, the destination URL), session start/end with total time, and
 * key actions wired in the app (see trackAction call sites). Events are
 * buffered and flushed in batches to public.account_activity_events
 * (RLS: users insert only their own rows; only main admins can read).
 *
 * PRIVACY BOUNDARY: labels and URLs only. This module never reads form
 * field values, passwords, or payment data. Clicks are recorded only on
 * links, buttons and button-like elements — never on text inputs,
 * selects or textareas.
 *
 * Nothing here renders UI; the Command Center reads the data in
 * src/components/admin/AccountActivityPanel.tsx. Tracked accounts see
 * no sign of the tracking.
 */
import { supabase } from '@/integrations/supabase/client';

export type ActivityEventType = 'page_view' | 'click' | 'session_start' | 'session_end' | 'action';

interface QueuedEvent {
  user_id: string;
  session_id: string;
  event_type: ActivityEventType;
  page_url: string | null;
  target_url: string | null;
  element_label: string | null;
  duration_seconds: number | null;
  metadata: Record<string, unknown>;
}

const TABLE = 'account_activity_events';
// Same public project URL + publishable (anon) key as
// src/integrations/supabase/client.ts — public values, already in the
// shipped bundle; needed here to send the final batch with keepalive.
const SUPABASE_REST_URL = 'https://bwngxlbnavnhbtahyzbf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ3bmd4bGJuYXZuaGJ0YWh5emJmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTI5NzM0NjMsImV4cCI6MjA2ODU0OTQ2M30.MaEd-hUQAK9S1zaC5L1Caev2oEPCpnIzBJ1kPCv3uOU';
const FLUSH_INTERVAL_MS = 5000;
const MAX_QUEUE_BEFORE_FLUSH = 25;
const SESSION_KEY = 'ww_activity_session';

let currentUserId: string | null = null;
let sessionId: string | null = null;
let sessionStartedAt = 0;
let queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;
let listenersOn = false;

let currentPage: { url: string; enteredAt: number } | null = null;

const nowSeconds = () => Math.floor(Date.now() / 1000);

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function parseUserAgent(ua: string): { device_type: string; browser: string } {
  const device_type = /iPad|Tablet/i.test(ua)
    ? 'tablet'
    : /Mobi|Android|iPhone|iPod/i.test(ua)
      ? 'phone'
      : 'desktop';
  let browser = 'Other';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return { device_type, browser };
}

function enqueue(event: Omit<QueuedEvent, 'user_id' | 'session_id'>) {
  if (!currentUserId || !sessionId) return;
  queue.push({ ...event, user_id: currentUserId, session_id: sessionId });
  if (queue.length >= MAX_QUEUE_BEFORE_FLUSH) void flushActivity();
}

/**
 * Flush buffered events. With keepalive=true the batch is sent with a
 * raw fetch that survives page unload (used on pagehide and right
 * before full-page redirects); otherwise it goes through the Supabase
 * client. Failures drop the batch silently — tracking must never break
 * or slow the app for the tracked account.
 */
export async function flushActivity(keepalive = false): Promise<void> {
  if (!queue.length) return;
  const batch = queue;
  queue = [];
  try {
    if (keepalive) {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch(`${SUPABASE_REST_URL}/rest/v1/${TABLE}`, {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(batch),
      });
    } else {
      await (supabase as any).from(TABLE).insert(batch);
    }
  } catch {
    /* tracking is best-effort; never surface errors to the account */
  }
}

function closeCurrentPage() {
  if (!currentPage) return;
  const duration = Math.max(0, nowSeconds() - currentPage.enteredAt);
  enqueue({
    event_type: 'page_view',
    page_url: currentPage.url,
    target_url: null,
    element_label: null,
    duration_seconds: duration,
    metadata: {
      title: typeof document !== 'undefined' ? document.title : '',
      arrived_at: new Date(currentPage.enteredAt * 1000).toISOString(),
    },
  });
  currentPage = null;
}

/** Called by the React mount on every route change. */
export function handleTrackedRouteChange(url: string) {
  if (!currentUserId) return;
  if (currentPage?.url === url) return;
  closeCurrentPage();
  currentPage = { url, enteredAt: nowSeconds() };
}

function labelForElement(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label');
  if (aria?.trim()) return aria.trim().slice(0, 120);
  if (el instanceof HTMLInputElement) return (el.value || el.getAttribute('placeholder') || 'Button').slice(0, 120);
  const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  return (text || el.getAttribute('title') || el.tagName.toLowerCase()).slice(0, 120);
}

function onClickCapture(e: MouseEvent) {
  if (!currentUserId) return;
  const target = e.target as HTMLElement | null;
  if (!target || typeof target.closest !== 'function') return;
  // Never record interactions with form fields (values are never read).
  if (target.closest('input[type="password"], textarea, select')) return;
  const el = target.closest<HTMLElement>('a, button, [role="button"], input[type="submit"], input[type="button"]');
  if (!el) return;
  if (el instanceof HTMLInputElement && el.type !== 'submit' && el.type !== 'button') return;
  const anchor = el.closest('a');
  enqueue({
    event_type: 'click',
    page_url: window.location.pathname + window.location.search,
    target_url: anchor?.href || null,
    element_label: labelForElement(el),
    duration_seconds: null,
    metadata: {},
  });
}

function onPageHide() {
  closeCurrentPage();
  if (sessionId && sessionStartedAt) {
    enqueue({
      event_type: 'session_end',
      page_url: window.location.pathname + window.location.search,
      target_url: null,
      element_label: null,
      duration_seconds: Math.max(0, nowSeconds() - sessionStartedAt),
      metadata: {},
    });
  }
  void flushActivity(true);
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    // Close the current page segment so hidden time is not counted;
    // a fresh segment opens when the tab becomes visible again.
    closeCurrentPage();
    void flushActivity(true);
  } else if (document.visibilityState === 'visible' && currentUserId && !currentPage) {
    currentPage = {
      url: window.location.pathname + window.location.search,
      enteredAt: nowSeconds(),
    };
  }
}

/** Start tracking for a signed-in user. Safe to call repeatedly. */
export function startAccountTracking(userId: string) {
  if (currentUserId === userId && sessionId) return;
  if (currentUserId && currentUserId !== userId) stopAccountTracking();
  currentUserId = userId;

  // Reuse the browsing session's id so a page reload stays one session.
  let stored: { id: string; userId: string } | null = null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch { /* private mode */ }
  if (stored && stored.userId === userId) {
    sessionId = stored.id;
  } else {
    sessionId = randomId();
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: sessionId, userId }));
    } catch { /* private mode */ }
    sessionStartedAt = nowSeconds();
    const { device_type, browser } = parseUserAgent(navigator.userAgent);
    enqueue({
      event_type: 'session_start',
      page_url: window.location.pathname + window.location.search,
      target_url: null,
      element_label: null,
      duration_seconds: null,
      metadata: { device_type, browser, user_agent: navigator.userAgent },
    });
  }
  if (!sessionStartedAt) sessionStartedAt = nowSeconds();
  currentPage = {
    url: window.location.pathname + window.location.search,
    enteredAt: nowSeconds(),
  };

  if (!listenersOn) {
    document.addEventListener('click', onClickCapture, true);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    listenersOn = true;
  }
  if (!flushTimer) flushTimer = setInterval(() => void flushActivity(), FLUSH_INTERVAL_MS);
  void flushActivity();
}

/** Stop tracking (sign-out). Flushes the closing page view first. */
export function stopAccountTracking() {
  closeCurrentPage();
  void flushActivity(true);
  currentUserId = null;
  sessionId = null;
  sessionStartedAt = 0;
  if (listenersOn) {
    document.removeEventListener('click', onClickCapture, true);
    window.removeEventListener('pagehide', onPageHide);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    listenersOn = false;
  }
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
}

/**
 * Record a key action. Wired at the app's identifiable action points
 * (proposal submitted, message sent, checkout opened, ...). `action`
 * is a stable key stored in metadata; label is what the admin timeline
 * shows. No-ops when nobody is signed in.
 */
export function trackAction(
  action: string,
  opts?: { label?: string; targetUrl?: string; metadata?: Record<string, unknown> },
) {
  if (!currentUserId) return;
  enqueue({
    event_type: 'action',
    page_url: typeof window !== 'undefined' ? window.location.pathname + window.location.search : null,
    target_url: opts?.targetUrl ?? null,
    element_label: opts?.label ?? null,
    duration_seconds: null,
    metadata: { action, ...(opts?.metadata ?? {}) },
  });
  void flushActivity();
}
