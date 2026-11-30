import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { IconAlertTriangle, IconPlus, IconCash, IconUsersGroup, IconHeartHandshake, IconCalendarEvent } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import { lookupKey, formatDate, formatCurrency } from '@/lib/formatters';
import { dateFnsLocale, tx, appLabel } from '@/i18n';
import { useClock, gruss, namen } from '@/lib/polish';
import { Button } from '@/components/ui/button';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import { HeroBanner } from '@/components/HeroBanner';
import { CalendarWidget, type CalendarEvent } from '@/components/widgets/CalendarWidget';
import { ChartWidget, type ChartRow } from '@/components/widgets/ChartWidget';
import type { EnrichedMitglieder } from '@/types/enriched';

const FLOW = {
  erzeugen: '#/intents/jahresbeitraege-erzeugen',
  verbuchen: '#/intents/zahlung-verbuchen',
  mahnen: '#/intents/beitraege-mahnen',
  anmelden: '#/intents/zu-veranstaltung-anmelden',
  schicht: '#/intents/helferschicht-planen',
  veranstaltung: '#/intents/veranstaltung-anlegen',
};

function goTo(hash: string) {
  window.location.hash = hash;
}

type Focus = 'none' | 'gemahnt' | 'warteliste';

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { beitraege, veranstaltungen, anmeldungen, helferschichten } = data;
  const clock = useClock();
  const today = format(clock, 'yyyy-MM-dd');
  const [focus, setFocus] = useState<Focus>('none');

  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'beitraege') return undefined;
      const st = lookupKey(top.record.fields.status);
      if (st !== 'offen' && st !== 'gemahnt') return undefined;
      const go = flowActionFor('beitraege', 'status', top.record.record_id, 'bezahlt');
      return go ? { label: tx('Zahlung verbuchen'), onClick: go } : undefined;
    },
  });
  const enrichedBeitraege = crud.enriched.beitraege;
  const enrichedVeranstaltungen = crud.enriched.veranstaltungen;
  const enrichedHelferschichten = crud.enriched.helferschichten;
  const enrichedMitglieder = crud.enriched.mitglieder;

  const rawBeitrag = (id: string) => beitraege.find(b => b.record_id === id);
  const rawVeranstaltung = (id: string) => veranstaltungen.find(v => v.record_id === id);
  const rawSchicht = (id: string) => helferschichten.find(s => s.record_id === id);

  // ---- Beiträge -------------------------------------------------------
  const unpaid = useMemo(
    () => enrichedBeitraege
      .filter(b => ['offen', 'gemahnt'].includes(lookupKey(b.fields.status) ?? ''))
      .sort((a, b) => (a.fields.faellig_am ?? '9999').localeCompare(b.fields.faellig_am ?? '9999')),
    [enrichedBeitraege],
  );
  const gemahnt = unpaid.filter(b => lookupKey(b.fields.status) === 'gemahnt');
  const overdueOpen = unpaid.filter(
    b => lookupKey(b.fields.status) === 'offen' && b.fields.faellig_am && b.fields.faellig_am.slice(0, 10) < today,
  );
  const unpaidSum = unpaid.reduce((s, b) => s + (b.fields.betrag ?? 0), 0);
  const beitragList = focus === 'gemahnt' ? gemahnt : unpaid;

  // ---- Veranstaltungen / Anmeldungen ----------------------------------
  const stats = useMemo(() => {
    const m = new Map<string, { persons: number; wait: number }>();
    for (const a of anmeldungen) {
      const id = (a.fields.veranstaltung ?? '').match(/([a-f0-9]{24})$/i)?.[1];
      if (!id) continue;
      const cur = m.get(id) ?? { persons: 0, wait: 0 };
      const st = lookupKey(a.fields.status);
      if (st === 'angemeldet') cur.persons += a.fields.anzahl_personen ?? 1;
      if (st === 'warteliste') cur.wait += 1;
      m.set(id, cur);
    }
    return m;
  }, [anmeldungen]);

  const upcoming = useMemo(
    () => enrichedVeranstaltungen
      .filter(v => v.fields.datum_uhrzeit && v.fields.datum_uhrzeit.slice(0, 10) >= today
        && !['abgesagt', 'durchgefuehrt'].includes(lookupKey(v.fields.status) ?? ''))
      .sort((a, b) => (a.fields.datum_uhrzeit ?? '').localeCompare(b.fields.datum_uhrzeit ?? '')),
    [enrichedVeranstaltungen, today],
  );
  const withWait = upcoming.filter(v => (stats.get(v.record_id)?.wait ?? 0) > 0);
  const eventList = focus === 'warteliste' ? withWait : upcoming;
  const waitTotal = withWait.reduce((s, v) => s + (stats.get(v.record_id)?.wait ?? 0), 0);

  // ---- Helferschichten ------------------------------------------------
  const missing = useMemo(
    () => enrichedHelferschichten
      .filter(s => s.fields.beginn && s.fields.beginn.slice(0, 10) >= today
        && (s.fields.benoetigte_helfer ?? 0) - (s.fields.helfer?.length ?? 0) > 0)
      .sort((a, b) => (a.fields.beginn ?? '').localeCompare(b.fields.beginn ?? '')),
    [enrichedHelferschichten, today],
  );
  const missingTotal = missing.reduce(
    (s, x) => s + ((x.fields.benoetigte_helfer ?? 0) - (x.fields.helfer?.length ?? 0)), 0);

  // ---- Kalender -------------------------------------------------------
  const events: CalendarEvent[] = useMemo(() => {
    const out: CalendarEvent[] = [];
    for (const v of enrichedVeranstaltungen) {
      if (!v.fields.datum_uhrzeit) continue;
      const st = lookupKey(v.fields.status);
      out.push({
        id: `veranstaltung:${v.record_id}`,
        start: v.fields.datum_uhrzeit.slice(0, 16),
        title: v.fields.titel ?? '',
        subtitle: v.fields.ort,
        tone: st === 'abgesagt' ? 'default' : st === 'ausgebucht' ? 'warning' : 'primary',
      });
    }
    for (const s of enrichedHelferschichten) {
      if (!s.fields.beginn) continue;
      const lack = (s.fields.benoetigte_helfer ?? 0) - (s.fields.helfer?.length ?? 0);
      out.push({
        id: `schicht:${s.record_id}`,
        start: s.fields.beginn.slice(0, 16),
        end: s.fields.ende?.slice(0, 16),
        title: s.fields.bezeichnung ?? '',
        subtitle: s.veranstaltungName,
        tone: lack > 0 ? 'warning' : 'success',
      });
    }
    return out;
  }, [enrichedVeranstaltungen, enrichedHelferschichten]);

  const chartRows: ChartRow<EnrichedMitglieder>[] = useMemo(
    () => enrichedMitglieder
      .filter(m => lookupKey(m.fields.status) !== 'ausgetreten')
      .map(m => ({ id: `mitglied:${m.record_id}`, data: m })),
    [enrichedMitglieder],
  );

  // ---- Header text ----------------------------------------------------
  const overdueNames = namen(overdueOpen.map(b => b.mitgliedName));
  const nextEvent = upcoming[0];
  let context: string;
  if (overdueOpen.length > 0) {
    context = tx`${overdueNames} haben überfällige Beiträge.`;
  } else if (nextEvent) {
    context = tx`Als Nächstes: ${nextEvent.fields.titel ?? ''} am ${formatDate(nextEvent.fields.datum_uhrzeit)}.`;
  } else if (missing[0]) {
    context = tx`Für ${missing[0].fields.bezeichnung ?? ''} fehlen noch Helfer.`;
  } else {
    context = tx`Alles im grünen Bereich — keine überfälligen Beiträge, keine offenen Schichten.`;
  }

  const openEvent = (id: string) => {
    const [kind, rid] = id.split(':');
    if (kind === 'veranstaltung') { const r = rawVeranstaltung(rid); if (r) crud.veranstaltungen.openDetail(r); }
    else { const r = rawSchicht(rid); if (r) crud.helferschichten.openDetail(r); }
  };

  const hero = overdueOpen.length > 0 && (
    <HeroBanner
      icon={<IconAlertTriangle size={18} />}
      action={{
        label: tx('Mahnen'),
        onClick: () => {
          const go = flowActionFor('beitraege', 'status', overdueOpen[0].record_id, 'gemahnt');
          if (go) go(); else goTo(FLOW.mahnen);
        },
      }}
    >
      <b>{overdueNames}</b> {tx`— Beitrag war fällig am ${formatDate(overdueOpen[0].fields.faellig_am)}`}
      {overdueOpen.length > 1 ? tx` (insgesamt ${countOf('beitraege', overdueOpen.length, appLabel('beitraege'))} überfällig)` : ''}.
    </HeroBanner>
  );

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground">{context}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {crud.veranstaltungen.canWrite && (
            <Button asChild size="sm">
              <a href={FLOW.veranstaltung}><IconPlus size={16} className="shrink-0" />{tx('Veranstaltung anlegen')}</a>
            </Button>
          )}
          {crud.beitraege.canWrite && (
            <>
              <Button asChild size="sm" variant="outline"><a href={FLOW.erzeugen}>{tx('Jahresbeiträge erzeugen')}</a></Button>
              <Button asChild size="sm" variant="outline"><a href={FLOW.verbuchen}>{tx('Zahlung verbuchen')}</a></Button>
              <Button asChild size="sm" variant="outline"><a href={FLOW.mahnen}>{tx('Beiträge mahnen')}</a></Button>
            </>
          )}
          <Button asChild size="sm" variant="outline"><a href={FLOW.anmelden}>{tx('Zu Veranstaltung anmelden')}</a></Button>
          {crud.helferschichten.canWrite && (
            <Button asChild size="sm" variant="outline"><a href={FLOW.schicht}>{tx('Helferschicht planen')}</a></Button>
          )}
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        hero={hero}
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Offene Beiträge')}
              value={formatCurrency(unpaidSum)}
              icon={<IconCash size={18} className="text-muted-foreground" />}
              tone="default"
            />
            <StatStripItem
              title={tx('Gemahnt')}
              value={gemahnt.length}
              icon={<IconAlertTriangle size={18} className="text-muted-foreground" />}
              tone={gemahnt.length > 0 ? 'warning' : 'default'}
              onClick={() => setFocus(f => (f === 'gemahnt' ? 'none' : 'gemahnt'))}
              active={focus === 'gemahnt'}
            />
            <StatStripItem
              title={tx('Auf der Warteliste')}
              value={waitTotal}
              icon={<IconUsersGroup size={18} className="text-muted-foreground" />}
              tone={waitTotal > 0 ? 'primary' : 'default'}
              onClick={() => setFocus(f => (f === 'warteliste' ? 'none' : 'warteliste'))}
              active={focus === 'warteliste'}
            />
            <StatStripItem
              title={tx('Fehlende Helfer')}
              value={missingTotal}
              icon={<IconHeartHandshake size={18} className="text-muted-foreground" />}
              tone={missingTotal > 0 ? 'warning' : 'default'}
            />
          </StatStrip>
        }
        primary={
          <CalendarWidget
            events={events}
            locale={dateFnsLocale()}
            onEventClick={ev => openEvent(ev.id)}
          />
        }
        aside={
          <>
            <WorkList
              title={focus === 'gemahnt' ? tx('Gemahnte Beiträge') : tx('Offene Beiträge nach Fälligkeit')}
              items={beitragList.map(b => {
                const isOverdue = !!b.fields.faellig_am && b.fields.faellig_am.slice(0, 10) < today;
                const go = flowActionFor('beitraege', 'status', b.record_id, 'bezahlt');
                return {
                  id: b.record_id,
                  title: b.mitgliedName || tx('Unbekannt'),
                  secondLine: (
                    <>
                      <span className={lookupKey(b.fields.status) === 'gemahnt' || isOverdue ? 'font-medium text-destructive' : 'font-medium text-amber-600'}>
                        {b.fields.status?.label}
                      </span>
                      <span className="text-muted-foreground"> · {formatCurrency(b.fields.betrag)} · {tx`fällig`} {formatDate(b.fields.faellig_am)}</span>
                    </>
                  ),
                  action: go ? { label: tx('Verbuchen'), onClick: go } : undefined,
                };
              })}
              onItemClick={id => { const r = rawBeitrag(id); if (r) crud.beitraege.openDetail(r); }}
              empty={{ text: tx('Keine offenen Beiträge — alles bezahlt.') }}
              max={6}
            />
            <WorkList
              title={focus === 'warteliste' ? tx('Veranstaltungen mit Warteliste') : tx('Kommende Veranstaltungen')}
              items={eventList.map(v => {
                const st = stats.get(v.record_id) ?? { persons: 0, wait: 0 };
                const full = v.fields.max_teilnehmer ? st.persons >= v.fields.max_teilnehmer : false;
                return {
                  id: v.record_id,
                  title: v.fields.titel ?? '',
                  secondLine: (
                    <>
                      <span className={full ? 'font-medium text-destructive' : 'font-medium text-emerald-600'}>
                        {v.fields.max_teilnehmer ? `${st.persons}/${v.fields.max_teilnehmer}` : st.persons}
                      </span>
                      <span className="text-muted-foreground">
                        {st.wait > 0 ? tx` · ${st.wait} auf Warteliste` : ''} · {formatDate(v.fields.datum_uhrzeit)}
                      </span>
                    </>
                  ),
                  action: { label: tx('Anmelden'), onClick: () => goTo(FLOW.anmelden) },
                };
              })}
              onItemClick={id => { const r = rawVeranstaltung(id); if (r) crud.veranstaltungen.openDetail(r); }}
              empty={{
                text: tx('Keine anstehenden Veranstaltungen.'),
                action: crud.veranstaltungen.canWrite ? { label: tx('Veranstaltung anlegen'), onClick: () => goTo(FLOW.veranstaltung) } : undefined,
              }}
              max={6}
            />
            <WorkList
              title={tx('Schichten mit fehlenden Helfern')}
              items={missing.map(s => {
                const lack = (s.fields.benoetigte_helfer ?? 0) - (s.fields.helfer?.length ?? 0);
                return {
                  id: s.record_id,
                  title: s.fields.bezeichnung ?? '',
                  secondLine: (
                    <>
                      <span className="font-medium text-amber-600">{tx`${lack} fehlen`}</span>
                      <span className="text-muted-foreground"> · {s.veranstaltungName} · {formatDate(s.fields.beginn)}</span>
                    </>
                  ),
                  action: crud.helferschichten.canWrite
                    ? { label: tx('Helfer eintragen'), onClick: () => { const r = rawSchicht(s.record_id); if (r) crud.helferschichten.openEdit(r); } }
                    : undefined,
                };
              })}
              onItemClick={id => { const r = rawSchicht(id); if (r) crud.helferschichten.openDetail(r); }}
              empty={{ text: tx('Alle kommenden Schichten sind besetzt.') }}
              max={6}
            />
            <ChartWidget<EnrichedMitglieder>
              title={tx('Mitglieder je Abteilung')}
              rows={chartRows}
              dimension={{ kind: 'category', accessor: r => r.data.abteilungName, label: tx('Abteilung') }}
              interaction={{ mode: 'drill', onSegmentClick: seg => {
                const first = enrichedMitglieder.find(m => `mitglied:${m.record_id}` === seg.rowIds[0]);
                if (first) crud.mitglieder.openDetail(first);
              } }}
            />
          </>
        }
      />
      <span className="sr-only"><IconCalendarEvent size={1} /></span>
      {crud.surfaces}
    </div>
  );
}
