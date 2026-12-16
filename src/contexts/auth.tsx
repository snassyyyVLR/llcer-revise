"use client";

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { doc, onSnapshot, runTransaction, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import {
  claimAdmin,
  ensureSettings,
  getBootstrapAdminUid,
  restoreFounderAdmin,
  subscribeMyMemberships,
  track,
  updateLastActive,
} from "@/lib/store";
import { DEFAULT_SETTINGS, READ_KEY_GLOBAL } from "@/lib/constants";
import type { AppUser, Membership, PublicSettings } from "@/lib/types";

interface AuthState {
  fbUser: User | null;
  profile: AppUser | null;
  settings: PublicSettings;
  memberships: Membership[];
  loading: boolean;
  blockedMessage: string | null;
  dbError: string | null;
  isAdmin: boolean;
  isActive: boolean;
  isSuspended: boolean;
  isMemberOf: (groupId: string) => Membership | undefined;
  lastGlobalRead: number;
  logout: () => Promise<void>;
  createProfile: (uid: string, data: { email: string; name: string; status: AppUser["status"] }) => Promise<void>;
}

const AuthCtx = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);
  const [bootstrapAdminUid, setBootstrapAdminUid] = useState<string | null>(null);
  const lastSession = useRef(0);
  const lastActive = useRef(0);
  const healAttempted = useRef(false);

  const DB_RULES_HINT =
    "La base de données refuse l'accès. Les règles Firestore (firestore.rules) doivent être déployées une fois depuis la console Firebase — voir README, étape 2.";

  // Auth state
  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      if (!u) {
        setProfile(null);
        setMemberships([]);
        setLoading(false);
      }
    });
  }, []);

  // Profile + safety net for missing user docs
  useEffect(() => {
    if (!fbUser) return;
    const ref = doc(db, "users", fbUser.uid);
    let unsubProfile: (() => void) | undefined;
    (async () => {
      try {
        // Filet de sécurité : ne crée le profil QUE s'il manque réellement côté serveur.
        // La transaction fait une lecture serveur fiable — une simple lecture (getDoc)
        // pouvait conclure à tort « doc manquant » et réécrivait le document en entier,
        // ce qui réinitialisait le rôle admin du fondateur (seule l'écriture d'un admin
        // passait les règles d'update — d'où la perte « parfois » et uniquement sur ce compte).
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            tx.set(ref, {
              uid: fbUser.uid,
              email: fbUser.email ?? "",
              name: fbUser.displayName || (fbUser.email ?? "").split("@")[0] || "Utilisateur",
              role: "member",
              status: "active",
              createdAt: Date.now(),
              lastActiveAt: Date.now(),
              readState: {},
            });
          }
        });
      } catch {
        setDbError(DB_RULES_HINT);
        setLoading(false);
        return;
      }
      unsubProfile = onSnapshot(
        ref,
        (snap) => {
          setDbError(null);
          if (snap.exists()) {
            const p = { uid: snap.id, ...snap.data() } as AppUser;
            setProfile(p);
            if (p.status === "banned") {
              setBlockedMessage("Votre compte a été désactivé par un administrateur.");
              fbSignOut(auth);
            } else if (p.status === "active") {
              claimAdmin(p);
            }
          } else {
            setProfile(null);
          }
          setLoading(false);
        },
        () => {
          setDbError(DB_RULES_HINT);
          setLoading(false);
        }
      );
    })();
    return () => unsubProfile?.();
  }, [fbUser]);

  // UID du fondateur (settings/bootstrap) — sert de filet au statut admin.
  useEffect(() => {
    healAttempted.current = false;
    setBootstrapAdminUid(null);
    if (!fbUser) return;
    let alive = true;
    getBootstrapAdminUid().then((adminUid) => {
      if (alive) setBootstrapAdminUid(adminUid);
    });
    return () => {
      alive = false;
    };
  }, [fbUser]);

  // Auto-réparation : si le doc utilisateur du fondateur a été recréé sans le rôle,
  // rétablit role = "admin" (la règle dédiée l'autorise : isSelf + bootstrap.adminUid == moi).
  useEffect(() => {
    if (!fbUser || !profile || healAttempted.current) return;
    if (bootstrapAdminUid !== fbUser.uid) return;
    if (profile.role === "admin") {
      healAttempted.current = true;
      return;
    }
    if (profile.status !== "active") return;
    healAttempted.current = true;
    restoreFounderAdmin(fbUser.uid, profile).catch(() => {});
  }, [fbUser, profile, bootstrapAdminUid]);

  // Memberships (only once the profile exists)
  const hasProfile = profile != null;
  useEffect(() => {
    if (!fbUser || !hasProfile) return;
    return subscribeMyMemberships(fbUser.uid, setMemberships);
  }, [fbUser, hasProfile]);

  // Settings
  useEffect(() => {
    ensureSettings().then(setSettings);
  }, []);

  // Presence / session events
  useEffect(() => {
    if (!fbUser) return;
    const touch = () => {
      const now = Date.now();
      if (now - lastActive.current > 5 * 60_000) {
        lastActive.current = now;
        updateLastActive(fbUser.uid).catch(() => {});
      }
      if (now - lastSession.current > 30 * 60_000) {
        lastSession.current = now;
        track(fbUser.uid, "session");
      }
    };
    touch();
    const iv = setInterval(touch, 60_000);
    return () => clearInterval(iv);
  }, [fbUser]);

  const value = useMemo<AuthState>(
    () => ({
      fbUser,
      profile,
      settings,
      memberships,
      loading,
      blockedMessage,
      dbError,
      // Filet : le fondateur reste admin même si le rôle du doc utilisateur diverge
      // (l'effet d'auto-réparation le réécrit dès que possible).
      isAdmin: profile?.role === "admin" || (!!profile && bootstrapAdminUid === profile.uid),
      isActive: profile?.status === "active",
      isSuspended: profile?.status === "suspended",
      isMemberOf: (groupId: string) => memberships.find((m) => m.groupId === groupId),
      lastGlobalRead: profile?.readState?.[READ_KEY_GLOBAL] ?? 0,
      logout: async () => {
        await fbSignOut(auth);
      },
      createProfile: async (uid, data) => {
        try {
          await setDoc(doc(db, "users", uid), {
            uid,
            email: data.email,
            name: data.name,
            role: "member",
            status: data.status,
            createdAt: Date.now(),
            lastActiveAt: Date.now(),
            readState: {},
          });
        } catch (e) {
          setDbError(DB_RULES_HINT);
          throw e;
        }
        await track(uid, "signup");
      },
    }),
    [fbUser, profile, settings, memberships, loading, blockedMessage, dbError, bootstrapAdminUid]
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
