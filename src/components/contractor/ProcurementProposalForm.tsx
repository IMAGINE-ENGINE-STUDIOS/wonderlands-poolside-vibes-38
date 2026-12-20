import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { trackAction } from '@/lib/accountTracking';
import { DollarSign, Send, Upload, FileText, Check } from 'lucide-react';

interface Service {
  id: string;
  service_name: string;
  labor_price: number | null;
  with_materials_price: number | null;
  service_category: string;
}

interface ProcurementProposalFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listing: { id: string; title: string };
  contractorId: string;
  onSubmitted: () => void;
}

const ProcurementProposalForm: React.FC<ProcurementProposalFormProps> = ({
  open, onOpenChange, listing, contractorId, onSubmitted
}) => {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [proposalType, setProposalType] = useState<'existing_service' | 'custom'>('existing_service');
  const [services, setServices] = useState<Service[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedPriceType, setSelectedPriceType] = useState<'labor' | 'with_materials'>('labor');
  const [quotationFile, setQuotationFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    proposed_price: '',
    proposal_text: '',
    estimated_timeline: '',
  });

  useEffect(() => {
    if (open) {
      supabase.from('contractor_services').select('*').eq('contractor_id', contractorId).eq('is_active', true)
        .then(({ data }) => {
          const svc = (data || []) as Service[];
          setServices(svc);
          // Default to custom if no services
          if (svc.length === 0) setProposalType('custom');
          else setProposalType('existing_service');
        });
      // Reset form
      setSelectedServiceId('');
      setSelectedPriceType('labor');
      setQuotationFile(null);
      setForm({ proposed_price: '', proposal_text: '', estimated_timeline: '' });
    }
  }, [open, contractorId]);

  const selectedService = services.find(s => s.id === selectedServiceId);
  const selectedPrice = selectedService
    ? (selectedPriceType === 'with_materials' ? selectedService.with_materials_price : selectedService.labor_price)
    : null;

  const uploadQuotation = async (): Promise<{ url: string; name: string } | null> => {
    if (!quotationFile) return null;
    const ext = quotationFile.name.split('.').pop();
    const path = `quotations/${contractorId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('proposal-attachments').upload(path, quotationFile);
    if (error) throw new Error(`Upload failed: ${error.message}`);
    const { data: urlData } = supabase.storage.from('proposal-attachments').getPublicUrl(path);
    return { url: urlData.publicUrl, name: quotationFile.name };
  };

  const handleSubmit = async () => {
    const price = proposalType === 'existing_service' && selectedPrice
      ? selectedPrice
      : form.proposed_price ? parseFloat(form.proposed_price) : null;

    if (!price) {
      toast({ title: 'Price required', variant: 'destructive' });
      return;
    }

    setSaving(true);
    try {
      let quotation: { url: string; name: string } | null = null;
      if (quotationFile) {
        quotation = await uploadQuotation();
      }

      const { error } = await supabase.from('procurement_proposals').insert({
        listing_id: listing.id,
        contractor_id: contractorId,
        proposal_type: proposalType,
        service_id: proposalType === 'existing_service' ? selectedServiceId || null : null,
        proposed_price: price,
        proposal_text: form.proposal_text.trim() || null,
        estimated_timeline: form.estimated_timeline.trim() || null,
        quotation_url: quotation?.url || null,
        quotation_file_name: quotation?.name || null,
        status: 'pending',
      } as any);
      if (error) throw error;

      // Notify admin of new application
      await supabase.from('notifications').insert({
        recipient_type: 'admin',
        recipient_id: 'system',
        title: 'New Application Received',
        message: `A contractor submitted a proposal for "${listing.title}".`,
        type: 'info',
        related_entity_type: 'listing',
        related_entity_id: listing.id,
      } as any);

      trackAction('bid_proposal_sent', {
        label: listing.title,
        metadata: { source: 'procurement_proposals', listing_id: listing.id },
      });
      toast({ title: 'Proposal Submitted', description: 'Your bid has been sent.' });
      onSubmitted();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  // Group services by category
  const servicesByCategory = services.reduce<Record<string, Service[]>>((acc, s) => {
    (acc[s.service_category] = acc[s.service_category] || []).push(s);
    return acc;
  }, {});

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg max-h-[85vh] overflow-y-auto p-4 sm:p-6 [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
            <Send className="mt-0.5 h-4 w-4 shrink-0" /> <span className="min-w-0 break-words">Apply — {listing.title}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          {/* Proposal Type */}
          <div>
            <Label className="text-xs text-muted-foreground">Proposal Type</Label>
            <RadioGroup value={proposalType} onValueChange={(v) => setProposalType(v as any)} className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="existing_service" id="existing" disabled={services.length === 0} />
                <Label htmlFor="existing" className={`text-sm cursor-pointer ${services.length === 0 ? 'text-muted-foreground' : ''}`}>
                  Use My Service Pricing
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="custom" id="custom" />
                <Label htmlFor="custom" className="text-sm cursor-pointer">Custom Proposal</Label>
              </div>
            </RadioGroup>
          </div>

          {/* Service Category Pricing Selector */}
          {proposalType === 'existing_service' && (
            <div className="space-y-3">
              <Label className="text-xs text-muted-foreground">Select Service & Pricing</Label>
              {services.length === 0 ? (
                <p className="text-xs text-muted-foreground">No services configured. Add services in the Service Pricing tab.</p>
              ) : (
                <div className="space-y-3 max-h-48 overflow-y-auto">
                  {Object.entries(servicesByCategory).map(([category, categoryServices]) => (
                    <div key={category}>
                      <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">
                        {category}
                      </p>
                      <div className="space-y-1">
                        {categoryServices.map(s => {
                          const isSelected = selectedServiceId === s.id;
                          return (
                            <div
                              key={s.id}
                              onClick={() => setSelectedServiceId(s.id)}
                              className={`p-2.5 rounded border cursor-pointer text-sm transition-colors ${
                                isSelected ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border hover:bg-muted/50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="min-w-0 break-words font-medium text-foreground">{s.service_name}</span>
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                              </div>
                              {isSelected && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {s.labor_price != null && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); setSelectedPriceType('labor'); }}
                                      className={`min-w-[8rem] flex-1 text-xs rounded px-2 py-1.5 border transition-colors ${
                                        selectedPriceType === 'labor'
                                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                                          : 'border-border text-muted-foreground hover:bg-muted/50'
                                      }`}
                                    >
                                      Labor Only: ${s.labor_price.toLocaleString()}
                                    </button>
                                  )}
                                  {s.with_materials_price != null && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); setSelectedPriceType('with_materials'); }}
                                      className={`min-w-[8rem] flex-1 text-xs rounded px-2 py-1.5 border transition-colors ${
                                        selectedPriceType === 'with_materials'
                                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                                          : 'border-border text-muted-foreground hover:bg-muted/50'
                                      }`}
                                    >
                                      With Materials: ${s.with_materials_price.toLocaleString()}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {selectedPrice && (
                <div className="flex flex-wrap items-center gap-2 p-2 rounded bg-primary/5 border border-primary/20">
                  <DollarSign className="h-4 w-4 shrink-0 text-primary" />
                  <span className="text-sm font-semibold text-foreground">
                    Selected Price: ${selectedPrice.toLocaleString()}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    ({selectedPriceType === 'with_materials' ? 'with materials' : 'labor only'})
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Custom price */}
          {proposalType === 'custom' && (
            <div>
              <Label className="text-xs text-muted-foreground flex items-center gap-1">
                <DollarSign className="h-3 w-3" /> Proposed Price
              </Label>
              <Input
                type="number"
                placeholder="0.00"
                value={form.proposed_price}
                onChange={e => setForm({ ...form, proposed_price: e.target.value })}
              />
            </div>
          )}

          <div>
            <Label className="text-xs text-muted-foreground">Estimated Timeline</Label>
            <Input
              placeholder="e.g., 2 weeks"
              value={form.estimated_timeline}
              onChange={e => setForm({ ...form, estimated_timeline: e.target.value })}
            />
          </div>

          <div>
            <Label className="text-xs text-muted-foreground">Proposal Details</Label>
            <textarea
              rows={3}
              className="w-full rounded-md text-sm border border-input bg-background p-2"
              placeholder="Describe your approach, materials, experience..."
              value={form.proposal_text}
              onChange={e => setForm({ ...form, proposal_text: e.target.value })}
            />
          </div>

          {/* Quotation File Upload */}
          <div>
            <Label className="text-xs text-muted-foreground flex items-center gap-1">
              <FileText className="h-3 w-3" /> Attach Quotation (PDF, DOC, etc.)
            </Label>
            <div className="mt-1">
              {quotationFile ? (
                <div className="flex items-center gap-2 p-2 rounded border border-primary/30 bg-primary/5 text-sm">
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate text-foreground">{quotationFile.name}</span>
                  <Button variant="ghost" size="sm" onClick={() => setQuotationFile(null)} className="h-6 shrink-0 text-xs text-destructive">
                    Remove
                  </Button>
                </div>
              ) : (
                <label className="flex items-center gap-2 p-3 rounded border border-dashed border-border hover:border-primary/50 cursor-pointer transition-colors">
                  <Upload className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Click to upload quotation file</span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.png"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) setQuotationFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <Button onClick={handleSubmit} disabled={saving} className="w-full">
            {saving ? 'Submitting...' : 'Submit Proposal'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ProcurementProposalForm;
