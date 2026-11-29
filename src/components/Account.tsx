'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/assistant';
import { sync, type SyncStatus } from '@/lib/sync';
import { SignIn, useSession } from './HybridAuth';

const time = (at: number): string => new Date(at).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });

/** Header account button: sign in with the HybridLog account to sync the app across devices. */
export function Account() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SyncStatus>({ state: 'off' });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => sync.subscribe(setStatus), []);
  useEffect(() => {
    if (session) sync.start(session.user.id);
    else if (session === null) sync.stop();
  }, [session]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const email = session?.user.email ?? '';
  const dot = status.state === 'error' ? 'bg-red-500' : status.state === 'syncing' ? 'bg-amber-400' : status.state === 'ok' ? 'bg-brand-500' : 'bg-stone-300';
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50">
        {session ? (
          <>
            <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-100 text-xs font-bold uppercase text-brand-800">{email.charAt(0) || '?'}</span>
            <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
            <span className="sr-only">Účet a synchronizácia</span>
          </>
        ) : session === null ? 'Prihlásiť' : '…'}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-72 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm shadow-lg">
          {session ? (
            <>
              <div>
                <p className="font-semibold">{email}</p>
                <p className="text-xs text-stone-500">Účet HybridLog</p>
              </div>
              <p className={`text-xs ${status.state === 'error' ? 'text-red-700' : 'text-stone-600'}`} role="status">
                {status.state === 'ok' ? `Synchronizované o ${time(status.at)}. Plán, nastavenia, recepty a Chladnička sú rovnaké na všetkých zariadeniach.`
                  : status.state === 'syncing' ? 'Synchronizujem…'
                  : status.state === 'error' ? `Synchronizácia zlyhala: ${status.message}`
                  : 'Synchronizácia je vypnutá.'}
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost flex-1 !py-1.5" onClick={() => void sync.pull()}>Synchronizovať</button>
                <button type="button" className="btn btn-ghost flex-1 !py-1.5" onClick={() => { sync.stop(); void supabase().auth.signOut(); }}>Odhlásiť</button>
              </div>
              <p className="text-[11px] text-stone-500">Po odhlásení ostanú údaje v tomto prehliadači, len sa prestanú synchronizovať.</p>
            </>
          ) : (
            <div className="text-xs">
              <SignIn note="Prihláste sa účtom z HybridLogu. Plán, nastavenia, obľúbené a vyradené recepty aj Chladnička sa potom zosynchronizujú na všetkých vašich zariadeniach." />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
