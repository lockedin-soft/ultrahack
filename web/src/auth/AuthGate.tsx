import { useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { accountName, beginSignIn, workspaceAuth } from './client';
import { SignIn } from './SignIn';

export type WorkspaceAccount = {
  name: string;
  accessToken: string;
  signOut: () => void;
  signingOut: boolean;
  signOutError?: string;
};

type Verification = { id: string } & (
  | { kind: 'verified'; user: User }
  | { kind: 'unavailable' }
  | { kind: 'ineligible' }
);

export function AuthGate({ children }: { children: (account: WorkspaceAccount) => ReactNode }) {
  const [runtime, setRuntime] = useState<Awaited<ReturnType<typeof workspaceAuth>>>();
  const [startupError, setStartupError] = useState(false);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const [session, setSession] = useState<Session | null>();
  const [verified, setVerified] = useState<Verification>();
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string>();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string>();
  const client = runtime?.client;
  const userId = session?.user.id;

  useEffect(() => {
    let active = true;
    workspaceAuth().then((auth) => {
      if (!active) return;
      setRuntime(auth);
      setSignInError(auth.callbackError);
    }).catch(() => {
      if (active) setStartupError(true);
    });
    return () => { active = false; };
  }, [startupAttempt]);

  useEffect(() => {
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => subscription.unsubscribe();
  }, [client]);

  useEffect(() => {
    const resetRedirect = (event: PageTransitionEvent) => {
      if (event.persisted) setSigningIn(false);
    };
    window.addEventListener('pageshow', resetRedirect);
    return () => window.removeEventListener('pageshow', resetRedirect);
  }, []);

  useEffect(() => {
    if (!client || !userId) {
      setVerified(undefined);
      return;
    }
    let active = true;
    const unavailable = () => {
      if (active) setVerified({ id: userId, kind: 'unavailable' });
    };
    client.auth.getUser().then(({ data: { user }, error }) => {
      if (!active) return;
      if (error || user?.id !== userId) return unavailable();
      if (!user.email || !user.email_confirmed_at || user.is_anonymous) {
        setVerified({ id: userId, kind: 'ineligible' });
        return;
      }
      setVerified({ id: userId, kind: 'verified', user });
    }).catch(unavailable);
    return () => { active = false; };
  }, [verificationAttempt, client, userId]);

  async function signIn() {
    if (!client) return;
    setSigningIn(true);
    setSignInError(undefined);
    try {
      await beginSignIn(client);
    } catch {
      setSignInError('Google sign-in could not start. Try again.');
      setSigningIn(false);
    }
  }

  async function signOut() {
    if (!client) return;
    setSigningOut(true);
    setSignOutError(undefined);
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch {
      setSignOutError('Sign-out failed. Try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const verification = verified?.id === userId ? verified : undefined;
  if (verification?.kind === 'verified' && session) {
    return children({ name: accountName(verification.user), accessToken: session.access_token, signOut, signingOut, signOutError });
  }
  if (startupError) {
    return <SignIn state={{
      kind: 'retry',
      error: 'Sign-in is temporarily unavailable.',
      onRetry: () => {
        setStartupError(false);
        setStartupAttempt((previous) => previous + 1);
      },
    }} />;
  }
  if (session === undefined || (userId && !verification)) {
    return <SignIn state={{ kind: 'loading', message: 'Checking your session…' }} />;
  }
  if (verification?.kind === 'unavailable') {
    return <SignIn state={{
      kind: 'retry',
      error: 'Your session could not be verified.',
      onRetry: () => {
        setVerified(undefined);
        setVerificationAttempt((previous) => previous + 1);
      },
    }} />;
  }
  return <SignIn state={{
    kind: 'google',
    onSignIn: signIn,
    opening: signingIn,
    error: signInError ?? (verification?.kind === 'ineligible'
      ? 'Sign in with a Google account that has a confirmed email address.'
      : undefined),
  }} />;
}
