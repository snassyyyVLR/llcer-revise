"use client";

import { useState } from "react";
import Link from "next/link";
import { sendPasswordResetEmail } from "firebase/auth";
import { useAuth } from "@/contexts/auth";
import { auth } from "@/lib/firebase";
import { authErrorMessage } from "@/lib/auth-errors";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

export default function MotDePasseOubliePage() {
  const { settings } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSent(true);
    } catch (err) {
      setError(authErrorMessage((err as { code?: string }).code ?? ""));
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm p-7">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold text-ink">Mot de passe oublié</h1>
          <p className="mt-1 text-sm text-muted">{settings.siteName}</p>
        </div>
        {sent ? (
          <Alert tone="ok">Un email de réinitialisation a été envoyé. Vérifiez votre boîte de réception.</Alert>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Email du compte" required>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" className="w-full" loading={busy}>
              Envoyer le lien
            </Button>
          </form>
        )}
        <p className="mt-5 text-center text-sm text-muted">
          <Link href="/connexion" className="font-medium text-accent hover:underline">
            Retour à la connexion
          </Link>
        </p>
      </Card>
    </div>
  );
}
