import { supabase } from '@/integrations/supabase/client';
import { unionContractLines, splitEquipFeat } from '@/lib/contractLink';

/**
 * Contract Builder (Filing 30) — build a contract directly, without a
 * quote, and store it in the same backend the contract page uses.
 *
 * The document is produced from the contract page's own template
 * (public/contract.html), following the exact precedent of
 * src/components/gallery/folderContract.ts: fetch the page, take its
 * static #doc, apply the same transforms and fills the page itself
 * applies, then create the record through the create_contract_draft
 * RPC — the same RPC the contract page's Share flow uses. The result
 * is a normal contract draft: contract.html?c=<id> opens it, the
 * signing flow works on it unchanged, and finalizing it stores the
 * signed copy in signed_contracts, where the Sign Contracts tab
 * (AdminSignedContracts) lists it like every other contract.
 *
 * Samples:
 * - standard — the template as it stands (Standard Construction
 *   Services Agreement).
 * - sauna — the page's own sauna transform, replicated
 *   (applySaunaVersion in contract.html): .std-only removed,
 *   .sauna-only shown, sauna heading and intro.
 * - kitchen — the sauna-shaped agreement with kitchen wording
 *   (Kitchen Sale and Installation Agreement), converted element by
 *   element from the sauna sections.
 *
 * Connections (the three builders stay connected): a build can start
 * from an existing quote (user_quotations) or invoice (invoices)
 * record. The customer, lines and total are carried from the source
 * through the same helpers the quote system's own Create Contract
 * path uses (unionContractLines / splitEquipFeat in contractLink.ts),
 * and the source is named in the contract's Exhibit A reference —
 * an invoice by its invoice_number and date, exactly as
 * InvoiceDetailPage's Create Contract does; a quote by its date,
 * exactly as SurveyQuoteTool's Create Contract does (quotes carry no
 * number in this system). The builder also remembers each
 * source → contract pairing on this device, the same device-memory
 * pattern folderContract.ts uses for folder → contract pairings.
 */

export type ContractSample = 'standard' | 'sauna' | 'kitchen';

export interface PaymentInstallment {
  percent: number;
  trigger: string;
}

export interface ContractBuildInput {
  sample: ContractSample;
  clientName: string;
  clientEmail: string;
  clientAddress: string;
  projectAddress: string;
  proposalNo: string;
  /** Long-form date text, e.g. "December 2, 2026" — the format the contract page uses. */
  proposalDate: string;
  /** Price text as it should print, e.g. "$22,021.11". */
  contractPrice: string;
  scopeSummary: string;
  /** The main item (the document's equipment list's first entry). */
  equipLine: string;
  /** The remaining items (the document's features list). */
  featureLines: string[];
  payments: PaymentInstallment[];
  warrantyYears: number;
}

export const SAMPLE_LABELS: Record<ContractSample, string> = {
  standard: 'Standard Construction Services Agreement',
  sauna: 'Sauna Sale and Installation Agreement',
  kitchen: 'Kitchen Sale and Installation Agreement',
};

/* ------------------------------------------------------------------ */
/* Pure helpers (no DOM)                                               */
/* ------------------------------------------------------------------ */

const ORDINALS = [
  'first', 'second', 'third', 'fourth', 'fifth', 'sixth',
  'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth',
];
const COUNT_WORDS = [
  'One', 'Two', 'Three', 'Four', 'Five', 'Six',
  'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
];

export const ordinalWord = (i: number) => ORDINALS[i] ?? `${i + 1}th`;
export const countWord = (n: number) => COUNT_WORDS[n - 1] ?? String(n);
export const countWordLower = (n: number) => countWord(n).toLowerCase();

export const paymentSum = (payments: PaymentInstallment[]) =>
  payments.reduce((acc, p) => acc + (Number(p.percent) || 0), 0);

/** A schedule may be saved only when it sums to exactly 100. */
export const paymentsValid = (payments: PaymentInstallment[]) =>
  payments.length > 0 &&
  payments.every(p => Number(p.percent) > 0 && p.trigger.trim().length > 0) &&
  Math.abs(paymentSum(payments) - 100) < 0.001;

const percentText = (n: number) => {
  const v = Math.round(Number(n) * 100) / 100;
  return Number.isInteger(v) ? String(v) : String(v);
};

/** One schedule sentence, in the agreement's own sentence pattern. */
export const scheduleSentence = (p: PaymentInstallment, i: number, total: number) => {
  const trigger = p.trigger.trim().replace(/\.$/, '');
  if (total === 1) {
    return `The payment is ${percentText(p.percent)} percent of the total contract price and is due ${trigger}.`;
  }
  return `The ${ordinalWord(i)} payment is ${percentText(p.percent)} percent of the total contract price and is due ${trigger}.`;
};

