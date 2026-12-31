import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";

export type Auth = {
  loading: boolean; // true until we know whether someone is signed in
  user: User | null;
  signInWithGoogle: () => Promise<string | null>; // fallback redirect; returns an error message, or null
  // Google's button gave us an ID token; Supabase checks it. Error message, or null.
  signInWithGoogleToken: (idToken: string, nonce: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  signOutHere: () => Promise<void>; // this browser only: other devices stay signed in
};

export const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside <AuthProvider>");
  return auth;
}
