import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

import { storageKey } from '@/lib/storage-key';

const returnRouteKey = storageKey('axiom.auth.return-route');
const callbackParams = ['code', 'error', 'error_code', 'error_description'];

type WorkspaceAuth = { client: SupabaseClient; callbackError?: string };
let initialization: Promise<WorkspaceAuth> | undefined;

export function workspaceAuth() {
  initialization ??= initialize().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

async function initialize(): Promise<WorkspaceAuth> {
  const response = await fetch(`${import.meta.env.BASE_URL}api/auth/config`, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error('Workspace sign-in is unavailable.');
  const { url, publishableKey } = await response.json();
  const client = createClient(url, publishableKey, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      ...(import.meta.env.BASE_URL !== '/' && { storageKey: storageKey(`sb-${new URL(url).hostname}-auth-token`) }),
    },
  });

  const page = new URL(window.location.href);
  const code = page.searchParams.get('code');
  const fragment = new URLSearchParams(page.hash.slice(1));
  const providerError = ['error', 'error_code', 'error_description'].some(
    (key) => page.searchParams.has(key) || fragment.has(key),
  );
  if (!code && !providerError) return { client };

  const returnRoute = sessionStorage.getItem(returnRouteKey);
  sessionStorage.removeItem(returnRouteKey);
  for (const key of callbackParams) page.searchParams.delete(key);
  if (!page.hash.startsWith('#/')) page.hash = returnRoute?.startsWith('#/') ? returnRoute : '';
  window.history.replaceState(window.history.state, '', page);

  if (code && !providerError) {
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return { client };
  }
  return { client, callbackError: 'Google sign-in expired or was canceled. Try again.' };
}

export async function beginSignIn(client: SupabaseClient) {
  const { origin, pathname, hash } = window.location;
  sessionStorage.setItem(returnRouteKey, hash);
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}${pathname}`, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw new Error('Google sign-in is unavailable.');
  window.location.assign(data.url);
}

export function accountName(user: User) {
  const { full_name: name } = user.user_metadata;
  return typeof name === 'string' && name.trim() ? name.trim() : user.email ?? 'Account';
}