export const scheduleSentences = (payments: PaymentInstallment[]) =>
  payments.map((p, i) => scheduleSentence(p, i, payments.length));

/** Section 3.2 paragraph for the sauna/kitchen shape (a single paragraph). */
export const scheduleParagraphHtml = (payments: PaymentInstallment[]) => {
  const n = payments.length;
  const heading =
    n === 1 ? '3.2 One Payment.' : `3.2 ${countWord(n)} Payments.`;
  const lead =
    n === 1
      ? 'The total contract price is payable in one payment.'
      : `The total contract price is payable in ${countWordLower(n)} payments.`;
  return (
    `<strong>${heading}</strong> ${lead} ${scheduleSentences(payments).join(' ')} ` +
    'All payments are due on the date invoiced; Section 4.1 sets out the notice and cure process if a payment is missed.'
  );
};

/** Section 3.2 list items for the standard shape (an installments list). */
export const scheduleListItemsHtml = (payments: PaymentInstallment[]) =>
  payments
    .map((p, i) => {
      const ordinalLabel =
        i === 0 ? 'Initial Payment' : `${ordinalWord(i).replace(/^\w/, c => c.toUpperCase())} Payment`;
      const trigger = p.trigger.trim().replace(/\.$/, '');
      return `<li>${ordinalLabel}: ${percentText(p.percent)} percent (${percentText(p.percent)}%) of the total contract price, due ${trigger}.</li>`;
    })
    .join('');

/** The warranty phrase that replaces the template's "one (1) year". */
export const warrantyPhrase = (years: number) => {
  const n = Math.max(1, Math.floor(Number(years) || 1));
  return `${countWordLower(n)} (${n}) year${n === 1 ? '' : 's'}`;
};

/* ------------------------------------------------------------------ */
/* Document construction (DOM) — mirrors contract.html + folderContract */
/* ------------------------------------------------------------------ */

let templatePromise: Promise<string> | null = null;
const fetchContractTemplate = () => {
  if (!templatePromise) {
    templatePromise = fetch('/contract.html')
      .then(r => r.text())
      .catch(err => {
        templatePromise = null;
        throw err;
      });
  }
  return templatePromise;
};

/** contract.html's applySaunaVersion, replicated on the parsed #doc. */
const applySaunaTransform = (docEl: HTMLElement) => {
  docEl.querySelectorAll('.std-only').forEach(el => el.parentNode?.removeChild(el));
  docEl.querySelectorAll('.sauna-only').forEach(el => el.removeAttribute('hidden'));
  const h1 = docEl.querySelector('h1');
  if (h1) h1.textContent = 'SAUNA SALE AND INSTALLATION AGREEMENT';
  const intro = docEl.querySelector('#introPara');
  if (intro && intro.firstChild && intro.firstChild.nodeType === 3) {
    intro.firstChild.textContent =
      'This Sauna Sale and Installation Agreement (the \u201cAgreement\u201d) is entered into as of ';
  }
};

/**
 * Kitchen wording, element by element, over the sauna-shaped document.
 * Each entry replaces the full innerHTML of every element whose text
 * contains the match string. The Section 2.1 replacement preserves the
 * proposalNo / proposalDate field spans — fields are filled afterwards.
 */
