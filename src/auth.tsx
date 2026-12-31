import { useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { AuthContext, type Auth } from "./useAuth";

// Knows who is signed in. Supabase keeps the session in the browser, so a
// refresh stays signed in; onAuthStateChange tells us about sign-in/out.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const auth: Auth = {
    loading,
    user,
    // Fallback when Google's button can't load: leaves for Google's page
    // (via Supabase), then comes back to this site signed in.
    async signInWithGoogle() {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      return error?.message ?? null;
    },
    // Google's own button (src/lib/googleSignIn.ts) handed us an ID token.
    async signInWithGoogleToken(idToken: string, nonce: string) {
      const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: idToken, nonce });
      return error?.message ?? null;
    },
    async signOut() {
      await supabase.auth.signOut();
    },
    async signOutHere() {
      await supabase.auth.signOut({ scope: "local" });
    },
  };

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}
