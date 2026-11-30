import { test as base, expect, type TestInfo } from '@playwright/test';
import { formatFindings, type Contract, type Verification } from './check';
import { PROFILES, parseProfileName, type ProfileName } from './sim/profiles';
import { startSim } from './sim/server';

/**
 * Worker scoped simulator fixtures. Each one starts a local simulator on a random free port the first
 * time a test asks for it and closes it when the worker ends, so other projects never start one.
 *
 *  - sim:                 the profile chosen by SIM_PROFILE (good by default)
 *  - goodSim, brokenSim:  fixed profiles, used by the detection spec so it never depends on SIM_PROFILE
 */

export interface SimHandle {
  url: string;
  profile: ProfileName;
}

type WorkerFixtures = { sim: SimHandle; goodSim: SimHandle; brokenSim: SimHandle };

function simFixture(pick: () => ProfileName): [(args: object, use: (handle: SimHandle) => Promise<void>) => Promise<void>, { scope: 'worker' }] {
  return [
    async ({}, use) => {
      const profile = pick();
      const sim = await startSim(PROFILES[profile]);
      try {
        await use({ url: sim.url, profile });
      } finally {
        await sim.close();
      }
    },
    { scope: 'worker' },
  ];
}

export const test = base.extend<{}, WorkerFixtures>({
  sim: simFixture(() => parseProfileName(process.env.SIM_PROFILE)),
  goodSim: simFixture(() => 'good'),
  brokenSim: simFixture(() => 'broken'),
});

export { expect };

/** Attaches the evidence for one verification. Call before asserting so failures keep their evidence. */
export async function attachEvidence(testInfo: TestInfo, profile: ProfileName, contract: Contract, v: Verification) {
  const { search } = v;
  const evidence = {
    label: 'SIMULATED: local simulator only, no real PMS, channel manager or OTA was contacted',
    configurationProfile: profile,
    property: contract.property,
    request: { checkIn: search.checkIn, checkOut: search.checkOut, adults: search.adults },
    expectedAvailabilityAndPricing: search.expected,
    actualGuestFacingAvailabilityAndPricing: v.otaOffers,
    configurationDiscrepanciesDetected: v.findings,
    requestsAndResponses: v.exchanges,
  };
  const summary = [
    'SIMULATED availability check',
    `Configuration profile: ${profile}`,
    `Requested: ${search.checkIn} to ${search.checkOut}, ${search.adults} adults`,
    '',
    formatFindings(v.findings),
  ].join('\n');
  await testInfo.attach('summary.txt', { body: summary, contentType: 'text/plain' });
  await testInfo.attach('evidence.json', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
}
