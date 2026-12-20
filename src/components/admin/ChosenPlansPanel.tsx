/**
 * Chosen Plans (Command Center) — founder order 2026-12-20.
 * The plan each company picked in the /memberships plan builder when
 * they signed up. The registration wiring records the plan in the
 * account's auth user metadata at signup (src/lib/chosenPlan.ts,
 * src/components/AuthPage.tsx); the ship time SQL in
 * supabase/migrations/20261220180000_chosen_plan_on_companies.sql lifts
 * it onto public.companies (chosen_plan_licenses, chosen_plan_bidding,
 * chosen_plan_recorded_at), which this section reads. Companies with no
 * recorded plan say so plainly. Display only: nothing here bills or
 * charges anyone.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ClipboardList } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  PLAN_LICENSE_PRICE,
  PLAN_BIDDING_PRICE,
  planMoney,
} from '@/lib/chosenPlan';

/**
 * The offer as the founder ruled it on 2026-12-20 (16:13 ET, clarified
 * 16:43 ET): the top license is 499 per seat for December only, then
 * 899 per seat per month from January, until anything is changed.
 * Everything per seat. The December saving against 899 is 400 per
 * seat, December only. This supersedes the same day 449.50 first year
 * offer everywhere; those figures must not appear here.
 * (src/lib/chosenPlan.ts still carries the superseded offer for the
 * registration surfaces until the correction job lands there; the
 * 899 regular price and the 150 bidding price above are unchanged.)
 */
const DECEMBER_SEAT_PRICE = 499;
const DECEMBER_SAVING_PER_SEAT = 400;

type CompanyRow = {
  id: string;
  name: string;
  email: string | null;
  status: string;
  created_at: string;
  chosen_plan_licenses: number | null;
  chosen_plan_bidding: boolean | null;
  chosen_plan_recorded_at: string | null;
};

const fmtDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const hasPlan = (c: CompanyRow): boolean =>
  c.chosen_plan_licenses !== null || c.chosen_plan_bidding !== null;

const ChosenPlansPanel: React.FC = () => {
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [columnsMissing, setColumnsMissing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('companies')
      .select('id, name, email, status, created_at, chosen_plan_licenses, chosen_plan_bidding, chosen_plan_recorded_at')
      .order('created_at', { ascending: false });
    if (error) {
      // Plan columns not live yet (the ship time SQL ships with this
      // section and must be run in the Supabase dashboard — the project
      // has no GitHub integration, so a push alone does not add them).
      setColumnsMissing(true);
      setCompanies([]);
    } else {
      setColumnsMissing(false);
      setCompanies((data ?? []) as CompanyRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Companies that chose a plan come first, newest plan first; the rest
  // follow by signup date, newest first.
  const ordered = useMemo(() => {
    const withPlan = companies.filter(hasPlan);
    const withoutPlan = companies.filter((c) => !hasPlan(c));
    withPlan.sort((a, b) =>
      new Date(b.chosen_plan_recorded_at ?? b.created_at).getTime() -
      new Date(a.chosen_plan_recorded_at ?? a.created_at).getTime());
    return [...withPlan, ...withoutPlan];
  }, [companies]);

  const renderPlan = (c: CompanyRow) => {
    const seats = c.chosen_plan_licenses ?? 0;
    const bidding = c.chosen_plan_bidding ?? false;
    const decemberSeats = seats * DECEMBER_SEAT_PRICE;
    const januarySeats = seats * PLAN_LICENSE_PRICE;
    const decemberSaving = seats * DECEMBER_SAVING_PER_SEAT;
    const totalDecember = decemberSeats + (bidding ? PLAN_BIDDING_PRICE : 0);
    const totalJanuary = januarySeats + (bidding ? PLAN_BIDDING_PRICE : 0);
    const planDate = c.chosen_plan_recorded_at ?? c.created_at;
    return (
      <div className="mt-2 space-y-1 text-sm text-neutral-700">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-black">
            {seats > 0
              ? `${seats} seat${seats === 1 ? '' : 's'}${bidding ? ' plus bidding' : ''}`
              : 'Bidding only'}
          </span>
          <Badge variant="secondary" className="text-[10px]">Plan chosen {fmtDate(planDate)}</Badge>
        </div>
        {seats > 0 && (
          <>
            <p>{planMoney(DECEMBER_SEAT_PRICE)} dollars for each seat for December, {planMoney(decemberSeats)} dollars in total.</p>
            <p>Saving: {planMoney(DECEMBER_SAVING_PER_SEAT)} dollars for each seat in December only, {planMoney(decemberSaving)} dollars in total.</p>
            <p>From January, each seat costs {planMoney(PLAN_LICENSE_PRICE)} dollars a month.</p>
          </>
        )}
        <p>{bidding
          ? `Bidding is included at ${planMoney(PLAN_BIDDING_PRICE)} dollars a month.`
          : 'Bidding is not included.'}</p>
        <p className="font-medium text-black">Total for December: {planMoney(totalDecember)} dollars. From January: {planMoney(totalJanuary)} dollars a month.</p>
      </div>
    );
  };

  return (
    <Card className="border border-neutral-200 bg-white shadow-sm">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-black">
              <ClipboardList className="h-5 w-5 text-black" />
              Chosen Plans
            </CardTitle>
            <CardDescription className="text-neutral-600">
              The plan each company picked on the memberships page when they signed up.
              Nothing here bills or charges anyone. It is here so you can see what each company chose.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {columnsMissing && (
          <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            The plan columns are not live yet. Run the ship time SQL
            (supabase/migrations/20261220180000_chosen_plan_on_companies.sql) once in the
            Supabase dashboard SQL editor for this project. The push alone does not
            add the columns. Plans start showing as soon as the SQL has run.
          </div>
        )}

        {loading ? (
          <p className="text-sm text-neutral-500 py-8 text-center">Loading companies…</p>
        ) : ordered.length === 0 && !columnsMissing ? (
          <p className="text-sm text-neutral-500 py-8 text-center">No companies found.</p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {ordered.map((c) => (
              <div key={c.id} className="py-3 px-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-black">{c.name}</span>
                  <Badge variant="secondary" className="text-[10px]">{c.status}</Badge>
                </div>
                <div className="text-xs text-neutral-500">
                  {c.email ?? 'No email on record'} · Signed up {fmtDate(c.created_at)}
                </div>
                {hasPlan(c) ? renderPlan(c) : (
                  <p className="mt-2 text-sm font-medium text-neutral-600">No plan chosen</p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default ChosenPlansPanel;
