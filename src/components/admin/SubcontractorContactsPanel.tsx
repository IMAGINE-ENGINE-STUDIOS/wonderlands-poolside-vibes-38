// Subcontractor contacts registry (Command Center) — founder order
// 2026-12-01. Every subcontractor we contact, for every project, lives
// in public.subcontractor_contacts: who they are, their trade, where
// they are (city-level map pin), which project they were contacted
// for, and where the conversation stands. Seeded with the 59 companies
// sourced for the Gonzales Port Richey project; every future outreach
// adds its contacts here. Admin-only data (RLS: is_main_admin()).
// The map follows the ClientMapDialog pattern: Leaflet + OpenStreetMap,
// no API key, one pin per contact with a known city.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { RefreshCw, Plus, MapPin, Search, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { coordsForCity } from '@/lib/subcontractors/cityCoords';

type Contact = {
  id: string;
  company_name: string;
  trade: string | null;
  city: string | null;
  county: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  license_note: string | null;
  source: string | null;
  source_url: string | null;
  project_id: string | null;
  project_name: string | null;
  contact_status: string;
  contacted_at: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
};

type Quote = {
  id: string;
  contact_id: string;
  project_id: string | null;
  project_name: string | null;
  area: string | null;
  amount: number | null;
  received_at: string;
  channel: string;
  notes: string | null;
};

const CHANNELS: { value: string; label: string }[] = [
  { value: 'email', label: 'Email' },
  { value: 'text', label: 'Text' },
  { value: 'platform', label: 'Platform' },
  { value: 'yelp', label: 'Yelp' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'other', label: 'Other' },
];
const channelLabel = (s: string) => CHANNELS.find(x => x.value === s)?.label ?? s;
const money = (n: number) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUSES: { value: string; label: string }[] = [
  { value: 'to_contact', label: 'To contact' },
  { value: 'emailed', label: 'Emailed' },
  { value: 'texted', label: 'Texted' },
  { value: 'replied', label: 'Replied' },
  { value: 'registered', label: 'Registered' },
  { value: 'hired', label: 'Hired' },
  { value: 'not_interested', label: 'Not interested' },
];
const statusLabel = (s: string) => STATUSES.find(x => x.value === s)?.label ?? s;

const KNOWN_TRADES = ['Excavation', 'Fiberglass Pool Installation', 'Plumbing', 'Electrical',
  'Porcelain Deck Construction', 'Waterfall (Concrete and Finishes)', 'Outdoor Shower Installation',
  'Sauna Installation', 'Baby Fence Installation', 'Handyman', 'General Contractor', 'Paver Installers'];

