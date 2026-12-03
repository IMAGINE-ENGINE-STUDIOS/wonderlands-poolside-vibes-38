import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FilePlus2, RefreshCw, Copy, ExternalLink, Plus, Trash2, Link2, BookOpen, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  ContractSample,
  ContractBuildInput,
  PaymentInstallment,
  SAMPLE_LABELS,
  paymentSum,
  paymentsValid,
  buildContractDocumentHtml,
  getContractStyles,
  prepareDocumentForEditing,
  parseContractDocumentMeta,
  detectContractKind,
  parseScheduleFromDocumentHtml,
  applyScheduleToDocumentHtml,
  parseWarrantyYears,
  applyWarrantyToDocumentHtml,
  createContractFromDocumentHtml,
  loadContractDocumentHtml,
  prefillFromQuote,
  prefillFromInvoice,
  readBuiltContracts,
  rememberBuiltContract,
  BuiltContractRecord,
  QuoteSource,
  InvoiceSource,
} from '@/lib/contractBuilder';

/**
 * Contract Builder (Filing 41 rework) — the document IS the form.
 *
 * The page opens on the actual contract document — the contract
 * page's own #doc, in the page's own stylesheet — EMPTY, and the
 * contract is filled in on the document itself: the parties, the
 * Exhibit A reference, the price, the scope and the item lists are
 * typed straight into the document's own fields (they are the
 * template's data-field spans and lists, made editable in the
 * frame). What is on screen is exactly the finished contract file.
 *
 * Starting points:
 * - Blank, in any of the three sample agreements (Standard / Sauna /
 *   Kitchen) — switching samples keeps what is already typed.
 * - An existing quote or invoice — customer, items and total are
 *   carried into the document, the source named in Exhibit A.
 * - LOAD A SAMPLE CONTRACT: any existing unsigned contract record
 *   can be loaded as the starting document and edited in place;
 *   saving always creates a NEW unsigned draft (the sample record
 *   is never modified, and a contract that is already being signed
 *   cannot be loaded — its signatures are not the builder's to copy).
 *
 * The payment schedule is edited in the panel under the document
 * and written through into Section 3.2 of the document itself;
 * saving stays BLOCKED unless the schedule sums to exactly 100%.
 * Saving stores the document through the same create_contract_draft
 * RPC the contract page uses, with signed_roles empty — the record
 * is unsigned, and the signing page asks who is signing.
 */

