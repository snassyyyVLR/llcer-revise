"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { useAuth } from "@/contexts/auth";
import { auth } from "@/lib/firebase";
import { authErrorMessage } from "@/lib/auth-errors";
import { Alert, Button, Card, Field, Input, Spinner } from "@/components/ui";

export default function ConnexionPage() {
  const { fbUser, loading, blockedMessage } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && fbUser) router.replace("/groupes");
  }, [fbUser, loading, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      router.replace("/groupes");
    } catch (err) {
      setError(authErrorMessage((err as { code?: string }).code ?? ""));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm p-7">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white">
            <span className="text-lg font-bold">LR</span>
          </div>
          <h1 className="text-xl font-bold text-ink">Connexion</h1>
          <p className="mt-1 text-sm text-muted">Plateforme de révision LLCER</p>
        </div>
        {blockedMessage && (
          <Alert tone="error" className="mb-4">
            {blockedMessage}
          </Alert>
        )}
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" required>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="prenom.nom@univ-…fr" />
          </Field>
          <Field label="Mot de passe" required>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" className="w-full" loading={busy}>
            Se connecter
          </Button>
        </form>
        <div className="mt-5 flex flex-col gap-1.5 text-center text-sm">
          <Link href="/mot-de-passe-oublie" className="text-accent hover:underline">
            Mot de passe oublié ?
          </Link>
          <span className="text-muted">
            Pas encore de compte ?{" "}
            <Link href="/inscription" className="font-medium text-accent hover:underline">
              S&apos;inscrire
            </Link>
          </span>
        </div>
      </Card>
      {loading && (
        <div className="fixed inset-0 flex items-center justify-center bg-white/70">
          <Spinner size={26} className="text-accent" />
        </div>
      )}
    </div>
  );
}
