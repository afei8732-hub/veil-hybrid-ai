/**
 * samples.ts — three realistic scratchpad texts used by the sample buttons.
 * All fictional. They exist so a judge can see the gate fire in one click.
 */
export interface Sample {
  id: 'clinic' | 'client' | 'notes';
  label: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: 'clinic',
    label: 'Clinic follow-up',
    text: `Follow-up after Tuesday's appointment

Mr. Wei Zhang came in on Tuesday complaining of persistent migraines. Blood pressure was 148/92, so we started amlodipine 5mg once daily and asked him to keep a headache diary for two weeks. He works night shifts at the depot on 12 Harbour Road, which makes sleep hygiene the main lever.

He asked us to send the lab requisition to his personal address instead of the employer clinic. Reach him on +86 138 1234 5678 or wei.zhang@example.com. If the results are not back by Friday, call his daughter instead of him; she coordinates his care.

Billing note: the previous invoice was paid in full, nothing to chase.`,
  },
  {
    id: 'client',
    label: 'Client escalation',
    text: `Hi team,

Following up on the Meridian account. Their finance lead, Daniel Okafor, says the March invoice still has not been settled and is threatening to pause the rollout until we reconcile it. His address is daniel.okafor@meridian.example and his direct line is +44 20 7946 0958.

They wired EUR 18,450 to the old account (IBAN DE89 3704 0044 0532 0130 00), which we closed in February. Please confirm with our bank that the transfer bounced and send a corrected remittance slip by Thursday. If the funds never arrive, escalate to Marta in Legal and copy me.

Also: section 7.3 of the contract mentions "commercially reasonable efforts" and nobody on their side understands what that means in practice. I need a short plain-English note I can paste into the reply.`,
  },
  {
    id: 'notes',
    label: 'Team notes',
    text: `Weekly product sync — notes

We reviewed the onboarding funnel. Activation dropped from 41% to 37% after the pricing page change, and almost all of the drop is on mobile. The working hypothesis is that the comparison table pushes the primary button below the fold on small screens.

Decisions:
- Roll the pricing page back on mobile only, ship by Thursday.
- Run an A/B test on the trial button copy for two weeks.
- Instrumentation fix goes to the growth team; the current event fires twice on retry.
- Legal wants the data-retention wording reviewed before the next release.

Open question: do we gate the API preview behind a waitlist, or open it to all workspaces? Revenue ops thinks a waitlist protects support capacity; engineering thinks it kills momentum. We decide at the next sync with numbers from the beta cohort.

The design team also asked for a copy pass on the empty states, low priority, next sprint.`,
  },
];
