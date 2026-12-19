"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { useAuth } from "@/contexts/auth";
import { updateUserName } from "@/lib/store";
import { AI_PROVIDERS, providerPreset } from "@/lib/constants";
import { Alert, Badge, Button, Card, ConfirmDialog, Field, Icon, Input, PageHeader, Select, useToast } from "@/components/ui";
import type { ApiCredentialMeta } from "@/lib/types";

export default function ProfilPage() {
  const { profile, settings, logout } = useAuth();
  const toast = useToast();

  const [name, setName] = useState(profile?.name ?? "");
  const [nameBusy, setNameBusy] = useState(false);

  // AI settings
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [meta, setMeta] = useState<ApiCredentialMeta | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState(false);
  const [loadingCred, setLoadingCred] = useState(true);

  useEffect(() => {
    if (!profile) return;
    getDoc(doc(db, "apiCredentials", profile.uid))
      .then((snap) => {
        if (snap.exists()) {
          const d = snap.data() as Partial<ApiCredentialMeta>;
          setMeta({
            provider: d.provider ?? "",
            baseUrl: d.baseUrl ?? "",
            model: d.model ?? "",
            keyHint: d.keyHint ?? "",
            updatedAt: d.updatedAt ?? 0,
          });
          setProvider(d.provider ?? "openai");
          const preset = providerPreset(d.provider ?? "openai");
          setModel(d.model || preset?.defaultModel || "");
          setBaseUrl(d.baseUrl || (preset?.baseUrlEditable ? "" : preset?.baseUrl ?? ""));
        }
      })
      .finally(() => setLoadingCred(false));
  }, [profile?.uid]);

  if (!profile) return null;

  const preset = providerPreset(provider);

  const saveCredentials = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setSaving(true);
    setTestResult(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/ai/credentials", {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ provider, model, baseUrl, apiKey: apiKey || undefined }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast(data.error ?? "Enregistrement impossible", "error");
      } else {
        setMeta({
          provider,
          baseUrl,
          model,
          keyHint: meta?.keyHint ?? (apiKey ? `••••${apiKey.slice(-4)}` : ""),
          updatedAt: Date.now(),
        });
        setApiKey("");
        toast("Réglages IA enregistrés", "ok");
      }
    } catch {
      toast("Enregistrement impossible", "error");
    }
    setSaving(false);
  };

  const testCredentials = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setTesting(true);
    setTestResult(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/ai/test", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      setTestResult({ ok: !!data.ok, error: data.error });
    } catch {
      setTestResult({ ok: false, error: "Test impossible." });
    }
    setTesting(false);
  };

  const deleteCredentials = async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      await fetch("/api/ai/credentials", { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
      setMeta(null);
      setTestResult(null);
      toast("Clé supprimée", "ok");
    } catch {
      toast("Suppression impossible", "error");
    }
    setConfirmDeleteKey(false);
  };

  const statusBadge = () => {
    switch (profile.status) {
      case "active":
        return <Badge tone="green">Actif</Badge>;
      case "suspended":
        return <Badge tone="amber">Suspendu</Badge>;
      case "pending":
        return <Badge tone="amber">En attente</Badge>;
      default:
        return <Badge tone="red">Désactivé</Badge>;
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Profil" />

      <Card className="p-5">
        <h2 className="mb-4 font-semibold text-ink">Compte</h2>
        <div className="space-y-4">
          <div className="flex items-center gap-3 text-sm">
            <span className="w-24 text-muted">Email</span>
            <span className="font-medium text-ink">{profile.email}</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="w-24 text-muted">Statut</span>
            {statusBadge()}
            {profile.role === "admin" && <Badge tone="purple">Administrateur</Badge>}
          </div>
          <Field label="Nom affiché">
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
              <Button
                variant="secondary"
                loading={nameBusy}
                disabled={!name.trim() || name.trim() === profile.name}
                onClick={async () => {
                  setNameBusy(true);
                  try {
                    await updateUserName(profile.uid, name.trim());
                    toast("Nom mis à jour", "ok");
                  } catch {
                    toast("Modification impossible", "error");
                  }
                  setNameBusy(false);
                }}
              >
                Enregistrer
              </Button>
            </div>
          </Field>
          <div className="flex justify-between pt-1">
            <Link href="/confidentialite" className="text-[13px] text-muted hover:text-accent hover:underline">
              Notice de confidentialité
            </Link>
            <Button variant="secondary" size="sm" onClick={logout}>
              <Icon name="logout" size={15} /> Se déconnecter
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold text-ink">Intelligence artificielle — clé personnelle (facultatif)</h2>
          {!loadingCred && meta && <Badge tone="green">Configurée · {meta.keyHint}</Badge>}
        </div>
        {!settings.aiEnabled ? (
          <Alert tone="info">La génération de fiches est désactivée par l&apos;administrateur.</Alert>
        ) : (
          <div className="space-y-4">
            <Alert tone="info">
              La génération gratuite (GLM-4.7 Flash, limitée) fonctionne sans clé. Ajoutez votre propre clé ci-dessous pour
              utiliser votre propre quota de générations (10 par heure).
            </Alert>
            <Field label="Fournisseur">
              <Select
                value={provider}
                onChange={(e) => {
                  const p = providerPreset(e.target.value);
                  setProvider(e.target.value);
                  setTestResult(null);
                  if (p) {
                    setBaseUrl(p.baseUrlEditable ? "" : p.baseUrl);
                    setModel(p.defaultModel);
                  }
                }}
              >
                {AI_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            {preset?.hint && <p className="-mt-2 text-[12px] text-muted">{preset.hint}</p>}
            <Field label="Modèle">
              <Input value={model} onChange={(e) => setModel(e.target.value)} list="model-list" placeholder="ex. gpt-4o-mini" />
              <datalist id="model-list">
                {(preset?.models ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>
            {preset?.baseUrlEditable && (
              <Field label="URL de base (compatible OpenAI)">
                <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={preset.baseUrlPlaceholder} />
              </Field>
            )}
            <Field
              label={meta ? "Remplacer la clé API (laisser vide pour conserver)" : "Clé API"}
              hint="Chiffrée côté serveur (AES-256-GCM) ; jamais visible par les autres utilisateurs ni par l'administrateur, jamais journalisée."
            >
              <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-…" autoComplete="off" />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={saveCredentials} loading={saving} disabled={!model.trim() || (preset?.baseUrlEditable && !baseUrl.trim())}>
                <Icon name="key" size={15} /> {meta ? "Mettre à jour" : "Enregistrer"}
              </Button>
              {meta && (
                <>
                  <Button variant="secondary" onClick={testCredentials} loading={testing}>
                    <Icon name="check" size={15} /> Tester la connexion
                  </Button>
                  <Button variant="ghost" className="text-danger" onClick={() => setConfirmDeleteKey(true)}>
                    <Icon name="trash" size={15} /> Supprimer la clé
                  </Button>
                </>
              )}
            </div>
            {testResult && (
              <Alert tone={testResult.ok ? "ok" : "error"}>
                {testResult.ok ? "Connexion réussie : le fournisseur répond." : testResult.error}
              </Alert>
            )}
            {meta && meta.updatedAt > 0 && (
              <p className="text-[11px] text-muted">Dernière mise à jour : {new Date(meta.updatedAt).toLocaleString("fr-FR")}</p>
            )}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirmDeleteKey}
        onClose={() => setConfirmDeleteKey(false)}
        onConfirm={deleteCredentials}
        title="Supprimer la clé API"
        message={<p>Vos réglages IA et votre clé chiffrée seront supprimés. La génération gratuite du site reste disponible ; votre clé personnelle ne sera plus utilisée.</p>}
        confirmLabel="Supprimer"
        danger
      />
    </div>
  );
}
