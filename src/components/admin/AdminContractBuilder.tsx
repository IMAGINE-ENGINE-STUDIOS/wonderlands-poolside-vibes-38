import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FilePlus2, RefreshCw, Copy, ExternalLink, Plus, Trash2, Link2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  ContractSample,
  ContractBuildInput,
  PaymentInstallment,
  SAMPLE_LABELS,
  paymentSum,
  paymentsValid,
  createBuiltContract,
  prefillFromQuote,
  prefillFromInvoice,
  readBuiltContracts,
  rememberBuiltContract,
  BuiltContractRecord,
  QuoteSource,
  InvoiceSource,
} from '@/lib/contractBuilder';

/**
 * Contract Builder (Filing 30) — build a contract from a sample and
 * save it as a real contract record (a contract_drafts row, created
 * through the same RPC the contract page's Share flow uses). The
 * customer link is contract.html?c=<id>; signing and finalizing work
 * exactly as for quote-generated contracts, and the signed copy lands
 * in the Sign Contracts tab when it is finalized.
 *
 * A build can start blank, or from an existing quote / invoice — the
 * customer, lines and total are carried from the source record and
 * the source is named in the contract's Exhibit A reference.
 */

interface DraftRow {
  id: string;
  client_name: string | null;
  contract_price: string | null;
  proposal_no: string | null;
  is_final: boolean | null;
}

const PRESETS: { label: string; payments: PaymentInstallment[] }[] = [
  {
    label: '70 / 30',
    payments: [
      { percent: 70, trigger: 'on signing' },
      { percent: 30, trigger: 'when the permits are approved' },
    ],
  },
  {
    label: '35 / 35 / 30',
    payments: [
      { percent: 35, trigger: 'on signing' },
      { percent: 35, trigger: 'when the engineering plans are done' },
      { percent: 30, trigger: 'when the permits are approved' },
    ],
  },
  {
    label: '30 / 35 / 25 / 10',
    payments: [
      { percent: 30, trigger: 'upon execution of this Agreement' },
      { percent: 35, trigger: 'upon permit approval and prior to commencement of construction activities' },
      { percent: 25, trigger: 'upon permits approval, documented by Contractor with a written progress update to Client' },
      { percent: 10, trigger: 'upon final inspection approval or substantial completion, whichever occurs first' },
    ],
  },
];

const emptyForm = () => ({
  sample: 'standard' as ContractSample,
  clientName: '',
  clientEmail: '',
  clientAddress: '',
  projectAddress: '',
  proposalNo: '',
  proposalDate: '',
  contractPrice: '',
  scopeSummary: '',
  equipLine: '',
  featuresText: '',
  payments: [
    { percent: 70, trigger: 'on signing' },
    { percent: 30, trigger: 'when the permits are approved' },
  ] as PaymentInstallment[],
  warrantyYears: 1,
});

