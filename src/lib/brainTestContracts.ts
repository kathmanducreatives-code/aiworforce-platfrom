// D1 contracts are deployed to Brain TEST only. The project ID alone cannot select a backend.
export const brainTestContracts = import.meta.env.DEV &&
  import.meta.env.VITE_SUPABASE_URL === 'https://' + import.meta.env.VITE_SUPABASE_PROJECT_ID + '.supabase.co' &&
  import.meta.env.VITE_SUPABASE_PROJECT_ID === 'jekgwafobrzamoupehnn';
