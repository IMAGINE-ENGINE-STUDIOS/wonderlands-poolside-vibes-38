/**
 * Account Activity (Command Center) — founder order 2026-12-20.
 * Every account's tracked activity on wonderlandsworld.com, from
 * public.account_activity_events (written by src/lib/accountTracking.ts;
 * RLS: users insert only their own events, reads are main-admin only).
 * List: newest accounts first — company or name, email, role, registered
 * date, last seen, total time on platform, pages visited. Click an
 * account for its full timeline (visits, clicks, actions, with times
 * and durations) and a per-page summary. Filter: new accounts (last 30
 * days) or all. Tracking starts when this ships — activity from before
 * the ship cannot be recovered and is not shown.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ArrowLeft, Clock, MousePointerClick, Globe, Play, Square, Zap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

type ProfileRow = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  role: string;
  created_at: string;
};

type EventRow = {
  id: string;
  user_id: string;
  company_id: string | null;
  session_id: string;
  event_type: 'page_view' | 'click' | 'session_start' | 'session_end' | 'action';
  page_url: string | null;
  target_url: string | null;
  element_label: string | null;
  duration_seconds: number | null;
  metadata: Record<string, any> | null;
  created_at: string;
};

type AccountSummary = {
  profile: ProfileRow;
  companyName: string;
  lastSeen: string | null;
  totalSeconds: number;
  pagesVisited: number;
  sessions: number;
};

const ACTION_LABELS: Record<string, string> = {
  profile_completed: 'Profile completed',
  bidding_setup_started: 'Bidding setup started',
  checkout_opened: 'Checkout opened',
  payment_completed: 'Payment completed',
  bid_proposal_sent: 'Bid / proposal sent',
  message_sent: 'Message sent',
  project_opened: 'Project opened',
};

const fmtDuration = (seconds: number | null | undefined): string => {
  if (!seconds || seconds <= 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const fmtDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const fmtDateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });

const accountDisplayName = (p: ProfileRow): string => {
  if (p.company_name?.trim()) return p.company_name.trim();
  const name = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim();
  return name || p.email;
};

const AccountActivityPanel: React.FC = () => {
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [companies, setCompanies] = useState<Record<string, string>>({});
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [filter, setFilter] = useState<'new' | 'all'>('new');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<EventRow[] | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [profilesRes, companiesRes, eventsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, email, first_name, last_name, company_name, role, created_at')
        .order('created_at', { ascending: false }),
      supabase.from('companies').select('id, name'),
      (supabase as any)
        .from('account_activity_events')
        .select('id, user_id, company_id, session_id, event_type, page_url, target_url, element_label, duration_seconds, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(10000),
    ]);
    if (profilesRes.data) setProfiles(profilesRes.data as ProfileRow[]);
    if (companiesRes.data) {
      const map: Record<string, string> = {};
      for (const c of companiesRes.data as { id: string; name: string }[]) map[c.id] = c.name;
      setCompanies(map);
    }
    if (eventsRes.error) {
      // Table not created live yet (the migration SQL ships with this
      // section and must be run in the Supabase dashboard — the project
      // has no GitHub integration, so a push alone does not create it).
      setTableMissing(true);
      setEvents([]);
    } else {
      setTableMissing(false);
      setEvents((eventsRes.data ?? []) as EventRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const summaries = useMemo<AccountSummary[]>(() => {
    const byUser = new Map<string, EventRow[]>();
    for (const e of events) {
      const list = byUser.get(e.user_id) ?? [];
      list.push(e);
      byUser.set(e.user_id, list);
    }
    return profiles.map((profile) => {
      const rows = byUser.get(profile.id) ?? [];
      const pageViews = rows.filter((r) => r.event_type === 'page_view');
      const latest = rows[0];
      return {
        profile,
        companyName:
          (latest?.company_id && companies[latest.company_id]) ||
          profile.company_name?.trim() ||
          accountDisplayName(profile),
        lastSeen: latest?.created_at ?? null,
        totalSeconds: pageViews.reduce((sum, r) => sum + (r.duration_seconds ?? 0), 0),
        pagesVisited: pageViews.length,
        sessions: rows.filter((r) => r.event_type === 'session_start').length,
      };
    });
  }, [profiles, events, companies]);

  const visible = useMemo(() => {
    if (filter === 'all') return summaries;
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    return summaries.filter((s) => new Date(s.profile.created_at).getTime() >= cutoff);
  }, [summaries, filter]);

  const openAccount = async (userId: string) => {
    setSelectedId(userId);
    setTimeline(null);
    setTimelineLoading(true);
    const { data } = await (supabase as any)
      .from('account_activity_events')
      .select('id, user_id, company_id, session_id, event_type, page_url, target_url, element_label, duration_seconds, metadata, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(2000);
    setTimeline((data ?? []) as EventRow[]);
    setTimelineLoading(false);
  };

  const selected = summaries.find((s) => s.profile.id === selectedId) ?? null;

  const pageSummary = useMemo(() => {
    if (!timeline) return [];
    const byPage = new Map<string, { url: string; title: string; visits: number; seconds: number }>();
    for (const e of timeline) {
      if (e.event_type !== 'page_view' || !e.page_url) continue;
      const row = byPage.get(e.page_url) ?? {
        url: e.page_url,
        title: (e.metadata?.title as string) || '',
        visits: 0,
        seconds: 0,
      };
      row.visits += 1;
      row.seconds += e.duration_seconds ?? 0;
      if (e.metadata?.title) row.title = e.metadata.title as string;
      byPage.set(e.page_url, row);
    }
    return [...byPage.values()].sort((a, b) => b.seconds - a.seconds);
  }, [timeline]);

  const renderEvent = (e: EventRow) => {
    const time = fmtDateTime(e.created_at);
    switch (e.event_type) {
      case 'session_start':
        return {
          icon: <Play className="h-3.5 w-3.5" />,
          title: 'Session started',
          detail: [e.metadata?.device_type, e.metadata?.browser].filter(Boolean).join(' · ') || null,
          time,
        };
      case 'session_end':
        return {
          icon: <Square className="h-3.5 w-3.5" />,
          title: 'Session ended',
          detail: e.duration_seconds ? `Total session ${fmtDuration(e.duration_seconds)}` : null,
          time,
        };
      case 'page_view':
        return {
          icon: <Globe className="h-3.5 w-3.5" />,
          title: `Visited ${(e.metadata?.title as string) || e.page_url || 'a page'}`,
          detail: `${e.page_url ?? ''}${e.duration_seconds ? ` — ${fmtDuration(e.duration_seconds)} on page` : ''}`,
          time,
        };
      case 'click':
        return {
          icon: <MousePointerClick className="h-3.5 w-3.5" />,
          title: `Clicked "${e.element_label || 'element'}"`,
          detail: e.target_url ? `Goes to ${e.target_url}` : e.page_url ? `On ${e.page_url}` : null,
          time,
        };
      case 'action': {
        const key = (e.metadata?.action as string) || '';
        return {
          icon: <Zap className="h-3.5 w-3.5" />,
          title: ACTION_LABELS[key] || key || 'Action',
          detail: e.element_label || null,
          time,
        };
      }
      default:
        return { icon: <Clock className="h-3.5 w-3.5" />, title: e.event_type, detail: null, time };
    }
  };

  return (
    <Card className="border border-neutral-200 bg-white shadow-sm">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-black">
              <Clock className="h-5 w-5 text-black" />
              Account Activity
            </CardTitle>
            <CardDescription className="text-neutral-600">
              What each account visits, clicks and does on the platform, and how long they stay.
              Tracking starts when this ships — earlier visits cannot be recovered.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-md border border-neutral-200 overflow-hidden">
              <button
                onClick={() => setFilter('new')}
                className={`px-3 py-1.5 text-xs font-medium ${filter === 'new' ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700 hover:bg-neutral-50'}`}
              >
                New accounts · 30 days
              </button>
              <button
                onClick={() => setFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium ${filter === 'all' ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700 hover:bg-neutral-50'}`}
              >
                All accounts
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="gap-2">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {tableMissing && (
          <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            The activity table is not live yet. Run the migration SQL
            (supabase/migrations/20261220120000_account_activity_events.sql) once in the
            Supabase dashboard SQL editor for this project — the push alone does not
            create the table. Activity starts recording as soon as the table exists.
          </div>
        )}

        {!selected && (
          <>
            {loading ? (
              <p className="text-sm text-neutral-500 py-8 text-center">Loading accounts…</p>
            ) : visible.length === 0 ? (
              <p className="text-sm text-neutral-500 py-8 text-center">
                {filter === 'new' ? 'No accounts registered in the last 30 days.' : 'No accounts found.'}
              </p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {visible.map((s) => (
                  <button
                    key={s.profile.id}
                    onClick={() => void openAccount(s.profile.id)}
                    className="w-full text-left py-3 px-2 rounded-md hover:bg-neutral-50 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-black truncate">{s.companyName}</span>
                          <Badge variant="secondary" className="text-[10px]">{s.profile.role}</Badge>
                        </div>
                        <div className="text-xs text-neutral-500 truncate">{s.profile.email}</div>
                      </div>
                      <div className="flex gap-4 sm:gap-6 text-right text-xs text-neutral-600">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-neutral-400">Registered</div>
                          <div className="font-medium text-black">{fmtDate(s.profile.created_at)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-neutral-400">Last seen</div>
                          <div className="font-medium text-black">{s.lastSeen ? fmtDateTime(s.lastSeen) : 'No visits yet'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-neutral-400">Time on platform</div>
                          <div className="font-medium text-black">{fmtDuration(s.totalSeconds)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-neutral-400">Pages visited</div>
                          <div className="font-medium text-black">{s.pagesVisited}</div>
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {selected && (
          <div>
            <button
              onClick={() => { setSelectedId(null); setTimeline(null); }}
              className="mb-4 inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-black"
            >
              <ArrowLeft className="h-4 w-4" /> All accounts
            </button>
            <div className="mb-6">
              <h3 className="text-xl font-semibold text-black">{selected.companyName}</h3>
              <p className="text-sm text-neutral-500">
                {selected.profile.email} · {selected.profile.role} · registered {fmtDate(selected.profile.created_at)}
                {' '}· {fmtDuration(selected.totalSeconds)} on platform · {selected.pagesVisited} page visits · {selected.sessions} sessions
              </p>
            </div>

            {pageSummary.length > 0 && (
              <div className="mb-8">
                <h4 className="text-xs font-bold uppercase tracking-[0.18em] text-neutral-500 mb-3">Pages summary</h4>
                <div className="divide-y divide-neutral-100 rounded-md border border-neutral-200">
                  {pageSummary.map((p) => (
                    <div key={p.url} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-black truncate">{p.title || p.url}</div>
                        <div className="text-xs text-neutral-500 truncate">{p.url}</div>
                      </div>
                      <div className="text-xs text-neutral-600">
                        {p.visits} visit{p.visits === 1 ? '' : 's'} · {fmtDuration(p.seconds)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <h4 className="text-xs font-bold uppercase tracking-[0.18em] text-neutral-500 mb-3">Timeline</h4>
            {timelineLoading ? (
              <p className="text-sm text-neutral-500 py-6 text-center">Loading timeline…</p>
            ) : !timeline || timeline.length === 0 ? (
              <p className="text-sm text-neutral-500 py-6 text-center">
                No activity recorded for this account yet. Tracking starts when this ships —
                visits from before the ship cannot be recovered.
              </p>
            ) : (
              <div className="space-y-1">
                {timeline.map((e) => {
                  const r = renderEvent(e);
                  return (
                    <div key={e.id} className="flex items-start gap-3 px-2 py-2 rounded-md hover:bg-neutral-50">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-600">
                        {r.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-black truncate">{r.title}</div>
                        {r.detail && <div className="text-xs text-neutral-500 break-all">{r.detail}</div>}
                      </div>
                      <div className="shrink-0 text-xs text-neutral-400">{r.time}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default AccountActivityPanel;