const AdminContractBuilder = () => {
  const { toast } = useToast();
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [createdLink, setCreatedLink] = useState<string | null>(null);

  const [sourceKind, setSourceKind] = useState<'blank' | 'quote' | 'invoice'>('blank');
  const [sourceLabel, setSourceLabel] = useState('');
  const [quotes, setQuotes] = useState<QuoteSource[]>([]);
  const [invoices, setInvoices] = useState<InvoiceSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);

  const [builtHere, setBuiltHere] = useState<BuiltContractRecord[]>(() => readBuiltContracts());
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(true);

  const set = <K extends keyof ReturnType<typeof emptyForm>>(key: K, val: ReturnType<typeof emptyForm>[K]) =>
    setForm(f => ({ ...f, [key]: val }));

  const sum = useMemo(() => paymentSum(form.payments), [form.payments]);
  const scheduleOk = paymentsValid(form.payments);
  const canSave = !saving && form.clientName.trim().length > 0 && scheduleOk;

  const loadDrafts = useCallback(async () => {
    setDraftsLoading(true);
    const { data, error } = await (supabase as any)
      .from('contract_drafts')
      .select('id, client_name, contract_price, proposal_no, is_final')
      .limit(50);
    if (!error && data) setDrafts(data as DraftRow[]);
    setDraftsLoading(false);
  }, []);

  useEffect(() => {
    loadDrafts();
  }, [loadDrafts]);

  const loadSources = useCallback(
    async (kind: 'quote' | 'invoice') => {
      setSourcesLoading(true);
      if (kind === 'quote') {
        const { data, error } = await (supabase as any)
          .from('user_quotations')
          .select('id, name, email, address, pool_model, total_quote_amount, created_at')
          .order('created_at', { ascending: false })
          .limit(50);
        if (error) toast({ title: 'Could not load quotes', description: error.message, variant: 'destructive' });
        else setQuotes((data as QuoteSource[]) ?? []);
      } else {
        const { data, error } = await (supabase as any)
          .from('invoices')
          .select('id, invoice_number, customer_name, customer_email, customer_address, total_amount, line_items, invoice_date, quotation_id')
          .order('created_at', { ascending: false })
          .limit(50);
        if (error) toast({ title: 'Could not load invoices', description: error.message, variant: 'destructive' });
        else setInvoices((data as InvoiceSource[]) ?? []);
      }
      setSourcesLoading(false);
    },
    [toast],
  );

  const chooseSourceKind = (kind: 'blank' | 'quote' | 'invoice') => {
    setSourceKind(kind);
    setSourceLabel('');
    setCreatedLink(null);
    if (kind === 'blank') setForm(emptyForm());
    else loadSources(kind);
  };

  const applyPrefill = (partial: Partial<ContractBuildInput>, label: string) => {
    const { featureLines, ...rest } = partial;
    setForm(f => ({
      ...f,
      ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
      ...(featureLines ? { featuresText: featureLines.join('\n') } : {}),
    }));
    setSourceLabel(label);
    setCreatedLink(null);
    toast({ title: 'Carried from the source record', description: label });
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const input = {
        sample: form.sample,
        clientName: form.clientName,
        clientEmail: form.clientEmail,
        clientAddress: form.clientAddress,
        projectAddress: form.projectAddress,
        proposalNo: form.proposalNo,
        proposalDate: form.proposalDate,
        contractPrice: form.contractPrice,
        scopeSummary: form.scopeSummary,
        equipLine: form.equipLine,
        featureLines: form.featuresText.split('\n').map(s => s.trim()).filter(Boolean),
        payments: form.payments,
        warrantyYears: form.warrantyYears,
      };
      const created = await createBuiltContract(input);
      setCreatedLink(created.link);
      rememberBuiltContract({
        draftId: created.id,
        link: created.link,
        clientName: form.clientName,
        contractPrice: form.contractPrice,
        sample: form.sample,
        sourceKind: sourceKind === 'blank' ? 'blank' : sourceKind,
        sourceLabel,
        createdAt: new Date().toISOString(),
      });
      setBuiltHere(readBuiltContracts());
      toast({ title: 'Contract created', description: 'The customer link is ready below.' });
      loadDrafts();
    } catch (err) {
      toast({
        title: 'Could not create the contract',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: 'Link copied' });
    } catch {
      toast({ title: 'Copy failed', description: 'Select the link and copy it manually.', variant: 'destructive' });
    }
  };

  const updatePayment = (i: number, patch: Partial<PaymentInstallment>) =>
    set('payments', form.payments.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-black">
            <FilePlus2 className="h-5 w-5 text-black" />
            Contract Builder
          </CardTitle>
          <p className="text-sm text-neutral-600">
            Build a contract from a sample and save it as a real contract record with its own customer
            link — no quote needed. Start blank, or start from an existing quote or invoice and the
            customer, items and total are carried over, with the source named in Exhibit A. Signing
            works exactly as on any contract; the signed copy appears under Sign Contracts.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Source */}
          <div className="space-y-2">
            <Label className="text-black">Start from</Label>
            <div className="flex flex-wrap gap-2">
              <Button variant={sourceKind === 'blank' ? 'default' : 'outline'} size="sm" onClick={() => chooseSourceKind('blank')}>
                Blank contract
              </Button>
              <Button variant={sourceKind === 'quote' ? 'default' : 'outline'} size="sm" onClick={() => chooseSourceKind('quote')}>
                A quote
              </Button>
              <Button variant={sourceKind === 'invoice' ? 'default' : 'outline'} size="sm" onClick={() => chooseSourceKind('invoice')}>
                An invoice
              </Button>
            </div>
            {sourceKind === 'quote' && (
              <select
                className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                defaultValue=""
                onChange={e => {
                  const q = quotes.find(x => x.id === e.target.value);
                  if (q) {
                    applyPrefill(
                      prefillFromQuote(q),
                      `Quote for ${q.name} — ${new Date(q.created_at).toLocaleDateString('en-US')}`,
                    );
                  }
                }}
              >
                <option value="" disabled>
                  {sourcesLoading ? 'Loading quotes…' : 'Choose a quote…'}
                </option>
                {quotes.map(q => (
                  <option key={q.id} value={q.id}>
                    {q.name} — {q.pool_model || 'Quote'} — ${Number(q.total_quote_amount || 0).toLocaleString()} —{' '}
                    {new Date(q.created_at).toLocaleDateString('en-US')}
                  </option>
                ))}
              </select>
            )}
            {sourceKind === 'invoice' && (
              <select
                className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                defaultValue=""
                onChange={e => {
                  const inv = invoices.find(x => x.id === e.target.value);
                  if (inv) {
                    applyPrefill(prefillFromInvoice(inv), `Invoice ${inv.invoice_number} — ${inv.customer_name}`);
                  }
                }}
              >
                <option value="" disabled>
                  {sourcesLoading ? 'Loading invoices…' : 'Choose an invoice…'}
                </option>
                {invoices.map(inv => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} — {inv.customer_name} — ${Number(inv.total_amount || 0).toLocaleString()}
                  </option>
                ))}
              </select>
            )}
            {sourceLabel && (
              <p className="flex items-center gap-1 text-xs text-neutral-500">
                <Link2 className="h-3 w-3" /> Carried from: {sourceLabel}
              </p>
            )}
          </div>

          {/* Sample */}
          <div className="space-y-2">
            <Label className="text-black">Sample agreement</Label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SAMPLE_LABELS) as ContractSample[]).map(s => (
                <Button
                  key={s}
                  variant={form.sample === s ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => set('sample', s)}
                >
                  {SAMPLE_LABELS[s]}
                </Button>
              ))}
            </div>
          </div>

          {/* Parties */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-black">Client name *</Label>
              <Input value={form.clientName} onChange={e => set('clientName', e.target.value)} placeholder="e.g. Juliana Pontes De Carvalho" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Client email</Label>
              <Input value={form.clientEmail} onChange={e => set('clientEmail', e.target.value)} placeholder="client@example.com" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Client address</Label>
              <Input value={form.clientAddress} onChange={e => set('clientAddress', e.target.value)} placeholder="Street, City FL ZIP" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Project address</Label>
              <Input value={form.projectAddress} onChange={e => set('projectAddress', e.target.value)} placeholder="Where the work happens" />
            </div>
          </div>

          {/* Exhibit A + price */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-black">Proposal / invoice no. (Exhibit A)</Label>
              <Input value={form.proposalNo} onChange={e => set('proposalNo', e.target.value)} placeholder="e.g. INV-2026-00793" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Proposal date</Label>
              <Input value={form.proposalDate} onChange={e => set('proposalDate', e.target.value)} placeholder="December 2, 2026" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Total contract price</Label>
              <Input value={form.contractPrice} onChange={e => set('contractPrice', e.target.value)} placeholder="$22,021.11" />
            </div>
          </div>

          {/* Items */}
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-black">Scope summary (optional)</Label>
              <Input value={form.scopeSummary} onChange={e => set('scopeSummary', e.target.value)} placeholder="One line summarizing the scope" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Main item</Label>
              <Input value={form.equipLine} onChange={e => set('equipLine', e.target.value)} placeholder="e.g. Wonder Chef — NewAge Platinum 40 in Grill Island" />
            </div>
            <div className="space-y-1">
              <Label className="text-black">Added features / remaining items (one per line)</Label>
              <Textarea
                value={form.featuresText}
                onChange={e => set('featuresText', e.target.value)}
                rows={5}
                placeholder={'Refrigerator module\nRange hood\nPlumbing & electric\nPermits\nInstallation'}
              />
            </div>
          </div>

          {/* Payment schedule */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-black">Payment schedule</Label>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map(p => (
                  <Button key={p.label} variant="outline" size="sm" onClick={() => set('payments', p.payments.map(x => ({ ...x })))}>
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>
            {form.payments.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  className="w-24"
                  value={Number.isNaN(p.percent) ? '' : p.percent}
                  onChange={e => updatePayment(i, { percent: parseFloat(e.target.value) || 0 })}
                />
                <span className="text-sm text-neutral-600">% — due</span>
                <Input
                  className="min-w-[240px] flex-1"
                  value={p.trigger}
                  onChange={e => updatePayment(i, { trigger: e.target.value })}
                  placeholder="e.g. on signing / when the permits are approved"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={form.payments.length <= 1}
                  onClick={() => set('payments', form.payments.filter((_, idx) => idx !== i))}
                  title="Remove this payment"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => set('payments', [...form.payments, { percent: 0, trigger: '' }])}
              >
                <Plus className="mr-1 h-4 w-4" /> Add payment
              </Button>
              <p className={`text-sm font-medium ${scheduleOk ? 'text-emerald-700' : 'text-red-600'}`}>
                Total: {Math.round(sum * 100) / 100}% {scheduleOk ? '— schedule is complete' : '— must add up to 100% before saving'}
              </p>
            </div>
          </div>

          {/* Warranty + save */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <Label className="text-black">Installation / workmanship warranty (years)</Label>
              <Input
                type="number"
                min="1"
                max="25"
                className="w-24"
                value={form.warrantyYears}
                onChange={e => set('warrantyYears', Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
            <Button onClick={handleSave} disabled={!canSave} className="min-w-[220px]">
              {saving ? 'Creating contract…' : 'Create contract & get link'}
            </Button>
          </div>
          {!scheduleOk && (
            <p className="text-xs text-red-600">The payment schedule must add up to exactly 100% — saving is blocked until it does.</p>
          )}

          {createdLink && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm font-medium text-emerald-900">Contract created — customer link:</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="flex-1 break-all rounded bg-white px-2 py-1 text-sm text-black">{createdLink}</code>
                <Button variant="outline" size="sm" onClick={() => copyLink(createdLink)}>
                  <Copy className="mr-1 h-4 w-4" /> Copy
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.open(createdLink, '_blank')}>
                  <ExternalLink className="mr-1 h-4 w-4" /> Open
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Built on this device */}
      {builtHere.length > 0 && (
        <Card className="border border-neutral-200 bg-white shadow-sm">
          <CardHeader>
            <CardTitle className="text-base text-black">Built here (this device)</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-neutral-100">
              {builtHere.map(r => (
                <li key={r.draftId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-black">
                    {r.clientName || '—'} <span className="text-neutral-500">· {r.contractPrice || ''} · {SAMPLE_LABELS[r.sample]}</span>
                    {r.sourceLabel && <span className="text-neutral-500"> · from {r.sourceLabel}</span>}
                  </span>
                  <span className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => copyLink(r.link)}>
                      <Copy className="mr-1 h-4 w-4" /> Copy link
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => window.open(r.link, '_blank')}>
                      <ExternalLink className="mr-1 h-4 w-4" /> Open
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Recent drafts in the system */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base text-black">Contract records</CardTitle>
            <Button variant="outline" size="sm" onClick={loadDrafts} disabled={draftsLoading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${draftsLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
          <p className="text-sm text-neutral-600">
            Every contract record in the system, open or final. Once a contract is signed and finalized,
            its signed copy also appears under Sign Contracts.
          </p>
        </CardHeader>
        <CardContent>
          {draftsLoading ? (
            <p className="py-6 text-center text-sm text-neutral-500">Loading contract records…</p>
          ) : drafts.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-500">No contract records yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 text-left text-neutral-500">
                    <th className="py-2 pr-4 font-medium">Client</th>
                    <th className="py-2 pr-4 font-medium">Contract price</th>
                    <th className="py-2 pr-4 font-medium">Proposal</th>
                    <th className="py-2 pr-4 font-medium">State</th>
                    <th className="py-2 text-right font-medium">Link</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.map(d => {
                    const link = `${window.location.origin}/contract.html?c=${d.id}`;
                    return (
                      <tr key={d.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                        <td className="py-3 pr-4 font-medium text-black">{d.client_name || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.contract_price || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.proposal_no || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.is_final ? 'Final' : 'Open'}</td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <Button variant="ghost" size="sm" onClick={() => copyLink(link)}>
                            <Copy className="mr-1 h-4 w-4" /> Copy
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => window.open(link, '_blank')}>
                            <ExternalLink className="mr-1 h-4 w-4" /> Open
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminContractBuilder;
