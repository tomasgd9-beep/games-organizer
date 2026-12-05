"use client";

import { useCallback, useRef, useState } from "react";
import useSWR from "swr";
import type { SessionView } from "@/lib/domain/session";
import type { Command } from "@/lib/domain/commands";

/** Live session: polls every 3 s (tiny 204 replies when nothing changed) and sends commands. */
export function useSession(code: string) {
  const versionRef = useRef<number | null>(null);
  const lastRef = useRef<SessionView | null>(null);

  const fetcher = useCallback(async (url: string): Promise<SessionView> => {
    const since = versionRef.current;
    const res = await fetch(since != null ? `${url}?since=${since}` : url, { cache: "no-store" });
    if (res.status === 204 && lastRef.current) return lastRef.current;
    if (res.status === 404) throw new Error("not-found");
    if (!res.ok) throw new Error("Couldn't load the session");
    const v = (await res.json()) as SessionView;
    versionRef.current = v.session.version;
    lastRef.current = v;
    return v;
  }, []);

  const { data, error, mutate, isLoading } = useSWR(`/api/sessions/${code}`, fetcher, {
    refreshInterval: 3000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const send = useCallback(
    async (cmd: Command): Promise<boolean> => {
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch(`/api/sessions/${code}/commands`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(cmd),
        });
        const body = await res.json();
        if (!res.ok) {
          setNotice(body.error ?? "Something went wrong");
          await mutate(); // someone else may have changed things — refresh
          return false;
        }
        versionRef.current = body.session.version;
        lastRef.current = body;
        await mutate(body, { revalidate: false });
        return true;
      } catch {
        setNotice("No connection — try again");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [code, mutate],
  );

  return { view: data, error, isLoading, send, busy, notice, clearNotice: () => setNotice(null) };
}
