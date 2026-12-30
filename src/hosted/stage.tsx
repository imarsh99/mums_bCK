// For looking at the signed-in screens without a real login. Only the preview build can
// reach this, by adding ?stage=name to its address. Everything it shows is invented.

import { StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { FakeRecord, FakeService } from './fake';
import { Hosted } from './Hosted';
import type { SessionUser } from './service';

export const STAGES = ['signin', 'notlinked', 'cannot', 'ready', 'unsent', 'refused'] as const;
export type StageName = (typeof STAGES)[number];

const MEMBER: SessionUser = { id: 'stage-member', email: 'someone@example.org' };
const OUTSIDER: SessionUser = { id: 'stage-outsider', email: 'someone.else@example.org' };

function record(): FakeRecord {
  const rec = new FakeRecord({
    household: {
      appName: 'Example Diary',
      timeZone: 'Australia/Perth',
      people: [
        { id: 'a', label: 'Alex' },
        { id: 'b', label: 'Sam' },
      ],
      helper: 'Jo',
    },
    logins: [
      { id: MEMBER.id, email: MEMBER.email, password: '', member: true },
      { id: OUTSIDER.id, email: OUTSIDER.email, password: '', member: false },
    ],
    library: {
      groups: ['Start Here'],
      articles: [
        {
          slug: 'an-example',
          title: 'An Example Page',
          group: 'Start Here',
          order: 1,
          pinned: true,
          urgent: false,
          updated: '2026-12-30',
          summary: 'An invented page, to show how the library looks.',
          points: ['Summaries come first.', 'The detail sits behind one button.'],
          detail: 'Nothing here is real.',
          sources: [],
        },
      ],
    },
  });
  rec.put({ table: 'medicines', id: 'slow', row: { id: 'slow', name: 'Slow Release Example', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, order: 1 } });
  rec.put({ table: 'medicines', id: 'quick', row: { id: 'quick', name: 'When Needed Example', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, order: 2 } });
  const hour = 3_600_000;
  const now = Date.now();
  rec.put({ table: 'events', id: 'e1', row: { id: 'e1', type: 'dose', medId: 'slow', at: new Date(now - 5 * hour).toISOString(), by: 'a' } });
  rec.put({ table: 'events', id: 'e2', row: { id: 'e2', type: 'pain', score: 6, at: new Date(now - 3 * hour).toISOString(), by: 'a' } });
  rec.put({ table: 'events', id: 'e3', row: { id: 'e3', type: 'dose', medId: 'quick', at: new Date(now - 3 * hour + 5 * 60_000).toISOString(), by: 'a' } });
  rec.put({ table: 'events', id: 'e4', row: { id: 'e4', type: 'relief', kind: 'working', at: new Date(now - 2 * hour).toISOString(), by: 'a' } });
  rec.put({ table: 'appointments', id: 'ap', row: { id: 'ap', title: 'A Specialist', when: 'Next month', note: '' } });
  return rec;
}

export function startStage(root: Root, name: StageName): void {
  const rec = record();
  let service: FakeService;
  switch (name) {
    case 'signin':
      service = new FakeService(rec);
      break;
    case 'notlinked':
      service = new FakeService(rec, OUTSIDER);
      break;
    case 'cannot':
      rec.online = false;
      service = new FakeService(rec, MEMBER);
      break;
    case 'ready':
      service = new FakeService(rec, MEMBER);
      break;
    case 'unsent':
      // Opens, then the connection drops: whatever is logged next waits on the device.
      service = new FakeService(rec, MEMBER);
      window.setTimeout(() => {
        rec.online = false;
      }, 1_500);
      break;
    case 'refused':
      service = new FakeService(rec, MEMBER);
      rec.refuse = (change) => (change.table === 'events' && change.row?.type === 'note' ? 'the record said no' : null);
      break;
  }
  root.render(
    <StrictMode>
      <Hosted service={service} storage={null} />
    </StrictMode>,
  );
}