const KITCHEN_REPLACEMENTS: { match: string; html: string }[] = [
  {
    match: 'controls what is included and the price. The sauna, its added features',
    html:
      'The proposal attached as Exhibit A controls what is included and the price. The kitchen, its added features, delivery, installation, plumbing and electrical connections and any permits the kitchen requires are described in Section 2. Payments follow Section 3. If a payment is missed or the Client cancels, Section 4 explains a balanced accounting: Contractor is paid for the kitchen and for any items ordered or delivered and work performed, and anything paid beyond that is refunded. Disputes go to mediation first in the county where the kitchen is installed. This summary is for convenience only; if it conflicts with this Agreement, this Agreement controls.',
  },
  {
    match: '1.1 The Sauna.',
    html:
      '<strong>1.1 The Kitchen.</strong> Contractor shall sell the kitchen identified in Section 2 of this Agreement, together with the added features listed in Section 2, and shall deliver and install the kitchen at the Project Address.',
  },
  {
    match: '1.2 Delivery.',
    html:
      '<strong>1.2 Delivery.</strong> Contractor shall schedule delivery with the Client once the kitchen is ready and the payment required under Section 3 has been received. Delivery includes bringing the kitchen cabinets, countertop and appliances to the agreed location on the property and placing them as described in Section 2, provided the delivery path is clear and accessible for the delivery vehicle and crew.',
  },
  {
    match: '1.3 Installation.',
    html:
      '<strong>1.3 Installation.</strong> Installation includes assembling and setting the cabinets in place, levelling them in the area described in Section 2, fitting the countertop, the grill and the included appliances and components, and testing the appliances with the Client before the crew leaves.',
  },
  {
    match: '1.4 Electrical Hookup.',
    html:
      '<strong>1.4 Plumbing and Electrical Hookup.</strong> The price includes the plumbing and electrical connections described in the proposal: connecting the sink, the grill and the appliances to the supply points the proposal identifies, with the piping, wiring, breakers and disconnects the proposal lists. Plumbing and electrical work is performed by or under licensed tradespeople where the law requires them. If the property needs a new circuit, a panel upgrade, a new water or gas line or other work beyond what the proposal describes, that work is not included and is handled only as a written change under Section 2.2, agreed before the work begins.',
  },
  {
    match: '1.5 Permits.',
    html:
      '<strong>1.5 Permits.</strong> Where a permit is required for the kitchen or for its plumbing or electrical connections, Contractor shall apply for the permit as part of this Agreement, and the Client shall provide the information and access the permit process requires. Permit approval timelines rest with the issuing authority and are outside Contractor\u2019s control.',
  },
  {
    match: '1.6 Site and Access.',
    html:
      '<strong>1.6 Site and Access.</strong> The Client shall have the installation area clear and ready at the agreed location and shall provide clear access for delivery and installation during normal working hours. If the site is not ready or access is blocked when the crew arrives, delivery or installation may be rescheduled, and any added cost is agreed in writing before the new date.',
  },
  {
    match: '2.1 The Sauna and Its Added Features.',
    html:
      '<strong>2.1 The Kitchen and Its Added Features.</strong> This Agreement covers the kitchen and items described in Contractor\u2019s Proposal No. <span class="blank short" data-field="proposalNo"></span> dated <span class="blank short" data-field="proposalDate"></span>, which is attached to and incorporated into this Agreement as <strong>Exhibit A</strong>, together with the following summary:',
  },
  {
    match: 'The price also includes delivery of the sauna',
    html:
      'The price also includes delivery of the kitchen to the Project Address, its installation and the plumbing and electrical connections as described in Section 1, and the permits described in Section 1.5 where a permit is required. If there is any conflict between this Section 2.1 and Exhibit A, Exhibit A controls for what is included and for the price.',
  },
  {
    match: 'no further obligation to deliver or install the sauna',
    html: 'Contractor shall have no further obligation to deliver or install the kitchen.',
  },
  {
    match: 'Contractor may retain amounts already paid',
    html:
      'Contractor may retain amounts already paid only to the extent of (a) the value of the kitchen and any features or materials ordered or delivered for the Client that cannot reasonably be returned or restocked, (b) costs incurred up to termination, including delivery, permit, plumbing and electrical preparation costs, and (c) damages resulting from the termination as provided in Section 4.2. Any amount paid beyond (a), (b), and (c) shall be refunded to Client within thirty (30) days of termination.',
  },
  {
    match: 'Client shall pay Contractor: (a) the value of the sauna',
    html:
      '<strong>4.2 Termination by Client.</strong> Client may cancel this Agreement at any time by written notice. Upon cancellation, Client shall pay Contractor: (a) the value of the kitchen and any features or materials ordered for the Client that cannot reasonably be returned or restocked; (b) all costs incurred through the cancellation date, including delivery, permit, plumbing and electrical preparation costs; and (c) Contractor\u2019s damages resulting from the cancellation. No fixed cancellation fee or percentage applies. Amounts already paid will be credited against (a), (b), and (c); any excess paid beyond those amounts shall be refunded to Client within thirty (30) days of cancellation, and any shortfall shall be due within ten (10) days of Contractor\u2019s final accounting.',
  },
  {
    match: 'community approvals for the sauna before the installation date',
    html:
      'Obtain any required homeowners\u2019 association or community approvals for the kitchen before the installation date.',
  },
  {
    match: 'Have a firm and level place ready at the agreed location',
    html:
      'Have the installation area clear and ready at the agreed location, and keep the delivery path clear on the delivery day.',
  },
  {
    match: 'The sauna, its heater and its other components are subject to the manufacturer warranties',
    html:
      '<strong>Manufacturer Warranties:</strong> The kitchen cabinets, countertop, grill and other appliances and components are subject to the manufacturer warranties only, which Contractor shall pass through to Client to the extent assignable.',
  },
  {
    match: 'county where the sauna is installed',
    html:
      '<strong>Dispute Resolution:</strong> In the event of any dispute, claim, or controversy arising out of or relating to this Agreement, the parties agree to first attempt to resolve the matter through good faith mediation conducted by a Florida Supreme Court certified circuit civil mediator located in the county where the kitchen is installed. Mediation shall be a mandatory condition precedent to litigation. If mediation does not resolve the dispute, either party may file suit exclusively in the state courts of the county where the kitchen is installed, and the parties consent to that venue and jurisdiction. The prevailing party in any litigation arising out of this Agreement shall be entitled to recover its reasonable attorneys\u2019 fees and costs from the other party.',
  },
];

