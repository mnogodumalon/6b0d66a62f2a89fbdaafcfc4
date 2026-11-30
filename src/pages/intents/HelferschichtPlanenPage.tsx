/**
 * Helferschicht planen — 3-Schritt-Wizard mit Prüfen.
 * Steps: 1) Veranstaltung wählen → 2) Schichten erfassen (Bezeichnung, Beginn, Ende, Bedarf) → 3) Helfer aus den Mitgliedern eintragen → 4) Prüfen & anlegen.
 * Reads: veranstaltungen, mitglieder. Writes: helferschichten (eine Schicht je Eintrag).
 * Composes: IntentWizardShell, EntitySelectStep, ListEntries, Bound, Field, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { ListEntries } from '@/components/blocks/ListEntries';
import { Bound } from '@/components/blocks/Bound';
import { Field } from '@/components/blocks/Field';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldDate, fieldLookup } from '@/lib/journey';
import { useHelferschichtPlanenFlow } from '@/lib/journey/flows/HelferschichtPlanen';
import { tx } from '@/i18n';

function shortDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function HelferschichtPlanenPage() {
  const [step, setStep] = useState(1);
  const flow = useHelferschichtPlanenFlow({
    steps: {
      veranstaltung: 1,
      bezeichnung: 2,
      beginn: 2,
      ende: 2,
      benoetigte_helfer: 2,
      bemerkung: 2,
      helfer: 3,
    },
    items: {
      veranstaltung: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [shortDate(fieldDate(r, 'datum_uhrzeit')), fieldLookup(r, 'status')?.label]
          .filter(Boolean)
          .join(' · '),
      }),
      helfer: (r, ctx) => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: ctx.ref('abteilung'),
      }),
    },
  });

  const form = flow.forms.helferschichten;

  return (
    <IntentWizardShell
      title={tx('Helferschicht planen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Plane für eine Veranstaltung mehrere Helferschichten samt Bedarf und Helfern.'),
        needs: [tx('Die Veranstaltung'), tx('Zeiten und Bedarf je Schicht'), tx('Die Helfer aus den Mitgliedern')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Für welche Veranstaltung planst du die Schichten?')}>
        <EntitySelectStep
          {...flow.picks.veranstaltung.select}
          {...flow.pick('veranstaltung')}
          searchPlaceholder={tx('Titel der Veranstaltung …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Schichten')}
        description={tx('Erfasse jede Schicht mit Bezeichnung, Beginn, Ende und den benötigten Helfern.')}
        needs={['veranstaltung']}
      >
        <ListEntries list={flow.lists.helferschichten}>
          <Bound form={form} name="bezeichnung" />
          <Bound form={form} name="beginn" />
          <Bound form={form} name="ende" />
          <Bound form={form} name="benoetigte_helfer" />
          <Bound form={form} name="bemerkung" rows={2} />
        </ListEntries>
        <StepNav
          onBack={() => setStep(1)}
          onNext={() => flow.validateStep(2)}
          nextStepLabel={tx('Helfer')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Helfer')}
        description={tx('Trage die Helfer aus den Mitgliedern ein.')}
        needs={['veranstaltung']}
      >
        <Field form={form} name="helfer">
          <EntitySelectStep
            {...flow.picks.helfer.select}
            {...flow.pickMany('helfer')}
            avatar="initials"
            searchPlaceholder={tx('Name des Mitglieds …')}
          />
        </Field>
        <StepNav
          onBack={() => setStep(2)}
          onNext={() => flow.validateStep(3)}
          nextStepLabel={tx('Prüfen')}
        />
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            whatHappensNext={tx('Für jede erfasste Schicht wird eine Helferschicht angelegt.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
          whatHappensNext={tx('Die Schichten stehen jetzt bei der Veranstaltung bereit.')}
        />
      )}
    </IntentWizardShell>
  );
}
