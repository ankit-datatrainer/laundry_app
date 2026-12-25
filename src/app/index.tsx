import { Redirect, type Href } from 'expo-router';

import { useApp, useCurrentUser } from '@/store';

/** Launch gate: routes to the right experience for the signed-in role. */
export default function Gate() {
  const hydrated = useApp((s) => s._hydrated && s._ready);
  const user = useCurrentUser();
  if (!hydrated) return null;
  if (!user) return <Redirect href="/welcome" />;
  if (user.role === 'customer' && user.driverAccount) return <Redirect href={'/driver' as Href} />;
  return <Redirect href={user.role === 'partner' ? '/dashboard' : user.role === 'admin' ? '/admin' : '/home'} />;
}