const applyKitchenTransform = (docEl: HTMLElement) => {
  // The sections keep no sauna marker, not even the structural class
  // name the sauna transform leaves behind. (No style or script on the
  // contract page keys off this class for a stored draft; visibility
  // there is the `hidden` attribute, already removed.)
  docEl.querySelectorAll('.sauna-only').forEach(el => {
    el.classList.remove('sauna-only');
    el.classList.add('kitchen-only');
  });
  const h1 = docEl.querySelector('h1');
  if (h1) h1.textContent = 'KITCHEN SALE AND INSTALLATION AGREEMENT';
  const intro = docEl.querySelector('#introPara');
  if (intro && intro.firstChild && intro.firstChild.nodeType === 3) {
    intro.firstChild.textContent =
      'This Kitchen Sale and Installation Agreement (the \u201cAgreement\u201d) is entered into as of ';
  }
  // The sauna list label "The sauna:" becomes "The kitchen:".
  docEl.querySelectorAll('p').forEach(p => {
    if ((p.textContent || '').trim() === 'The sauna:') p.textContent = 'The kitchen:';
  });
  for (const { match, html } of KITCHEN_REPLACEMENTS) {
    docEl.querySelectorAll('p, li').forEach(el => {
      if ((el.textContent || '').includes(match)) el.innerHTML = html;
    });
  }
};

/** Replace the Section 3.2 schedule with the builder's installments. */
const applyPaymentSchedule = (docEl: HTMLElement, sample: ContractSample, payments: PaymentInstallment[]) => {
  if (sample === 'standard') {
    // The standard Section 3.2 is a lead paragraph followed by a <ul>.
    const lead = Array.from(docEl.querySelectorAll('p')).find(p =>
      (p.textContent || '').includes('3.2 Payment Schedule.'),
    );
    const ul = lead?.nextElementSibling;
    if (ul && ul.tagName === 'UL') ul.innerHTML = scheduleListItemsHtml(payments);
    return;
  }
  const p = Array.from(docEl.querySelectorAll('p')).find(el =>
    (el.textContent || '').trimStart().startsWith('3.2'),
  );
  if (p) p.innerHTML = scheduleParagraphHtml(payments);
};

/** Replace the template's one-year warranty with the chosen period. */
const applyWarranty = (docEl: HTMLElement, years: number) => {
  if (Math.max(1, Math.floor(Number(years) || 1)) === 1) return;
  const li = Array.from(docEl.querySelectorAll('li')).find(el => {
    const t = el.textContent || '';
    return t.includes('Workmanship Warranty:') || t.includes('Installation Warranty:');
  });
  if (li) li.innerHTML = li.innerHTML.replace(/one \(1\) year/, warrantyPhrase(years));
};

/**
 * The page's own empty-section rule, shared by the build and by the
 * document-form save: a scope summary that still holds only its blank
 * underscores is hidden with its paragraph, and an item list whose
 * items are all blanks is hidden with its label. (Filing 41: the save
 * path re-applies this to a document edited in place, so a stored
 * document matches what the page itself would have stored.)
 */
const applyEmptySectionHiding = (docEl: HTMLElement) => {
  const field = (key: string) => docEl.querySelector<HTMLElement>(`[data-field="${key}"]`);
  const ss = field('scopeSummary');
  if (ss && /^_+$/.test((ss.textContent || '').trim()) && ss.parentElement) {
    (ss.parentElement as HTMLElement).style.display = 'none';
  }
  (['equipmentList', 'featuresList'] as const).forEach(key => {
    const ul = field(key);
    if (!ul) return;
    const lis = ul.querySelectorAll('li');
    const empty =
      lis.length > 0 && Array.from(lis).every(li => /^_*$/.test((li.textContent || '').trim()));
    if (empty) {
      const p = ul.previousElementSibling as HTMLElement | null;
      if (p && /^(Equipment|Features|The sauna|The kitchen|Added features):$/.test((p.textContent || '').trim())) {
        p.style.display = 'none';
      }
      ul.style.display = 'none';
    }
  });
};

