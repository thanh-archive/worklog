import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";

export type Auth = {
  loading: boolean; // true until we know whether someone is signed in
  user: User | null;
  signInWithGoogle: () => Promise<string | null>; // returns an error message, or null
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside <AuthProvider>");
  return auth;
}