const pinIcon = () => L.divIcon({
  className: '',
  html: `<div style="width:16px;height:16px;border-radius:9999px;background:#0891b2;border:2px solid rgba(255,255,255,.9);box-shadow:0 1px 6px rgba(8,145,178,.7)"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const emptyForm = { company_name: '', trade: '', city: '', county: '', state: 'FL', phone: '', email: '', website: '', project_name: '', project_id: '', contact_status: 'to_contact', notes: '' };

const SubcontractorContactsPanel: React.FC = () => {
  const { toast } = useToast();
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quoteForm, setQuoteForm] = useState({ area: '', amount: '', received_at: '', channel: 'email', notes: '' });
  const [search, setSearch] = useState('');
  const [tradeFilter, setTradeFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const mapNodeRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);

  const load = useCallback(async () => {
    const [{ data, error }, { data: q }] = await Promise.all([
      (supabase as any)
        .from('subcontractor_contacts')
        .select('id,company_name,trade,city,county,state,phone,email,website,license_note,source,source_url,project_id,project_name,contact_status,contacted_at,notes,latitude,longitude,created_at')
        .order('company_name'),
      (supabase as any)
        .from('subcontractor_quotes')
        .select('id,contact_id,project_id,project_name,area,amount,received_at,channel,notes')
        .order('received_at', { ascending: false }),
    ]);
    if (error) { toast({ title: 'Registry did not load', description: error.message, variant: 'destructive' }); setContacts([]); return; }
    setContacts((data ?? []) as Contact[]);
    setQuotes((q ?? []) as Quote[]);
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const trades = useMemo(() => Array.from(new Set((contacts ?? []).map(c => c.trade).filter(Boolean) as string[])).sort(), [contacts]);
  const projects = useMemo(() => {
    const seen = new Map<string, string>();
    (contacts ?? []).forEach(c => { const k = c.project_id ?? c.project_name ?? ''; if (k && !seen.has(k)) seen.set(k, c.project_name ?? c.project_id ?? ''); });
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [contacts]);

  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (contacts ?? []).filter(c => {
      if (tradeFilter && c.trade !== tradeFilter) return false;
      if (statusFilter && c.contact_status !== statusFilter) return false;
      if (projectFilter && (c.project_id ?? c.project_name ?? '') !== projectFilter) return false;
      if (t && !`${c.company_name} ${c.city ?? ''} ${c.email ?? ''} ${c.phone ?? ''}`.toLowerCase().includes(t)) return false;
      return true;
    });
  }, [contacts, search, tradeFilter, projectFilter, statusFilter]);

  const mappable = useMemo(() => filtered.filter(c => c.latitude != null && c.longitude != null), [filtered]);

  // Map lifecycle: create once, refresh pins whenever the filtered set changes.
  useEffect(() => {
    if (!mapNodeRef.current || contacts === null) return;
    if (!mapRef.current) {
      mapRef.current = L.map(mapNodeRef.current).setView([28.2, -82.5], 8);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(mapRef.current);
      markersRef.current = L.layerGroup().addTo(mapRef.current);
      setTimeout(() => mapRef.current?.invalidateSize(), 50);
    }
    const group = markersRef.current;
    if (!group) return;
    group.clearLayers();
    mappable.forEach(c => {
      const marker = L.marker([c.latitude as number, c.longitude as number], { icon: pinIcon() });
      marker.bindPopup(
        `<strong>${c.company_name}</strong><br/>${c.trade ?? ''}${c.city ? ` · ${c.city}` : ''}<br/>Status: ${statusLabel(c.contact_status)}${c.phone ? `<br/>${c.phone}` : ''}`
      );
      marker.addTo(group);
    });
    if (mappable.length > 0) {
      const bounds = L.latLngBounds(mappable.map(c => [c.latitude as number, c.longitude as number] as [number, number]));
      mapRef.current.fitBounds(bounds.pad(0.15));
    }
  }, [contacts, mappable]);

  useEffect(() => () => { mapRef.current?.remove(); mapRef.current = null; markersRef.current = null; }, []);

  const setStatus = async (c: Contact, status: string) => {
    const patch: Record<string, unknown> = { contact_status: status };
    if (!c.contacted_at && status !== 'to_contact') patch.contacted_at = new Date().toISOString();
    const { error } = await (supabase as any).from('subcontractor_contacts').update(patch).eq('id', c.id);
    if (error) { toast({ title: 'Status not saved', description: error.message, variant: 'destructive' }); return; }
    setContacts(cs => (cs ?? []).map(x => x.id === c.id ? { ...x, ...patch } as Contact : x));
  };

  const quotesByContact = useMemo(() => {
    const m = new Map<string, Quote[]>();
    quotes.forEach(q => { const arr = m.get(q.contact_id) ?? []; arr.push(q); m.set(q.contact_id, arr); });
    return m;
  }, [quotes]);

  const addQuote = async (c: Contact) => {
    const amount = quoteForm.amount.trim() ? Number(quoteForm.amount) : null;
    if (amount !== null && (Number.isNaN(amount) || amount < 0)) { toast({ title: 'Amount is not a number', variant: 'destructive' }); return; }
    const { error } = await (supabase as any).from('subcontractor_quotes').insert({
      contact_id: c.id,
      project_id: c.project_id,
      project_name: c.project_name,
      area: quoteForm.area.trim() || c.trade,
      amount,
      received_at: quoteForm.received_at || new Date().toISOString().slice(0, 10),
      channel: quoteForm.channel,
      notes: quoteForm.notes.trim() || null,
    });
    if (error) { toast({ title: 'Quote not saved', description: error.message, variant: 'destructive' }); return; }
    setQuoteForm({ area: '', amount: '', received_at: '', channel: 'email', notes: '' });
    toast({ title: 'Quote recorded on the profile' });
    load();
  };

  const saveNotes = async (c: Contact) => {
    const { error } = await (supabase as any).from('subcontractor_contacts').update({ notes: notesDraft }).eq('id', c.id);
    if (error) { toast({ title: 'Notes not saved', description: error.message, variant: 'destructive' }); return; }
    setContacts(cs => (cs ?? []).map(x => x.id === c.id ? { ...x, notes: notesDraft } : x));
    toast({ title: 'Notes saved' });
  };

  const addContact = async () => {
    if (!form.company_name.trim()) { toast({ title: 'Company name is required', variant: 'destructive' }); return; }
    setSaving(true);
    const coords = coordsForCity(form.city);
    const { error } = await (supabase as any).from('subcontractor_contacts').insert({
      company_name: form.company_name.trim(),
      trade: form.trade.trim() || null,
      city: form.city.trim() || null,
      county: form.county.trim() || null,
      state: form.state.trim() || 'FL',
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      website: form.website.trim() || null,
      project_name: form.project_name.trim() || null,
      project_id: form.project_id.trim() || null,
      contact_status: form.contact_status,
      contacted_at: form.contact_status !== 'to_contact' ? new Date().toISOString() : null,
      notes: form.notes.trim() || null,
      source: 'Added by hand in the Command Center',
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
    });
    setSaving(false);
    if (error) { toast({ title: 'Contact not saved', description: error.message, variant: 'destructive' }); return; }
    setForm(emptyForm);
    setShowForm(false);
    toast({ title: 'Subcontractor added', description: coords ? 'Placed on the map by city.' : 'No map pin yet: the city is not in the coordinate table.' });
    load();
  };

  if (!contacts) return <div className="h-24 rounded-lg bg-white border border-neutral-200 animate-pulse mt-10" />;

  const inputCls = 'border border-neutral-300 rounded-md px-2 py-1.5 text-sm bg-white text-black';

  return (
    <div>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[10px] uppercase tracking-[0.25em] text-black font-bold" style={{ fontFamily: "'Sora', sans-serif" }}>Procurement</div>
          <h2 className="text-xl font-semibold text-black mt-1">Subcontractors we contact</h2>
          <p className="text-xs text-neutral-600 mt-1 max-w-2xl">Every subcontractor contacted for every project, with their trade, their city on the map, and where the conversation stands. Add each new outreach here so the registry stays complete.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowForm(s => !s)} className="flex items-center gap-1.5 text-xs font-medium text-white bg-black rounded-md px-3 py-1.5"><Plus className="h-3.5 w-3.5" /> Add subcontractor</button>
          <button onClick={load} className="flex items-center gap-1.5 text-xs font-medium text-black border border-neutral-300 rounded-md px-3 py-1.5 bg-white hover:bg-neutral-50"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
        </div>
      </div>

      {showForm && (
        <div className="mt-4 rounded-lg border border-neutral-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-black">New subcontractor contact</div>
            <button onClick={() => setShowForm(false)}><X className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
            <input className={inputCls} placeholder="Company name *" value={form.company_name} onChange={e => setForm(f => ({ ...f, company_name: e.target.value }))} />
            <input className={inputCls} placeholder="Trade" list="sub-trades" value={form.trade} onChange={e => setForm(f => ({ ...f, trade: e.target.value }))} />
            <datalist id="sub-trades">{KNOWN_TRADES.map(t => <option key={t} value={t} />)}</datalist>
            <input className={inputCls} placeholder="City (places the map pin)" value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))} />
            <input className={inputCls} placeholder="County" value={form.county} onChange={e => setForm(f => ({ ...f, county: e.target.value }))} />
            <input className={inputCls} placeholder="Phone" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
            <input className={inputCls} placeholder="Email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
            <input className={inputCls} placeholder="Website" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} />
            <input className={inputCls} placeholder="Project name" list="sub-projects" value={form.project_name} onChange={e => setForm(f => ({ ...f, project_name: e.target.value }))} />
            <datalist id="sub-projects">{projects.map(p => <option key={p.key} value={p.label} />)}</datalist>
            <select className={inputCls} value={form.contact_status} onChange={e => setForm(f => ({ ...f, contact_status: e.target.value }))}>
              {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <input className={inputCls} placeholder="Notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
          </div>
          <button onClick={addContact} disabled={saving} className="mt-3 text-xs font-medium text-white bg-black rounded-md px-3 py-1.5 disabled:opacity-50">{saving ? 'Saving…' : 'Save subcontractor'}</button>
        </div>
      )}

      <div className="mt-4 rounded-lg border border-neutral-200 bg-white overflow-hidden">
        <div ref={mapNodeRef} className="w-full" style={{ height: 380 }} />
        <div className="px-4 py-2 text-[11px] text-neutral-500 border-t border-neutral-100 flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5" /> {mappable.length} of {filtered.length} shown contacts have a map pin (city level). Pins follow the filters below.
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input className={`${inputCls} w-full pl-8`} placeholder="Search company, city, email, phone" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select className={inputCls} value={tradeFilter} onChange={e => setTradeFilter(e.target.value)}>
          <option value="">All trades</option>
          {trades.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className={inputCls} value={projectFilter} onChange={e => setProjectFilter(e.target.value)}>
          <option value="">All projects</option>
          {projects.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <select className={inputCls} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      <div className="mt-3 rounded-lg border border-neutral-200 bg-white overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-neutral-500 border-b border-neutral-200">
              <th className="px-4 py-2.5 font-semibold">Company</th>
              <th className="px-4 py-2.5 font-semibold">Trade</th>
              <th className="px-4 py-2.5 font-semibold">City</th>
              <th className="px-4 py-2.5 font-semibold">Phone</th>
              <th className="px-4 py-2.5 font-semibold">Email</th>
              <th className="px-4 py-2.5 font-semibold">Project</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(c => (
              <React.Fragment key={c.id}>
                <tr className="border-b border-neutral-100 hover:bg-neutral-50">
                  <td className="px-4 py-2.5">
                    <button className="font-medium text-black text-left" onClick={() => { const open = expandedId !== c.id; setExpandedId(open ? c.id : null); setNotesDraft(c.notes ?? ''); setQuoteForm({ area: '', amount: '', received_at: '', channel: 'email', notes: '' }); }}>{c.company_name}</button>
                    {(quotesByContact.get(c.id)?.length ?? 0) > 0 && <span className="block text-[11px] text-neutral-500">{quotesByContact.get(c.id)!.length} quote(s) on file · {money(quotesByContact.get(c.id)!.reduce((t, q) => t + Number(q.amount || 0), 0))}</span>}
                    {c.latitude == null && <span className="block text-[11px] text-amber-700">no map pin (city not placed)</span>}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-700">{c.trade ?? ''}</td>
                  <td className="px-4 py-2.5 text-neutral-700">{c.city ?? ''}{c.county ? <span className="text-neutral-400"> · {c.county}</span> : null}</td>
                  <td className="px-4 py-2.5 text-neutral-700 whitespace-nowrap">{c.phone ?? ''}</td>
                  <td className="px-4 py-2.5 text-neutral-700">{c.email ?? ''}</td>
                  <td className="px-4 py-2.5 text-neutral-700">{c.project_name ?? ''}</td>
                  <td className="px-4 py-2.5">
                    <select className="border border-neutral-300 rounded-md px-1.5 py-1 text-xs bg-white" value={c.contact_status} onChange={e => setStatus(c, e.target.value)}>
                      {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </td>
                </tr>
                {expandedId === c.id && (
                  <tr className="border-b border-neutral-100 bg-neutral-50">
                    <td colSpan={7} className="px-4 py-3">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-xs text-neutral-700">
                        {c.website && <div>Website: <a className="text-black underline" href={c.website} target="_blank" rel="noreferrer">{c.website}</a></div>}
                        {c.source && <div>Found by: {c.source}{c.source_url ? <> · <a className="text-black underline" href={c.source_url} target="_blank" rel="noreferrer">source</a></> : null}</div>}
                        {c.license_note && <div className="md:col-span-2">License and insurance: {c.license_note}</div>}
                        {c.contacted_at && <div>Contacted: {new Date(c.contacted_at).toLocaleDateString('en-US')}</div>}
                      </div>
                      <div className="flex flex-wrap gap-2 items-start mt-2">
                        <textarea className={`${inputCls} flex-1 min-w-[240px]`} rows={2} value={notesDraft} onChange={e => setNotesDraft(e.target.value)} placeholder="Notes on this contact" />
                        <button onClick={() => saveNotes(c)} className="text-xs font-medium text-black border border-neutral-300 rounded-md px-3 py-1.5 bg-white">Save notes</button>
                      </div>
                      <div className="mt-4 border-t border-neutral-200 pt-3">
                        <div className="text-xs font-semibold text-black uppercase tracking-wide">Quotes from this subcontractor</div>
                        {(quotesByContact.get(c.id) ?? []).length === 0 && <div className="text-xs text-neutral-500 mt-1.5">No quotes recorded yet. When this subcontractor sends a quote for a project area, by email, text, the platform, Yelp or Facebook, record it here.</div>}
                        {(quotesByContact.get(c.id) ?? []).map(q => (
                          <div key={q.id} className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-700 mt-1.5">
                            <span className="font-semibold text-black">{q.amount != null ? money(q.amount) : 'No amount'}</span>
                            <span>{q.area ?? ''}</span>
                            {q.project_name && <span>· {q.project_name}</span>}
                            <span>· received {q.received_at}</span>
                            <span>· by {channelLabel(q.channel)}</span>
                            {q.notes && <span className="w-full text-neutral-500">{q.notes}</span>}
                          </div>
                        ))}
                        <div className="flex flex-wrap gap-2 mt-3">
                          <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Area (defaults to their trade)" value={quoteForm.area} onChange={e => setQuoteForm(f => ({ ...f, area: e.target.value }))} />
                          <input className={`${inputCls} w-32`} type="number" min={0} step="0.01" placeholder="Amount $" value={quoteForm.amount} onChange={e => setQuoteForm(f => ({ ...f, amount: e.target.value }))} />
                          <input className={`${inputCls} w-40`} type="date" value={quoteForm.received_at} onChange={e => setQuoteForm(f => ({ ...f, received_at: e.target.value }))} />
                          <select className={inputCls} value={quoteForm.channel} onChange={e => setQuoteForm(f => ({ ...f, channel: e.target.value }))}>
                            {CHANNELS.map(ch => <option key={ch.value} value={ch.value}>{ch.label}</option>)}
                          </select>
                          <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Quote notes" value={quoteForm.notes} onChange={e => setQuoteForm(f => ({ ...f, notes: e.target.value }))} />
                          <button onClick={() => addQuote(c)} className="text-xs font-medium text-white bg-black rounded-md px-3 py-1.5">Record quote</button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-sm text-neutral-500">No subcontractors match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-neutral-500 mt-2">{filtered.length} of {contacts.length} subcontractors shown.</div>
    </div>
  );
};

export default SubcontractorContactsPanel;
