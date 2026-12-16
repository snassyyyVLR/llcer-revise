"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/auth";
import { Spinner } from "@/components/ui";

export default function RootPage() {
  const { fbUser, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(fbUser ? "/groupes" : "/connexion");
  }, [fbUser, loading, router]);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner size={28} className="text-accent" />
    </div>
  );
}
