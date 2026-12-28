import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export function usePortalSession() {
  const [state, setState] = useState<{ ready: boolean; session: Session | null }>({ ready: !supabase, session: null });
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") return;
      setState((current) => current.ready && current.session?.user.id === session?.user.id ? current : { ready: true, session });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return state;
}

export async function signOutPortal() {
  await supabase?.auth.signOut({ scope: "local" });
}
