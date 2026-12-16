"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";
import { useAuth } from "@/contexts/auth";
import { auth } from "@/lib/firebase";
import { authErrorMessage } from "@/lib/auth-errors";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { normalizeName } from "@/lib/utils";

export default function InscriptionPage() {
  const { settings, fbUser, profile, loading, createProfile } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // redirect only once the profile exists (createProfile succeeded)
    if (!loading && fbUser && profile) router.replace("/groupes");
  }, [fbUser, profile, loading, router]);

  const domain = email.trim().split("@")[1]?.toLowerCase() ?? "";
  const domainBlocked =
    domain.length > 0 && settings.allowlistDomains.length > 0 && !settings.allowlistDomains.map(normalizeName).includes(domain);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (domainBlocked) {
      setError(`Inscription réservée aux adresses : ${settings.allowlistDomains.join(", ")}`);
      return;
    }
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await createProfile(cred.user.uid, {
        email: email.trim(),
        name: name.trim() || (email.trim().split("@")[0] ?? "Utilisateur"),
        status: settings.approvalMode ? "pending" : "active",
      });
      router.replace("/groupes");
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(code.includes("permission-denied")
        ? "La base de données n'accepte pas encore l'écriture : déployez les règles Firestore (firestore.rules) depuis la console Firebase, puis réessayez."
        : authErrorMessage(code));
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
          <h1 className="text-xl font-bold text-ink">Inscription</h1>
          <p className="mt-1 text-sm text-muted">
            {settings.approvalMode ? "Comptes validés par un administrateur" : "Rejoignez la plateforme de révision"}
          </p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Nom complet" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" placeholder="Camille Dupont" />
          </Field>
          <Field
            label="Email"
            required
            hint={settings.allowlistDomains.length > 0 ? `Domaines autorisés : ${settings.allowlistDomains.join(", ")}` : undefined}
          >
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="prenom.nom@univ-…fr" />
          </Field>
          <Field label="Mot de passe" required>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" minLength={6} />
          </Field>
          {domainBlocked && <Alert tone="warn">Ce domaine email n&apos;est pas autorisé.</Alert>}
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" className="w-full" loading={busy} disabled={domainBlocked}>
            Créer mon compte
          </Button>
        </form>
        <p className="mt-5 text-center text-sm text-muted">
          Déjà inscrit ?{" "}
          <Link href="/connexion" className="font-medium text-accent hover:underline">
            Se connecter
          </Link>
        </p>
      </Card>
    </div>
  );
}
