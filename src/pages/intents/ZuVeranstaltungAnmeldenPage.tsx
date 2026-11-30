/**
 * Zu Veranstaltung anmelden — 4-Schritt-Wizard.
 * Steps: 1) Offene Veranstaltung wählen → 2) Mitglied wählen → 3) Personenzahl & Bemerkung → 4) Prüfen & anmelden (bei voller Veranstaltung Warteliste).
 * Reads: veranstaltungen, mitglieder, anmeldungen (Belegung). Writes: anmeldungen (via useZuVeranstaltungAnmeldenFlow).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, BudgetTracker, StepNav, SummaryStep, SuccessStep.
 */
import { useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { BudgetTracker } from '@/components/blocks/BudgetTracker';
import { fieldText, fieldNumber, fieldDate, fieldLookup, refFilter, combineFilters, useLiveList } from '@/lib/journey';
import { useZuVeranstaltungAnmeldenFlow } from '@/lib/journey/flows/ZuVeranstaltungAnmelden';
import { tx } from '@/i18n';

function statusFor(max: number | null, taken: number, persons: number): 'warteliste' | 'angemeldet' {
  return max != null && taken + persons > max ? 'warteliste' : 'angemeldet';
}

function datumText(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function ZuVeranstaltungAnmeldenPage() {
  const [step, setStep] = useState(1);
  // Belegung der gewählten Veranstaltung — die Regel in compute liest sie über diese Ref.
  const occupancy = useRef<{ max: number | null; taken: number }>({ max: null, taken: 0 });

  const flow = useZuVeranstaltungAnmeldenFlow({
    steps: { veranstaltung: 1, mitglied: 2, anzahl_personen: 3, bemerkung: 3 },
    items: {
      veranstaltung: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [datumText(fieldDate(r, 'datum_uhrzeit')), fieldText(r, 'ort')].filter(Boolean).join(' · '),
      }),
      mitglied: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'mitgliedsnummer'),
      }),
    },
    initial: { anzahl_personen: 1 },
    compute: {
      status: forms => statusFor(
        occupancy.current.max,
        occupancy.current.taken,
        Number(forms.anmeldungen.get('anzahl_personen')) || 0,
      ),
    },
  });

  const form = flow.forms.anmeldungen;
  const veranstaltungId = (form.get('veranstaltung') as string | null) || null;
  const veranstaltung = veranstaltungId ? flow.picks.veranstaltung.recordOf(veranstaltungId) : undefined;
  const maxTeilnehmer = veranstaltung ? fieldNumber(veranstaltung, 'max_teilnehmer') : null;

  const belegt = useLiveList(flow.port, 'anmeldungen', {
    intervalMs: 0,
    enabled: Boolean(veranstaltungId),
    list: veranstaltungId
      ? { filter: combineFilters(refFilter('veranstaltung', veranstaltungId), tx('r.v_status == \'angemeldet\'')), limit: 500 }
      : undefined,
  });
  const taken = veranstaltungId
    ? belegt.records
        .filter(r => fieldLookup(r, 'status')?.key === 'angemeldet')
        .reduce((sum, r) => sum + (fieldNumber(r, 'anzahl_personen') ?? 0), 0)
    : 0;
  occupancy.current = { max: maxTeilnehmer, taken };

  const persons = Number(form.get('anzahl_personen')) || 0;
  const expected = statusFor(maxTeilnehmer, taken, persons);
  const freePlaces = maxTeilnehmer != null ? Math.max(maxTeilnehmer - taken, 0) : null;

  return (
    <IntentWizardShell
      title={tx('Zu Veranstaltung anmelden')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Ein Mitglied für eine offene Veranstaltung anmelden.'),
        needs: [tx('Veranstaltung'), tx('Mitgliedsname oder -nummer'), tx('Anzahl Personen')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Für welche offene Veranstaltung soll die Anmeldung gelten?')}>
        <EntitySelectStep
          {...flow.picks.veranstaltung.select}
          {...flow.pick('veranstaltung')}
          searchPlaceholder={tx('Titel oder Ort …')}
          emptyText={tx('Zurzeit ist keine Veranstaltung für Anmeldungen offen.')}
        />
      </WizardStep>

      <WizardStep label={tx('Mitglied')} description={tx('Wer wird angemeldet?')}>
        <EntitySelectStep
          {...flow.picks.mitglied.select}
          {...flow.pick('mitglied')}
          searchPlaceholder={tx('Name oder Mitgliedsnummer …')}
        />
      </WizardStep>

      <WizardStep label={tx('Personen')} description={tx('Wie viele Personen kommen? Eine Bemerkung ist optional.')} needs={['veranstaltung']}>
        <div className="space-y-4">
          {maxTeilnehmer != null && (
            <BudgetTracker
              format="count"
              unit={tx('Plätze')}
              budget={maxTeilnehmer}
              booked={taken}
              label={tx('Belegung der Veranstaltung')}
            />
          )}
          <Bound form={form} name="anzahl_personen" />
          <Bound form={form} name="bemerkung" rows={3} />
          {maxTeilnehmer != null && expected === 'warteliste' && persons > 0 && (
            <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm text-amber-800">
              {freePlaces === 0
                ? tx('Die Veranstaltung ist voll — die Anmeldung kommt auf die Warteliste.')
                : tx`Nur noch ${freePlaces ?? 0} Plätze frei — die Anmeldung kommt auf die Warteliste.`}
            </p>
          )}
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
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
              {
                key: 'status',
                label: tx('Status der Anmeldung'),
                value: expected === 'warteliste' ? tx('Warteliste') : tx('Angemeldet'),
              },
            ]}
            whatHappensNext={tx('Ist die Veranstaltung voll, kommt die Anmeldung automatisch auf die Warteliste.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Weitere Anmeldung'), onClick: () => flow.reset() },
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