interface DraftRow {
  id: string;
  client_name: string | null;
  contract_price: string | null;
  proposal_no: string | null;
  is_final: boolean | null;
  signed_roles: Record<string, unknown> | null;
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

const DEFAULT_PAYMENTS: PaymentInstallment[] = PRESETS[0].payments.map(p => ({ ...p }));

type StartKind = 'blank' | 'quote' | 'invoice' | 'sample';

const blankInput = (sample: ContractSample): ContractBuildInput => ({
  sample,
  clientName: '',
  clientEmail: '',
  clientAddress: '',
  projectAddress: '',
  proposalNo: '',
  proposalDate: '',
  contractPrice: '',
  scopeSummary: '',
  equipLine: '',
  featureLines: [],
  payments: DEFAULT_PAYMENTS.map(p => ({ ...p })),
  warrantyYears: 1,
});

const AdminContractBuilder = () => {
  const { toast } = useToast();

  /* The document on screen */
  const [styles, setStyles] = useState<string | null>(null);
  const [docHtml, setDocHtml] = useState<string | null>(null);
  const [docKind, setDocKind] = useState<ContractSample>('standard');
  const [docLoading, setDocLoading] = useState(true);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const liveHtmlRef = useRef<string | null>(null);
  const docKindRef = useRef<ContractSample>('standard');
  const docWarrantyRef = useRef(1);

  /* Schedule + warranty (written through into the document) */
  const [schedule, setSchedule] = useState<PaymentInstallment[] | null>(DEFAULT_PAYMENTS.map(p => ({ ...p })));
  const [warrantyYears, setWarrantyYears] = useState(1);
  const scheduleTimer = useRef<number | null>(null);

  /* Start point + records */
  const [startKind, setStartKind] = useState<StartKind>('blank');
  const [sourceLabel, setSourceLabel] = useState('');
  const [quotes, setQuotes] = useState<QuoteSource[]>([]);
  const [invoices, setInvoices] = useState<InvoiceSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [builtHere, setBuiltHere] = useState<BuiltContractRecord[]>(() => readBuiltContracts());
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [sampleLoadingId, setSampleLoadingId] = useState<string | null>(null);

  const sum = useMemo(() => (schedule ? paymentSum(schedule) : 0), [schedule]);
  const scheduleOk = schedule === null || paymentsValid(schedule);
  const canSave = !saving && docHtml !== null && scheduleOk;

  useEffect(() => { liveHtmlRef.current = docHtml; }, [docHtml]);
  useEffect(() => { docKindRef.current = docKind; }, [docKind]);

  const openDocument = useCallback((html: string, kind: ContractSample, sched: PaymentInstallment[] | null, warranty: number) => {
    setDocHtml(html);
    setDocKind(kind);
    docKindRef.current = kind;
    setSchedule(sched);
    setWarrantyYears(warranty);
    docWarrantyRef.current = warranty;
    setCreatedLink(null);
  }, []);

  const buildAndOpen = useCallback(
    async (input: ContractBuildInput) => {
      setDocLoading(true);
      try {
        const html = await buildContractDocumentHtml(input, { forEditing: true });
        openDocument(html, input.sample, input.payments.map(p => ({ ...p })), input.warrantyYears);
      } catch (err) {
        toast({ title: 'Could not open the document', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
      } finally {
        setDocLoading(false);
      }
    },
    [openDocument, toast],
  );

  /* Open on the empty standard document, in the page's own styles. */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await getContractStyles();
        if (!cancelled) setStyles(s);
      } catch {
        if (!cancelled) setStyles('');
      }
      if (!cancelled) await buildAndOpen(blankInput('standard'));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDrafts = useCallback(async () => {
    setDraftsLoading(true);
    const { data, error } = await (supabase as any)
      .from('contract_drafts')
      .select('id, client_name, contract_price, proposal_no, is_final, signed_roles')
      .limit(50);
    if (!error && data) setDrafts(data as DraftRow[]);
    setDraftsLoading(false);
  }, []);

  useEffect(() => { loadDrafts(); }, [loadDrafts]);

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

  /** The values currently typed into the document, as a build input —
   *  so switching samples or restarting from the document keeps them. */
  const currentInput = useCallback(
    (sample: ContractSample): ContractBuildInput => {
      const base = blankInput(sample);
      const html = liveHtmlRef.current;
      if (!html) return base;
      const meta = parseContractDocumentMeta(html);
      return {
        ...base,
        clientName: meta.clientName,
        clientEmail: meta.clientEmail,
        clientAddress: meta.clientAddress,
        projectAddress: meta.projectAddress,
        proposalNo: meta.proposalNo,
        proposalDate: meta.proposalDate,
        contractPrice: meta.contractPrice,
        scopeSummary: meta.scopeSummary,
        equipLine: meta.equipLine,
        featureLines: meta.featureLines,
        payments: schedule ? schedule.map(p => ({ ...p })) : base.payments,
        warrantyYears,
      };
    },
    [schedule, warrantyYears],
  );

  const chooseStartKind = (kind: StartKind) => {
    setStartKind(kind);
    setSourceLabel('');
    if (kind === 'blank') void buildAndOpen(blankInput(docKindRef.current));
    else if (kind === 'quote' || kind === 'invoice') void loadSources(kind);
    // 'sample' is chosen per record, in the Contract records list below.
  };

  const switchSample = (sample: ContractSample) => {
    setStartKind('blank');
    setSourceLabel('');
    void buildAndOpen(currentInput(sample));
  };

  const applyPrefill = (partial: Partial<ContractBuildInput>, label: string, kind: 'quote' | 'invoice') => {
    const input: ContractBuildInput = {
      ...blankInput((partial.sample as ContractSample) || 'standard'),
      ...Object.fromEntries(Object.entries(partial).filter(([, v]) => v !== undefined)),
    };
    setStartKind(kind);
    setSourceLabel(label);
    void buildAndOpen(input);
    toast({ title: 'Carried into the document', description: label });
  };

  /* Load an existing contract's document as the sample to start from. */
  const loadSample = async (row: DraftRow) => {
    setSampleLoadingId(row.id);
    try {
      const raw = await loadContractDocumentHtml(row.id);
      const kind = detectContractKind(raw);
      const html = prepareDocumentForEditing(raw);
      openDocument(html, kind, parseScheduleFromDocumentHtml(raw, kind), parseWarrantyYears(raw));
      setStartKind('sample');
      setSourceLabel(`Sample contract — ${row.client_name || 'unnamed'}${row.contract_price ? ` · ${row.contract_price}` : ''}`);
      toast({ title: 'Sample loaded', description: 'Edit it on the document — saving creates a new, unsigned contract.' });
    } catch (err) {
      toast({ title: 'Could not load that sample', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setSampleLoadingId(null);
    }
  };

  /* ---------------- schedule / warranty write-through ---------------- */
  const queueScheduleApply = (payments: PaymentInstallment[]) => {
    if (scheduleTimer.current) window.clearTimeout(scheduleTimer.current);
    scheduleTimer.current = window.setTimeout(() => {
      const base = liveHtmlRef.current;
      if (base) setDocHtml(applyScheduleToDocumentHtml(base, docKindRef.current, payments));
    }, 350);
  };

  const updatePayments = (next: PaymentInstallment[] | null) => {
    setSchedule(next);
    if (next) queueScheduleApply(next);
  };

  const updatePayment = (i: number, patch: Partial<PaymentInstallment>) => {
    if (!schedule) return;
    updatePayments(schedule.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  };

  const applyWarranty = (years: number) => {
    const base = liveHtmlRef.current;
    if (base && years !== docWarrantyRef.current) {
      setDocHtml(applyWarrantyToDocumentHtml(base, years));
      docWarrantyRef.current = years;
    }
  };

  /* ---------------- the document frame ---------------- */
  const srcDoc = useMemo(() => {
    if (docHtml === null || styles === null) return undefined;
    return (
      '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      `<style>${styles}</style>` +
      '<style>body{background:#e9edf1}.page{margin:14px auto}' +
      '[contenteditable="true"]{outline:1px dashed rgba(14,122,95,.45);outline-offset:1px;cursor:text;border-radius:2px}' +
      '[contenteditable="true"]:focus{outline:2px solid rgba(14,122,95,.7)}</style>' +
      `</head><body><div class="page" id="doc">${docHtml}</div></body></html>`
    );
  }, [docHtml, styles]);

  const handleFrameLoad = () => {
    const frame = frameRef.current;
    const frameDoc = frame?.contentDocument;
    if (!frame || !frameDoc) return;
    const doc = frameDoc.getElementById('doc');
    if (!doc) return;
    // The document is the form: its own fields and item lists are
    // editable in place. Nothing else in the document is touched —
    // the signature blocks stay exactly as the template has them.
    doc.querySelectorAll('[data-field]').forEach(el => {
      (el as HTMLElement).setAttribute('contenteditable', 'true');
    });
    frameDoc.addEventListener('input', () => {
      liveHtmlRef.current = doc.innerHTML;
    });
    const h = Math.max(700, (doc as HTMLElement).offsetHeight + 48);
    frame.style.height = `${h}px`;
  };

  /* ---------------- save ---------------- */
  const handleSave = async () => {
    if (!canSave || docHtml === null) return;
    if (schedule !== null && !paymentsValid(schedule)) {
      toast({ title: 'Schedule incomplete', description: 'The payment schedule must add up to exactly 100% before saving.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      // Start from the document exactly as it stands on screen, then
      // make sure Section 3.2 and the warranty line carry the panel's
      // final values even if a write-through is still debounce-pending.
      let html = liveHtmlRef.current ?? docHtml;
      if (schedule) html = applyScheduleToDocumentHtml(html, docKind, schedule);
      if (warrantyYears !== docWarrantyRef.current) {
        html = applyWarrantyToDocumentHtml(html, warrantyYears);
        docWarrantyRef.current = warrantyYears;
      }
      const meta = parseContractDocumentMeta(html);
      if (!meta.clientName) {
        toast({ title: 'Client name needed', description: 'Type the client’s name into the document first.', variant: 'destructive' });
        return;
      }
      const created = await createContractFromDocumentHtml(html, meta);
      setCreatedLink(created.link);
      rememberBuiltContract({
        draftId: created.id,
        link: created.link,
        clientName: meta.clientName,
        contractPrice: meta.contractPrice,
        sample: docKind,
        sourceKind: startKind,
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

  const isUnsigned = (row: DraftRow) =>
    !row.is_final && (!row.signed_roles || Object.keys(row.signed_roles).length === 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-black">
            <FilePlus2 className="h-5 w-5 text-black" />
            Contract Builder
          </CardTitle>
          <p className="text-sm text-neutral-600">
            The document below is the contract — the finished agreement, empty and ready. Type straight
            into it: the parties, Exhibit A, the price, the scope and the items are edited on the document
            itself, and what you see is exactly the file the customer gets. Start blank, start from a
            quote or an invoice, or load an existing contract as a sample from the records list below.
            Signing works exactly as on any contract; the signed copy appears under Sign Contracts.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Start from */}
          <div className="space-y-2">
            <Label className="text-black">Start from</Label>
            <div className="flex flex-wrap gap-2">
              <Button variant={startKind === 'blank' ? 'default' : 'outline'} size="sm" onClick={() => chooseStartKind('blank')}>
                Blank contract
              </Button>
              <Button variant={startKind === 'quote' ? 'default' : 'outline'} size="sm" onClick={() => chooseStartKind('quote')}>
                A quote
              </Button>
              <Button variant={startKind === 'invoice' ? 'default' : 'outline'} size="sm" onClick={() => chooseStartKind('invoice')}>
                An invoice
              </Button>
              <Button variant={startKind === 'sample' ? 'default' : 'outline'} size="sm" onClick={() => setStartKind('sample')}>
                <BookOpen className="mr-1 h-4 w-4" /> A sample contract (pick below)
              </Button>
            </div>
            {startKind === 'quote' && (
              <select
                className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                defaultValue=""
                onChange={e => {
                  const q = quotes.find(x => x.id === e.target.value);
                  if (q) applyPrefill(prefillFromQuote(q), `Quote for ${q.name} — ${new Date(q.created_at).toLocaleDateString('en-US')}`, 'quote');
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
            {startKind === 'invoice' && (
              <select
                className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-black"
                defaultValue=""
                onChange={e => {
                  const inv = invoices.find(x => x.id === e.target.value);
                  if (inv) applyPrefill(prefillFromInvoice(inv), `Invoice ${inv.invoice_number} — ${inv.customer_name}`, 'invoice');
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
            {startKind === 'sample' && (
              <p className="text-xs text-neutral-500">
                Choose “Load as sample” on any unsigned contract in the Contract records list below — its
                document opens here, ready to edit. Saving always creates a new contract; the sample is
                never changed.
              </p>
            )}
            {sourceLabel && (
              <p className="flex items-center gap-1 text-xs text-neutral-500">
                <Link2 className="h-3 w-3" /> {sourceLabel}
              </p>
            )}
          </div>

          {/* Sample agreement */}
          <div className="space-y-2">
            <Label className="text-black">Sample agreement</Label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SAMPLE_LABELS) as ContractSample[]).map(s => (
                <Button key={s} variant={docKind === s ? 'default' : 'outline'} size="sm" onClick={() => switchSample(s)}>
                  {SAMPLE_LABELS[s]}
                </Button>
              ))}
            </div>
            <p className="text-xs text-neutral-500">Switching the agreement keeps everything already typed into the document.</p>
          </div>

          {/* THE DOCUMENT */}
          <div className="space-y-2">
            <Label className="text-black">The contract document — type into it</Label>
            {docLoading || srcDoc === undefined ? (
              <div className="flex h-[300px] items-center justify-center rounded-md border border-neutral-200 bg-neutral-50 text-sm text-neutral-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening the document…
              </div>
            ) : (
              <iframe
                ref={frameRef}
                title="Contract document"
                srcDoc={srcDoc}
                onLoad={handleFrameLoad}
                className="w-full rounded-md border border-neutral-300 bg-[#e9edf1]"
                style={{ minHeight: 700 }}
              />
            )}
            <p className="text-xs text-neutral-500">
              The outlined fields are the document’s own — click and type. Add items by pressing Enter
              inside an item list. The signature blocks stay empty: the contract is created unsigned.
            </p>
          </div>

          {/* Payment schedule — written into Section 3.2 of the document */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-black">Payment schedule (Section 3.2 of the document)</Label>
              {schedule && (
                <div className="flex flex-wrap gap-2">
                  {PRESETS.map(p => (
                    <Button key={p.label} variant="outline" size="sm" onClick={() => updatePayments(p.payments.map(x => ({ ...x })))}>
                      {p.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            {schedule === null ? (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2">
                <p className="text-sm text-neutral-600">
                  This document carries its own schedule, as written in Section 3.2 above.
                </p>
                <Button variant="outline" size="sm" onClick={() => updatePayments([{ percent: 0, trigger: '' }])}>
                  Replace the schedule
                </Button>
              </div>
            ) : (
              <>
                {schedule.map((p, i) => (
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
                      disabled={schedule.length <= 1}
                      onClick={() => updatePayments(schedule.filter((_, idx) => idx !== i))}
                      title="Remove this payment"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button variant="outline" size="sm" onClick={() => updatePayments([...schedule, { percent: 0, trigger: '' }])}>
                    <Plus className="mr-1 h-4 w-4" /> Add payment
                  </Button>
                  <p className={`text-sm font-medium ${scheduleOk ? 'text-emerald-700' : 'text-red-600'}`}>
                    Total: {Math.round(sum * 100) / 100}% {scheduleOk ? '— schedule is complete' : '— must add up to 100% before saving'}
                  </p>
                </div>
              </>
            )}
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
                value={warrantyYears}
                onChange={e => setWarrantyYears(Math.max(1, parseInt(e.target.value) || 1))}
                onBlur={() => applyWarranty(warrantyYears)}
                onKeyDown={e => { if (e.key === 'Enter') applyWarranty(warrantyYears); }}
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

      {/* Contract records — with Load as sample */}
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
            Every contract record in the system, open or final. “Load as sample” opens an unsigned
            contract’s document in the builder above as the starting point for a new one. Once a
            contract is signed and finalized, its signed copy also appears under Sign Contracts.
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
                    <th className="py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.map(d => {
                    const link = `${window.location.origin}/contract.html?c=${d.id}`;
                    const loadable = isUnsigned(d);
                    return (
                      <tr key={d.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                        <td className="py-3 pr-4 font-medium text-black">{d.client_name || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.contract_price || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.proposal_no || '—'}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">{d.is_final ? 'Final' : 'Open'}</td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!loadable || sampleLoadingId === d.id}
                            onClick={() => void loadSample(d)}
                            title={loadable ? 'Open this contract’s document in the builder as a sample' : 'Already being signed — its document cannot be used as a sample'}
                          >
                            {sampleLoadingId === d.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <BookOpen className="mr-1 h-4 w-4" />}
                            Load as sample
                          </Button>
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