/**
 * Build the contract document HTML for a build input: the contract
 * page's own #doc with the sample transform, the field fills and the
 * schedule/warranty the builder collected — the same shape the page
 * itself stores in a draft.
 *
 * With `forEditing` (Filing 41's document-form builder), the empty
 * sections stay visible instead of being hidden: the item lists are
 * normalised to a single empty item each, so the document on screen
 * is the final file, empty, with somewhere to type. The save path
 * re-applies the page's hiding rule (applyEmptySectionHiding) before
 * storing, so the stored document is unchanged in shape.
 */
export const buildContractDocumentHtml = async (
  input: ContractBuildInput,
  opts?: { forEditing?: boolean },
): Promise<string> => {
  const pageHtml = await fetchContractTemplate();
  const parsed = new DOMParser().parseFromString(pageHtml, 'text/html');
  const docEl = parsed.getElementById('doc');
  if (!docEl) throw new Error('Contract template not found');

  if (input.sample === 'sauna' || input.sample === 'kitchen') applySaunaTransform(docEl);
  if (input.sample === 'kitchen') applyKitchenTransform(docEl);

  const field = (key: string) => docEl.querySelector<HTMLElement>(`[data-field="${key}"]`);
  const setField = (key: string, val: string) => {
    const el = field(key);
    if (el && val) {
      el.textContent = val;
      el.style.borderBottom = 'none';
    }
  };
  const fillDefault = (key: string, val: string) => {
    const el = field(key);
    if (el && /^_+$/.test((el.textContent || '').trim())) {
      el.textContent = val;
      el.style.borderBottom = 'none';
    }
  };
  const fillList = (key: string, items: string[]) => {
    const ul = field(key);
    if (!ul) return;
    const clean = items.map(s => s.trim()).filter(Boolean);
    if (!clean.length) return;
    ul.innerHTML = '';
    clean.forEach(t => {
      const li = parsed.createElement('li');
      li.textContent = t;
      ul.appendChild(li);
    });
  };

  setField('clientName', input.clientName.trim());
  setField('clientEmail', input.clientEmail.trim());
  setField('clientAddress', input.clientAddress.trim());
  setField('projectAddress', input.projectAddress.trim());
  setField('proposalNo', input.proposalNo.trim());
  setField('proposalDate', input.proposalDate.trim());
  setField('contractPrice', input.contractPrice.trim());
  fillDefault('contractorEmail', 'sales@wonderlandsworld.com');
  fillDefault('contractorAddress', '6900 Tavistock Lakes Blvd, Suite 400, Orlando, FL 32827');
  fillDefault(
    'effectiveDate',
    input.proposalDate.trim() ||
      new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  );
  if (input.projectAddress.trim()) fillDefault('clientAddress', input.projectAddress.trim());

  if (input.scopeSummary.trim()) setField('scopeSummary', input.scopeSummary.trim());
  fillList('equipmentList', input.equipLine ? [input.equipLine] : []);
  fillList('featuresList', input.featureLines);

  if (opts?.forEditing) {
    // Keep the item lists visible with one empty item to type into;
    // the save path hides them again if they are still empty.
    (['equipmentList', 'featuresList'] as const).forEach(key => {
      const ul = field(key);
      if (!ul) return;
      const lis = Array.from(ul.querySelectorAll('li'));
      const empty =
        lis.length === 0 || lis.every(li => /^_*$/.test((li.textContent || '').trim()));
      if (empty) {
        ul.innerHTML = '';
        ul.appendChild(parsed.createElement('li'));
      }
    });
  } else {
    // Scope sections that carry no items are hidden, as the page does.
    applyEmptySectionHiding(docEl);
  }

  applyPaymentSchedule(docEl, input.sample, input.payments);
  applyWarranty(docEl, input.warrantyYears);

  return docEl.innerHTML;
};

/* ------------------------------------------------------------------ */
/* Saving — the contract page's own draft store                        */
/* ------------------------------------------------------------------ */

export interface CreatedContract {
  id: string;
  link: string;
}

/** Create the draft through the same RPC the contract page uses. */
export const createBuiltContract = async (input: ContractBuildInput): Promise<CreatedContract> => {
  const documentHtml = await buildContractDocumentHtml(input);
  const { data, error } = await (supabase as any).rpc('create_contract_draft', {
    p_document_html: documentHtml,
    p_signed_roles: {},
    p_client_sig_data: '',
    p_client_name: input.clientName.trim(),
    p_client_email: input.clientEmail.trim(),
    p_project_address: input.projectAddress.trim(),
    p_proposal_no: input.proposalNo.trim(),
    p_proposal_date: input.proposalDate.trim(),
    p_contract_price: input.contractPrice.trim(),
  });
  if (error || typeof data !== 'string' || !data) {
    throw new Error(error?.message || 'Could not create the contract record');
  }
  return { id: data, link: `${window.location.origin}/contract.html?c=${data}` };
};

