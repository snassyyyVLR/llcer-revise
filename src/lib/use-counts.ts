"use client";

import { useEffect, useRef, useState } from "react";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";

/**
 * Live member counts per group, computed with count queries (the denormalized
 * counter is not writable by regular members under the security rules).
 */
export function useMemberCounts(groupIds: string[]): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const key = [...groupIds].sort().join("|");

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const ids = key.split("|");
    const compute = async () => {
      const out: Record<string, number> = {};
      await Promise.all(
        ids.map(async (gid) => {
          try {
            const snap = await getCountFromServer(query(collection(db, "memberships"), where("groupId", "==", gid)));
            out[gid] = snap.data().count;
          } catch {
            out[gid] = 0;
          }
        })
      );
      if (alive) setCounts(out);
    };
    compute();
    const iv = setInterval(compute, 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [key]);

  return counts;
}
