import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDate, fmtDateTime, rangeIso, statusLabel, timeAgo } from '../admin';

describe('statusLabel', () => {
  it('title-cases snake_case statuses', () => {
    assert.equal(statusLabel('station_assigned'), 'Station Assigned');
    assert.equal(statusLabel('received'), 'Received');
    assert.equal(statusLabel('on_scene'), 'On Scene');
  });
});

describe('date formatting', () => {
  it('renders an em dash for missing/invalid values', () => {
    assert.equal(fmtDateTime(null), '—');
    assert.equal(fmtDateTime(undefined), '—');
    assert.equal(fmtDateTime('not-a-date'), '—');
    assert.equal(fmtDate(''), '—');
  });

  it('formats valid dates', () => {
    assert.match(fmtDateTime('2026-12-15T08:30:00Z'), /Dec 15/);
    assert.match(fmtDate('2026-12-15T08:30:00Z'), /Dec 15, 2026/);
  });
});

describe('timeAgo', () => {
  it('buckets recent timestamps', () => {
    const now = Date.now();
    assert.equal(timeAgo(new Date(now - 10_000).toISOString()), 'just now');
    assert.equal(timeAgo(new Date(now - 5 * 60_000).toISOString()), '5 min ago');
    assert.equal(timeAgo(new Date(now - 3 * 3_600_000).toISOString()), '3 h ago');
    assert.equal(timeAgo(new Date(now - 2 * 86_400_000).toISOString()), '2 d ago');
    assert.equal(timeAgo(null), '—');
  });
});

describe('rangeIso', () => {
  it('builds a [start-of-day, next-day) window spanning days+1 days', () => {
    const end = new Date(2026, 11, 15, 14, 30); // local time
    const { from, to } = rangeIso(7, end);
    const diffMs = new Date(to).getTime() - new Date(from).getTime();
    assert.equal(diffMs, 8 * 86_400_000);
    const f = new Date(from);
    assert.equal(f.getHours(), 0);
    assert.equal(f.getMinutes(), 0);
    assert.equal(f.getDate(), 8);
    const t = new Date(to);
    assert.equal(t.getDate(), 16);
    assert.equal(t.getHours(), 0);
  });
});