/* ------------------------------------------------------------------ */
/* Filing 41 — the document IS the form                                */
/*                                                                     */
/* The builder page shows the contract page's own document (its #doc,  */
/* dressed in the page's own stylesheet) and edits it in place. These  */
/* helpers move between the live document HTML and the builder's       */
/* structured state: read the parties/Exhibit A/items back out of the  */
/* document, rewrite Section 3.2 / the warranty line inside it, load   */
/* an existing contract's document as a sample, and save the edited    */
/* document as a new draft through the same RPC.                       */
/* ------------------------------------------------------------------ */

/** The contract page's own stylesheet text (for the builder's frame). */
export const getContractStyles = async (): Promise<string> => {
  const pageHtml = await fetchContractTemplate();
  const parsed = new DOMParser().parseFromString(pageHtml, 'text/html');
  return Array.from(parsed.querySelectorAll('style'))
    .map(s => s.textContent || '')
    .join('\n');
};

/** Parse a stored #doc innerHTML into a detached element we can work on. */
const wrapDocumentHtml = (docHtml: string): { doc: Document; el: HTMLElement } => {
  const doc = new DOMParser().parseFromString(
    `<!DOCTYPE html><html><body><div class="page" id="doc">${docHtml}</div></body></html>`,
    'text/html',
  );
  return { doc, el: doc.getElementById('doc') as HTMLElement };
};

export interface ContractDocumentMeta {
  clientName: string;
  clientEmail: string;
  clientAddress: string;
  projectAddress: string;
  proposalNo: string;
  proposalDate: string;
  contractPrice: string;
  scopeSummary: string;
  equipLine: string;
  featureLines: string[];
}

const isBlankText = (s: string) => /^_*$/.test(s.trim());

/** Read the parties, Exhibit A reference, price and items back out of
 *  a document — the values the draft record and the device memory
 *  carry, taken from the document itself (the form is the document). */
export const parseContractDocumentMeta = (docHtml: string): ContractDocumentMeta => {
  const { el } = wrapDocumentHtml(docHtml);
  const fieldText = (key: string) => {
    const f = el.querySelector<HTMLElement>(`[data-field="${key}"]`);
    const t = (f?.textContent || '').trim();
    return isBlankText(t) ? '' : t;
  };
  const listItems = (key: string) => {
    const ul = el.querySelector<HTMLElement>(`[data-field="${key}"]`);
    if (!ul) return [];
    return Array.from(ul.querySelectorAll('li'))
      .map(li => (li.textContent || '').trim())
      .filter(t => t && !isBlankText(t));
  };
  const features = listItems('featuresList');
  const equipment = listItems('equipmentList');
  return {
    clientName: fieldText('clientName'),
    clientEmail: fieldText('clientEmail'),
    clientAddress: fieldText('clientAddress'),
    projectAddress: fieldText('projectAddress'),
    proposalNo: fieldText('proposalNo'),
    proposalDate: fieldText('proposalDate'),
    contractPrice: fieldText('contractPrice'),
    scopeSummary: fieldText('scopeSummary'),
    equipLine: equipment[0] || '',
    featureLines: [...equipment.slice(1), ...features],
  };
};

/** Which agreement shape a document is (its own heading decides). */
export const detectContractKind = (docHtml: string): ContractSample => {
  const { el } = wrapDocumentHtml(docHtml);
  const h1 = (el.querySelector('h1')?.textContent || '').toUpperCase();
  if (h1.includes('KITCHEN')) return 'kitchen';
  if (h1.includes('SAUNA')) return 'sauna';
  return 'standard';
};

/**
 * Read the payment schedule back out of a document's Section 3.2 —
 * the inverse of the schedule writers above, matching the template's
 * own sentence patterns (the shapes this system generates). Returns
 * null when no generated-pattern schedule is found (the document's
 * schedule then stands as written).
 */
export const parseScheduleFromDocumentHtml = (
  docHtml: string,
  kind: ContractSample,
): PaymentInstallment[] | null => {
  const { el } = wrapDocumentHtml(docHtml);
  const out: PaymentInstallment[] = [];
  if (kind === 'standard') {
    const lead = Array.from(el.querySelectorAll('p')).find(p =>
      (p.textContent || '').includes('3.2 Payment Schedule.'),
    );
    const ul = lead?.nextElementSibling;
    if (!ul || ul.tagName !== 'UL') return null;
    for (const li of Array.from(ul.querySelectorAll('li'))) {
      const m = (li.textContent || '').match(
        /(\d+(?:\.\d+)?) percent \(\d+(?:\.\d+)?%\) of the total contract price, due (.+)\./,
      );
      if (!m) return null;
      out.push({ percent: Number(m[1]), trigger: m[2].trim() });
    }
  } else {
    const p = Array.from(el.querySelectorAll('p')).find(n =>
      (n.textContent || '').trimStart().startsWith('3.2'),
    );
    if (!p) return null;
    const re = /payment is (\d+(?:\.\d+)?) percent of the total contract price and is due ([^.]+)\./g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p.textContent || '')) !== null) {
      out.push({ percent: Number(m[1]), trigger: m[2].trim() });
    }
  }
  return out.length ? out : null;
};

