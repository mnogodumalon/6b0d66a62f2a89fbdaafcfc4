/**
 * Zahlung verbuchen — 3-Schritt-Wizard.
 * Steps: 1) Offenen oder gemahnten Beitrag wählen → 2) Zahlungsdatum und Zahlungsart eingeben → 3) Prüfen & als bezahlt buchen.
 * Reads: beitraege (mitglied, jahr, betrag, faellig_am, status). Writes: beitraege (update: status=bezahlt, bezahlt_am, zahlungsart).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldLookup, fieldNumber, todayIso } from '@/lib/journey';
import { useZahlungVerbuchenFlow } from '@/lib/journey/flows/ZahlungVerbuchen';
import { tx } from '@/i18n';

function dayText(iso: string | null): string {
  if (!iso) return '—';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy');
  } catch {
    return iso;
  }
}

function euro(n: number | null): string {
  if (n == null) return '—';
  return `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export default function ZahlungVerbuchenPage() {
  const [step, setStep] = useState(1);
  const flow = useZahlungVerbuchenFlow({
    steps: { beitraege: 1, bezahlt_am: 2, zahlungsart: 2 },
    initial: { bezahlt_am: todayIso() },
    items: {
      beitraege: (r, ctx) => ({
        id: r.id,
        title: ctx.ref('mitglied') ?? tx('Ohne Mitglied'),
        subtitle: tx`${fieldNumber(r, 'jahr') ?? '?'} · ${euro(fieldNumber(r, 'betrag'))} · fällig ${dayText(fieldDate(r, 'faellig_am'))}`,
        status: fieldLookup(r, 'status') ?? undefined,
      }),
    },
    where: {
      beitraege: r => {
        const key = fieldLookup(r, 'status')?.key;
        return key === 'offen' || key === 'gemahnt';
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Zahlung verbuchen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Eine eingegangene Beitragszahlung als bezahlt buchen.'),
        needs: [tx('Mitglied und Jahr des Beitrags'), tx('Zahlungsdatum und Zahlungsart')],
      }}
    >
      <WizardStep label={tx('Beitrag')} description={tx('Welcher offene oder gemahnte Beitrag wurde bezahlt?')}>
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          searchPlaceholder={tx('Beitrag suchen …')}
          emptyText={tx('Es gibt keinen offenen oder gemahnten Beitrag.')}
        />
      </WizardStep>

      <WizardStep label={tx('Zahlung')} description={tx('Wann und wie wurde bezahlt?')}>
        <div className="space-y-4">
          <Bound form={flow.forms.beitraege} name="bezahlt_am" />
          <Bound form={flow.forms.beitraege} name="zahlungsart" />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'neuer_status', label: tx('Neuer Status'), value: tx('Bezahlt') }]}
            whatHappensNext={tx('Der Beitrag steht danach als bezahlt in der Beitragsliste.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          next={[
            { label: tx('Beiträge mahnen'), href: '#/intents/beitraege-mahnen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
          whatHappensNext={tx('Zahlung zurücknehmen setzt den Beitrag wieder auf offen.')}
        />
      )}
    </IntentWizardShell>
  );
}
