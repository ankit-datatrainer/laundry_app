import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { friendlyError } from './cloud';
import { supabase } from './supabase';
import type { Address, Slot } from './types';

export type Details = { name: string; phone: string; vehicle: string; plate: string; insurance?: string; registration?: string; zip: string };
export type Applicant = {
  id: string; state: 'pending' | 'approved' | 'paused' | 'declined'; details: Details;
  email: string; online: boolean; busy: boolean;
};
export type Trip = {
  id: string; leg: 'pickup' | 'return'; fee: number; slot: Slot; laundry: string; zip: string; area: string;
  active: boolean; number: string; customer: string; contact: string; address: Address; store: string;
  phone: string; status: string; cash?: number; bags?: number; delay?: { at: number; note: string };
};
export type Earning = {
  id: string; kind: 'partner' | 'pickup' | 'return' | 'tip'; number: string; cents: number; at: number;
  reference?: string; queued?: boolean; email?: string; name?: string;
};
export type Board = {
  state: Applicant['state'] | null; details: Details; online: boolean; jobs?: Trip[];
  history: { id: string; leg: string; number: string; laundry: string; at: number }[];
  earnings: Earning[]; ledger?: Earning[]; drivers?: Applicant[]; rates?: { pickup: number; delivery: number };
};
export type Tracking = {
  state: string; leg: string; at: number; proof?: string;
  position?: { lat: number; lng: number; at: number };
};

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  if (!supabase) throw new Error('Connect to Crisply to manage trips.');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const routeAction = (action: string, data: Record<string, unknown>) =>
  rpc<void>('route_action', { p_action: action, p: data });

export const track = (id: string) => rpc<Tracking | null>('route_tracking', { p_id: id });

export function useRoutes(poll = false) {
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const result = await rpc<Board>('route_board');
      if (seq === generation.current) {
        setBoard(result);
        setError('');
      }
    } catch (e) {
      if (seq === generation.current) setError(friendlyError(e));
    }
  }, []);
  useFocusEffect(useCallback(() => {
    void reload();
    const timer = poll ? setInterval(() => { if (AppState.currentState === 'active') void reload(); }, 15000) : undefined;
    return () => { generation.current++; clearInterval(timer); };
  }, [reload, poll]));
  const run = async (action: string, data: Record<string, unknown> = {}) => {
    if (busy) return false;
    setBusy(true);
    try {
      await routeAction(action, data);
      await reload();
      return true;
    } catch (e) {
      await reload();
      setError(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { board, error, busy, reload, run };
}
export type Routes = ReturnType<typeof useRoutes>;