/** Rewrite Section 3.2 inside a live document (the schedule editor
 *  writes through to the document the admin is looking at). */
export const applyScheduleToDocumentHtml = (
  docHtml: string,
  kind: ContractSample,
  payments: PaymentInstallment[],
): string => {
  const { el } = wrapDocumentHtml(docHtml);
  applyPaymentSchedule(el, kind, payments);
  return el.innerHTML;
};

/** The warranty period a document currently carries (1 when unset). */
export const parseWarrantyYears = (docHtml: string): number => {
  const { el } = wrapDocumentHtml(docHtml);
  const li = Array.from(el.querySelectorAll('li')).find(n => {
    const t = n.textContent || '';
    return t.includes('Workmanship Warranty:') || t.includes('Installation Warranty:');
  });
  const m = (li?.textContent || '').match(/\((\d+)\) year/);
  return m ? Math.max(1, parseInt(m[1], 10) || 1) : 1;
};

/** Rewrite the warranty period inside a live document, in either
 *  direction (the build-time writer only ever lengthens from the
 *  template's one year; the editor can also shorten back). */
export const applyWarrantyToDocumentHtml = (docHtml: string, years: number): string => {
  const { el } = wrapDocumentHtml(docHtml);
  const li = Array.from(el.querySelectorAll('li')).find(n => {
    const t = n.textContent || '';
    return t.includes('Workmanship Warranty:') || t.includes('Installation Warranty:');
  });
  if (li) li.innerHTML = li.innerHTML.replace(/[a-z]+ \(\d+\) years?/, warrantyPhrase(years));
  return el.innerHTML;
};

/**
 * Prepare a document for in-place editing: sections the build hid
 * because they were empty (the scope line, an item list) are shown
 * again, with a single empty item to type into — the save path hides
 * them again if they are still empty, so the stored document keeps
 * the page's own shape.
 */
export const prepareDocumentForEditing = (docHtml: string): string => {
  const { doc, el } = wrapDocumentHtml(docHtml);
  const ss = el.querySelector<HTMLElement>('[data-field="scopeSummary"]');
  if (ss && ss.parentElement && (ss.parentElement as HTMLElement).style.display === 'none') {
    (ss.parentElement as HTMLElement).style.display = '';
  }
  (['equipmentList', 'featuresList'] as const).forEach(key => {
    const ul = el.querySelector<HTMLElement>(`[data-field="${key}"]`);
    if (!ul) return;
    if (ul.style.display === 'none') {
      ul.style.display = '';
      const p = ul.previousElementSibling as HTMLElement | null;
      if (p && p.style.display === 'none') p.style.display = '';
    }
    const lis = Array.from(ul.querySelectorAll('li'));
    if (lis.length === 0 || lis.every(li => isBlankText(li.textContent || ''))) {
      ul.innerHTML = '';
      ul.appendChild(doc.createElement('li'));
    }
  });
  return el.innerHTML;
};

/**
 * Finalise a document edited in place for storage: strip the editing
 * attributes the builder's frame added, and re-apply the page's own
 * empty-section hiding, so the stored draft is exactly the shape the
 * contract page itself stores.
 */
export const finalizeDocumentForSaving = (docHtml: string): string => {
  const { el } = wrapDocumentHtml(docHtml);
  el.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
  applyEmptySectionHiding(el);
  return el.innerHTML;
};

/** Create a draft from a finished document HTML — the same RPC and
 *  record shape as createBuiltContract, with the metadata read from
 *  the document itself. The draft is unsigned: signed_roles is {}. */
export const createContractFromDocumentHtml = async (
  docHtml: string,
  meta: ContractDocumentMeta,
): Promise<CreatedContract> => {
  const documentHtml = finalizeDocumentForSaving(docHtml);
  const { data, error } = await (supabase as any).rpc('create_contract_draft', {
    p_document_html: documentHtml,
    p_signed_roles: {},
    p_client_sig_data: '',
    p_client_name: meta.clientName.trim(),
    p_client_email: meta.clientEmail.trim(),
    p_project_address: meta.projectAddress.trim(),
    p_proposal_no: meta.proposalNo.trim(),
    p_proposal_date: meta.proposalDate.trim(),
    p_contract_price: meta.contractPrice.trim(),
  });
  if (error || typeof data !== 'string' || !data) {
    throw new Error(error?.message || 'Could not create the contract record');
  }
  return { id: data, link: `${window.location.origin}/contract.html?c=${data}` };
};

