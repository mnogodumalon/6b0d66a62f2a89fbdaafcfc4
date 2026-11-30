/**
 * Beiträge mahnen — 2-Schritt-Wizard für den Kassenwart.
 * Steps: 1) Überfällige offene Beiträge ansehen & auswählen → 2) Prüfen & als gemahnt markieren.
 * Reads: beitraege (mitglied, jahr, betrag, faellig_am, status). Writes: beitraege.status = gemahnt (update).
 * Composes: IntentWizardShell, EntitySelectStep, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldLookup, fieldNumber, fieldText, todayIso } from '@/lib/journey';
import { useBeitraegeMahnenFlow } from '@/lib/journey/flows/BeitraegeMahnen';
import { tx } from '@/i18n';

function dateLabel(iso: string | null): string {
  if (!iso) return '—';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy');
  } catch {
    return iso;
  }
}

export default function BeitraegeMahnenPage() {
  const [step, setStep] = useState(1);
  const today = todayIso();

  const flow = useBeitraegeMahnenFlow({
    steps: { beitraege: 1 },
    // only open fees whose due date has passed
    where: {
      beitraege: r => {
        const due = fieldDate(r, 'faellig_am');
        return fieldLookup(r, 'status')?.key === 'offen' && !!due && due < today;
      },
    },
    items: {
      beitraege: (r, ctx) => {
        const betrag = fieldNumber(r, 'betrag');
        const jahr = fieldNumber(r, 'jahr');
        return {
          id: r.id,
          title: ctx.ref('mitglied') ?? tx('Unbekanntes Mitglied'),
          subtitle: tx`Beitrag ${jahr ?? '?'} · ${betrag !== null ? betrag.toFixed(2).replace('.', ',') : '?'} € · fällig seit ${dateLabel(fieldDate(r, 'faellig_am'))}`,
          status: (() => {
            const s = fieldLookup(r, 'status');
            return s ? { key: s.key, label: s.label } : undefined;
          })(),
        };
      },
    },
  });

  const overdue = flow.picks.beitraege.records.length;

  return (
    <IntentWizardShell
      title={tx('Beiträge mahnen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Überfällige offene Beiträge auswählen und als gemahnt markieren.'),
        needs: [tx('Die Liste der offenen Beiträge')],
      }}
    >
      <WizardStep
        label={tx('Beitrag wählen')}
        description={
          overdue > 0
            ? tx`${overdue} überfällige offene Beiträge — wähle den, den du mahnen willst.`
            : tx('Hier erscheinen alle offenen Beiträge, deren Fälligkeit überschritten ist.')
        }
      >
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          avatar="initials"
          searchPlaceholder={tx('Mitglied suchen …')}
          emptyText={tx('Keine überfälligen offenen Beiträge — alles pünktlich.')}
        />
      </WizardStep>

      <WizardStep label={tx('Mahnen')} description={tx('Prüfe die Auswahl und markiere den Beitrag als gemahnt.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Gemahnt') }]}
            whatHappensNext={tx('Der Beitrag bekommt den Status „gemahnt“. Du kannst das danach zurücknehmen.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          restartLabel={tx('Weiteren Beitrag mahnen')}
          actions={{ copy: false, print: false }}
          next={[
            { label: tx('Weiteren Beitrag mahnen') , onClick: () => { flow.reset(); setStep(1); } },
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
