"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/auth";
import { saveSettings } from "@/lib/store";
import { Alert, Button, Card, Field, Icon, Input, Switch, useToast } from "@/components/ui";
import { normalizeName } from "@/lib/utils";
import type { PublicSettings } from "@/lib/types";

export default function SettingsTab() {
  const { profile, settings } = useAuth();
  const toast = useToast();
  const [siteName, setSiteName] = useState(settings.siteName);
  const [domains, setDomains] = useState<string[]>(settings.allowlistDomains);
  const [domainInput, setDomainInput] = useState("");
  const [approvalMode, setApprovalMode] = useState(settings.approvalMode);
  const [selfServiceCategories, setSelfServiceCategories] = useState(settings.selfServiceCategories);
  const [selfServiceGroups, setSelfServiceGroups] = useState(settings.selfServiceGroups);
  const [aiEnabled, setAiEnabled] = useState(settings.aiEnabled);
  const [globalChatEnabled, setGlobalChatEnabled] = useState(settings.globalChatEnabled);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSiteName(settings.siteName);
    setDomains(settings.allowlistDomains);
    setApprovalMode(settings.approvalMode);
    setSelfServiceCategories(settings.selfServiceCategories);
    setSelfServiceGroups(settings.selfServiceGroups);
    setAiEnabled(settings.aiEnabled);
    setGlobalChatEnabled(settings.globalChatEnabled);
  }, [settings]);

  const addDomain = () => {
    const d = domainInput.trim().toLowerCase();
    if (!d || domains.includes(d)) return;
    setDomains([...domains, d]);
    setDomainInput("");
  };

  const save = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      await saveSettings(profile, {
        siteName: siteName.trim() || "LLCER Revise",
        allowlistDomains: domains.map(normalizeName),
        approvalMode,
        selfServiceCategories,
        selfServiceGroups,
        aiEnabled,
        globalChatEnabled,
      });
      toast("Paramètres enregistrés", "ok");
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      toast("Enregistrement impossible", "error");
    }
    setBusy(false);
  };

  return (
    <div className="max-w-2xl space-y-4">
      <Card className="space-y-5 p-5">
        <Field label="Nom du site" hint="Affiché dans la navigation et les pages d'authentification.">
          <Input value={siteName} onChange={(e) => setSiteName(e.target.value)} maxLength={40} />
        </Field>

        <Field label="Domaines email autorisés" hint="Un par entrée. Vide = toutes les adresses acceptées.">
          <div className="flex gap-2">
            <Input
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addDomain())}
              placeholder="@univ-…fr"
            />
            <Button variant="secondary" onClick={addDomain} disabled={!domainInput.trim()}>
              <Icon name="plus" size={15} />
            </Button>
          </div>
          {domains.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {domains.map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full bg-accentsoft px-2.5 py-1 text-[12px] text-accent">
                  {d}
                  <button onClick={() => setDomains(domains.filter((x) => x !== d))} aria-label={`Retirer ${d}`}>
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </Field>

        <div className="space-y-3">
          <ToggleRow
            label="Validation des comptes par un administrateur"
            desc="Les nouvelles inscriptions passent en « en attente » jusqu'à approbation."
            checked={approvalMode}
            onChange={setApprovalMode}
          />
          <ToggleRow
            label="Création libre de catégories"
            desc="Les membres peuvent créer des catégories (avec anti-doublon)."
            checked={selfServiceCategories}
            onChange={setSelfServiceCategories}
          />
          <ToggleRow
            label="Création libre de groupes"
            desc="Les membres peuvent créer des groupes dans les catégories."
            checked={selfServiceGroups}
            onChange={setSelfServiceGroups}
          />
          <ToggleRow
            label="Génération de fiches IA"
            desc="Clé BYOK obligatoire pour chaque étudiant."
            checked={aiEnabled}
            onChange={setAiEnabled}
          />
          <ToggleRow label="Chat global" desc="Chat commun à tous les utilisateurs connectés." checked={globalChatEnabled} onChange={setGlobalChatEnabled} />
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={save} loading={busy}>
            Enregistrer les paramètres
          </Button>
          {saved && <Icon name="check" size={16} className="text-ok" />}
        </div>
      </Card>
      <Alert tone="info">
        Le premier compte créé sur la plateforme devient automatiquement administrateur (bootstrap). Les actions sensibles
        (verrouillage, fusion, suppression) restent réservées aux administrateurs.
      </Alert>
    </div>
  );
}

function ToggleRow({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line px-3.5 py-3">
      <div>
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="mt-0.5 text-[12px] text-muted">{desc}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}
