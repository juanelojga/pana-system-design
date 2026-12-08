import { describe, expect, it, vi } from 'vitest';
import { NotesStore } from './notes.svelte';
import type { Api } from './api';

const fakeApi = (listNotes: Api['listNotes']): Api => ({
  trickId: 'com.test',
  listNotes,
  removeNote: vi.fn().mockResolvedValue({ ok: true }),
});

describe('NotesStore', () => {
  it('loads, then shows items', async () => {
    const store = new NotesStore(fakeApi(async () => [{ id: 1, text: 'a' }]));
    expect(store.status).toBe('loading');
    await store.refresh();
    expect(store.status).toBe('ready');
    expect(store.items).toEqual([{ id: 1, text: 'a' }]);
  });

  it('shows an error when nothing could be loaded', async () => {
    const store = new NotesStore(
      fakeApi(async () => {
        throw new Error('x');
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await store.refresh();
    expect(store.status).toBe('error');
  });

  it('keeps the data and marks it stale when a refresh fails', async () => {
    let fail = false;
    const store = new NotesStore(
      fakeApi(async () => {
        if (fail) throw new Error('x');
        return [{ id: 1, text: 'a' }];
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await store.refresh();
    fail = true;
    await store.refresh();
    expect(store.status).toBe('ready');
    expect(store.stale).toBe(true);
    expect(store.items).toHaveLength(1);
  });

  it('runs one load at a time and one more after it', async () => {
    const listNotes = vi.fn(async () => []);
    const store = new NotesStore(fakeApi(listNotes));
    const first = store.refresh();
    store.refresh();
    store.refresh();
    await first;
    await store.refresh();
    expect(listNotes.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('refreshes on mano-trick-data-changed for this trick only', async () => {
    const listNotes = vi.fn(async () => []);
    const store = new NotesStore(fakeApi(listNotes));
    const stop = store.watch();
    const send = (trick_id: string) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'mano-trick-data-changed', trick_id },
          source: window,
        }),
      );
    send('com.other');
    send('com.test');
    await vi.waitFor(() => expect(listNotes).toHaveBeenCalledTimes(1));
    stop();
  });
});