/**
 * Load an existing contract's document to use as a sample — through
 * the same get_contract_draft RPC the contract page itself uses.
 * Returns the stored document HTML (the new build stays a separate,
 * unsigned draft; the sample record is never modified).
 */
export const loadContractDocumentHtml = async (draftId: string): Promise<string> => {
  const { data, error } = await (supabase as any).rpc('get_contract_draft', { p_id: draftId });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row || typeof row.document_html !== 'string' || !row.document_html) {
    throw new Error(error?.message || 'That contract’s document could not be loaded');
  }
  return row.document_html as string;
};

/* ------------------------------------------------------------------ */
/* Connections — start a build from a quote or an invoice              */
/* ------------------------------------------------------------------ */

export interface QuoteSource {
  id: string;
  name: string;
  email: string;
  address: string;
  pool_model: string | null;
  total_quote_amount: number | null;
  created_at: string;
}

export interface InvoiceSource {
  id: string;
  invoice_number: string;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  total_amount: number;
  line_items: unknown;
  invoice_date: string;
  quotation_id: string | null;
}

export type BuildSource =
  | { kind: 'quote'; record: QuoteSource }
  | { kind: 'invoice'; record: InvoiceSource }
  | null;

const longDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
};

const moneyText = (n: number | null | undefined) =>
  `$${Math.round(Number(n) || 0).toLocaleString()}`;

/** Which sample a source's wording points at (the admin can override). */
export const suggestSample = (text: string): ContractSample => {
  if (/sauna/i.test(text)) return 'sauna';
  if (/kitchen/i.test(text)) return 'kitchen';
  return 'standard';
};

/**
 * Prefill a build from a quote — the same carries SurveyQuoteTool's
 * Create Contract performs (customer, address, total, date; quotes
 * have no number, so Exhibit A carries the date). The stored quote
 * record's line detail is its pool model; the admin can add the rest.
 */
export const prefillFromQuote = (q: QuoteSource): Partial<ContractBuildInput> => ({
  sample: suggestSample(`${q.pool_model ?? ''}`),
  clientName: q.name || '',
  clientEmail: q.email || '',
  clientAddress: q.address || '',
  projectAddress: q.address || '',
  proposalNo: '',
  proposalDate: longDate(q.created_at),
  contractPrice: moneyText(q.total_quote_amount),
  equipLine: q.pool_model || '',
  featureLines: [],
});

/**
 * Prefill a build from an invoice — the same carries
 * InvoiceDetailPage's Create Contract performs: the union line set
 * split into equip/feat by contractLink's helpers, the total, and
 * Exhibit A naming the invoice number and its date.
 */
export const prefillFromInvoice = (inv: InvoiceSource): Partial<ContractBuildInput> => {
  const rawLines = Array.isArray(inv.line_items) ? inv.line_items : [];
  const { lines } = unionContractLines(
    rawLines as { description: string; quantity?: number | null }[],
    [],
  );
  const { equip, feat } = splitEquipFeat(lines);
  return {
    sample: suggestSample(rawLines.map(l => String((l as { description?: string })?.description ?? '')).join(' ')),
    clientName: inv.customer_name || '',
    clientEmail: inv.customer_email || '',
    clientAddress: inv.customer_address || '',
    projectAddress: inv.customer_address || '',
    proposalNo: inv.invoice_number || '',
    proposalDate: longDate(inv.invoice_date),
    contractPrice: moneyText(inv.total_amount),
    equipLine: equip || '',
    featureLines: feat ? feat.split('|').map(s => s.trim()).filter(Boolean) : [],
  };
};

/* Device memory of source → contract pairings (folderContract pattern). */
const LS_KEY = 'ww_contract_builder_links';

export interface BuiltContractRecord {
  draftId: string;
  link: string;
  clientName: string;
  contractPrice: string;
  sample: ContractSample;
  sourceKind: 'quote' | 'invoice' | 'blank' | 'sample';
  sourceLabel: string;
  createdAt: string;
}

export const readBuiltContracts = (): BuiltContractRecord[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const rememberBuiltContract = (rec: BuiltContractRecord) => {
  try {
    const list = readBuiltContracts().filter(r => r.draftId !== rec.draftId);
    localStorage.setItem(LS_KEY, JSON.stringify([rec, ...list].slice(0, 50)));
  } catch {
    /* storage unavailable — the contract itself is stored server-side */
  }
};
