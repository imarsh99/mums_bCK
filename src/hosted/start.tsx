// Starts the hosted app: finds where the family's record is kept and hands over to Hosted.

import { StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { Hosted } from './Hosted';
import { NotSetUp } from './screens';
import { SupabaseService } from './supabase';

export function startHosted(root: Root, storage: Storage | null): void {
  const url: unknown = import.meta.env.VITE_SUPABASE_URL;
  const key: unknown = import.meta.env.VITE_SUPABASE_KEY;
  if (typeof url !== 'string' || typeof key !== 'string' || !url || !key) {
    root.render(<NotSetUp />);
    return;
  }
  const service = new SupabaseService(url, key, storage);
  root.render(
    <StrictMode>
      <Hosted service={service} storage={storage} />
    </StrictMode>,
  );
}
