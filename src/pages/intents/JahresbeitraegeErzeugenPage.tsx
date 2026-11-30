/**
 * Jahresbeiträge erzeugen — 3-Schritt-Wizard für den Kassenwart.
 * Steps: 1) Jahr und Fälligkeitsdatum eingeben → 2) Mitglieder prüfen (aktive Mitglieder ohne Beitrag in diesem Jahr,
 * Betrag nach Beitragsklasse und Abteilung) → 3) Prüfen & Beiträge für alle anlegen.
 * Reads: mitglieder, beitraege, abteilungen (read-only über flow.port). Writes: beitraege (je Mitglied ein Eintrag der Flow-Liste).
 * Composes: IntentWizardShell, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconUsers, IconX } from '@tabler/icons-react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldLookup, fieldNumber, fieldRef, fieldText, useLiveList, type JourneyRecord } from '@/lib/journey';
import {
  useJahresbeitraegeErzeugenFlow,
  type JahresbeitraegeErzeugenFlow,
} from '@/lib/journey/flows/JahresbeitraegeErzeugen';
import { formatCurrency } from '@/lib/formatters';
import { tx } from '@/i18n';

const LIST = { limit: 2000 };

function nameOf(m: JourneyRecord | undefined): string {
  if (!m) return '';
  return `${fieldText(m, 'vorname')} ${fieldText(m, 'nachname')}`.trim();
}

export default function JahresbeitraegeErzeugenPage() {
  const [step, setStep] = useState(1);
  const [queue, setQueue] = useState<string[]>([]);
  const [total, setTotal] = useState(0);

  const flowRef = useRef<JahresbeitraegeErzeugenFlow | null>(null);
  const membersRef = useRef<JourneyRecord[]>([]);
  const abteilungenRef = useRef<JourneyRecord[]>([]);
  const cfgRef = useRef<{ jahr: unknown; faellig: unknown } | null>(null);
  const runRef = useRef<{ list: string[]; i: number } | null>(null);

  const betragFor = (memberId: string): number => {
    const m = membersRef.current.find(r => r.id === memberId);
    if (!m) return 0;
    const klasse = fieldLookup(m, 'beitragsklasse')?.key;
    if (klasse === 'ehrenmitglied') return 0;
    const abt = abteilungenRef.current.find(a => a.id === fieldRef(m, 'abteilung'));
    if (!abt) return 0;
    return fieldNumber(abt, klasse === 'kind' ? 'jahresbeitrag_kinder' : 'jahresbeitrag_erwachsene') ?? 0;
  };

  const today = new Date();
  const defaultYear = today.getMonth() >= 8 ? today.getFullYear() + 1 : today.getFullYear();

  const flow = useJahresbeitraegeErzeugenFlow({
    steps: { jahr: 1, faellig_am: 1, mitglied: 2 },
    initial: { jahr: defaultYear },
    items: {
      mitglied: r => ({ id: r.id, title: nameOf(r), subtitle: fieldText(r, 'mitgliedsnummer') }),
    },
    compute: {
      // the plan asks once per entry, in plan order — pick the entry's member by position
      betrag: () => {
        const fl = flowRef.current;
        if (!fl) return 0;
        if (!runRef.current) {
          runRef.current = {
            list: fl.lists.beitraege.entries
              .filter(e => fl.submit.status[`beitraege:${e.id}`] !== 'done')
              .map(e => String(e.values.mitglied ?? '')),
            i: 0,
          };
        }
        const id = runRef.current.list[runRef.current.i++];
        return id ? betragFor(id) : 0;
      },
    },
  });
  flowRef.current = flow;

  const memberList = useLiveList(flow.port, 'mitglieder', { intervalMs: 0, list: LIST });
  const beitragList = useLiveList(flow.port, 'beitraege', { intervalMs: 0, list: LIST });
  const abteilungList = useLiveList(flow.port, 'abteilungen', { intervalMs: 0, list: LIST });
  membersRef.current = memberList.records;
  abteilungenRef.current = abteilungList.records;

  const f = flow.forms.beitraege;
  const entries = flow.lists.beitraege.entries;
  const submitting = flow.submit.submitting;

  useEffect(() => {
    if (!submitting) runRef.current = null;
  }, [submitting]);

  // Bulk fill: one entry per eligible member, driven through the flow's own editor + add()
  const formSig = JSON.stringify(f.values);
  useEffect(() => {
    if (!queue.length || !cfgRef.current) return;
    const set = f.set as (k: string, v: unknown, l?: string) => void;
    const head = queue[0];
    const cur = f.get('mitglied');
    if (cur !== head) {
      const m = membersRef.current.find(r => r.id === head);
      set('mitglied', head, nameOf(m) || head);
      return;
    }
    if (String(f.get('jahr') ?? '') !== String(cfgRef.current.jahr ?? '')) { set('jahr', cfgRef.current.jahr); return; }
    if (String(f.get('faellig_am') ?? '') !== String(cfgRef.current.faellig ?? '')) { set('faellig_am', cfgRef.current.faellig); return; }
    if (flow.lists.beitraege.add()) setQueue(q => q.slice(1));
    else setQueue([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, formSig]);

  const jahrNow = Number(f.get('jahr'));
  const withBeitrag = new Set(
    beitragList.records
      .filter(r => fieldNumber(r, 'jahr') === jahrNow)
      .map(r => fieldRef(r, 'mitglied'))
      .filter((x): x is string => !!x),
  );
  const aktive = memberList.records.filter(m => fieldLookup(m, 'status')?.key === 'aktiv');
  const eligible = aktive.filter(m => !withBeitrag.has(m.id));
  const skipped = aktive.length - eligible.length;

  const startGenerate = (): boolean | string => {
    if (!f.validate(['jahr', 'faellig_am'])) return false;
    if (memberList.loading || beitragList.loading || abteilungList.loading) return tx('Die Mitglieder werden noch geladen …');
    if (eligible.length === 0) return tx('Alle aktiven Mitglieder haben für dieses Jahr schon einen Beitrag.');
    entries.forEach(e => flow.lists.beitraege.remove(e.id));
    cfgRef.current = { jahr: f.get('jahr'), faellig: f.get('faellig_am') };
    setTotal(eligible.length);
    setQueue(eligible.map(m => m.id));
    return true;
  };

  const sum = entries.reduce((s, e) => s + betragFor(String(e.values.mitglied ?? '')), 0);
  const jahrText = String(cfgRef.current?.jahr ?? f.get('jahr') ?? '');

  const restart = () => { flow.reset(); setQueue([]); setTotal(0); cfgRef.current = null; setStep(1); };

  const loadError = memberList.error ?? beitragList.error ?? abteilungList.error;
  const reloadAll = () => { void memberList.reload(); void beitragList.reload(); void abteilungList.reload(); };

  return (
    <IntentWizardShell
      title={tx('Jahresbeiträge erzeugen')}
      currentStep={step}
      onStepChange={setStep}
      loading={!loadError && (memberList.loading || beitragList.loading || abteilungList.loading) && !memberList.loaded}
      error={loadError}
      onRetry={reloadAll}
      forms={[f]}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Für alle aktiven Mitglieder entsteht je ein Beitrag mit dem Betrag ihrer Abteilung und Beitragsklasse.'),
        needs: [tx('Beitragsjahr'), tx('Fälligkeitsdatum')],
      }}
    >
      <WizardStep label={tx('Jahr')} description={tx('Für welches Jahr sollen die Beiträge entstehen und bis wann sind sie fällig?')}>
        <div className="space-y-4">
          <Bound form={f} name="jahr" />
          <Bound form={f} name="faellig_am" />
          <div className="flex items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            <IconUsers size={16} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {Number.isFinite(jahrNow) && jahrNow > 0
                ? tx`${eligible.length} aktive Mitglieder ohne Beitrag ${jahrNow}`
                : tx('Gib ein Jahr ein, dann siehst du, wie viele Mitglieder noch keinen Beitrag haben.')}
            </span>
          </div>
          <StepNav hideBack onNext={startGenerate} nextStepLabel={tx('Mitglieder prüfen')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Mitglieder')} description={tx('Diese Mitglieder haben für das Jahr noch keinen Beitrag. Nimm raus, wer keinen bekommen soll.')}>
        <div className="space-y-4">
          {queue.length > 0 ? (
            <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground" role="status">
              {tx`Beiträge werden vorbereitet … ${total - queue.length} von ${total}`}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary/10 px-4 py-3 text-sm">
                <span className="font-medium">{tx`${entries.length} Beiträge für ${jahrText}`}</span>
                <span className="font-semibold">{formatCurrency(sum)}</span>
              </div>
              {skipped > 0 && (
                <p className="text-sm text-muted-foreground">
                  {tx`${skipped} aktive Mitglieder haben schon einen Beitrag und sind nicht dabei.`}
                </p>
              )}
              {entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tx('Keine Mitglieder in der Liste. Geh zurück und starte neu.')}</p>
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-2xl bg-card shadow-lg">
                  {entries.map(e => {
                    const mid = String(e.values.mitglied ?? '');
                    const m = membersRef.current.find(r => r.id === mid);
                    return (
                      <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{nameOf(m) || (e.labels.mitglied ?? mid)}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {fieldText(m ?? ({ fields: {} } as JourneyRecord), 'mitgliedsnummer')} · {fieldLookup(m ?? ({ fields: {} } as JourneyRecord), 'beitragsklasse')?.label ?? ''}
                          </p>
                        </div>
                        <span className="text-sm font-semibold">{formatCurrency(betragFor(mid))}</span>
                        <button
                          type="button"
                          onClick={() => flow.lists.beitraege.remove(e.id)}
                          className="inline-flex items-center gap-1 rounded text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        >
                          <IconX size={14} aria-hidden="true" />
                          {tx('Entfernen')}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextDisabled={queue.length > 0 || entries.length === 0}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[
              { key: 'summe', label: tx('Summe aller Beiträge'), value: formatCurrency(sum) },
              { key: 'status', label: tx('Status'), value: tx('Offen') },
            ]}
            whatHappensNext={tx('Für jedes Mitglied wird ein offener Beitrag angelegt. Die Zahlungen verbuchst du danach einzeln.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          facts={[
            { label: tx('Jahr'), value: jahrText },
            { label: tx('Beiträge angelegt'), value: String(entries.length) },
            { label: tx('Summe'), value: formatCurrency(sum) },
          ]}
          next={[
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen', icon: <IconCheck size={16} aria-hidden="true" /> },
            { label: tx('Noch einmal'), onClick: restart },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
