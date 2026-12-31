import { useState } from "react";
import { Outlet, useNavigate } from "react-router";
import { continuedAsGuest, signedInBefore } from "../lib/guest";
import { ChooseProjects } from "../screens/ChooseProjects";
import { SignIn } from "../screens/SignIn";
import { useAuth } from "../useAuth";
import { useStore } from "../useStore";

// Wraps every page of the app. New visitors go straight in. Someone who has
// signed in on this browser before but is signed out now sees the sign-in
// screen first: an empty app would look like their work was gone.
// Shows nothing while the data loads, so nothing flashes.
export function AppGate() {
  const { loading } = useAuth();
  const { guest, ready, choosing } = useStore();
  const navigate = useNavigate();
  const [, refresh] = useState(0);
  if (loading) return null;
  if (guest && signedInBefore.get() && !continuedAsGuest.get()) {
    return (
      <SignIn
        onSkip={() => {
          continuedAsGuest.set(true);
          refresh((n) => n + 1);
          navigate("/", { replace: true });
        }}
      />
    );
  }
  if (choosing) return <ChooseProjects choosing={choosing} />;
  return ready ? <Outlet /> : null;
}
