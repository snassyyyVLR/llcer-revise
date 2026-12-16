"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/auth";
import {
  createAnnouncement,
  deleteAnnouncement,
  setAnnouncementActive,
  subscribeAnnouncements,
  updateAnnouncement,
} from "@/lib/store";
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_LEVELS,
  ANNOUNCEMENT_TITLE_MAX,
  announcementExpiryFrom,
  announcementExpiryToDate,
} from "@/lib/constants";
import { ANNOUNCEMENT_LEVEL_STYLES, AnnouncementItem, announcementLevelLabel } from "@/components/announcement-banner";
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, Icon, Input, Spinner, Switch, Textarea, useToast } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Announcement, AnnouncementLevel } from "@/lib/types";

interface FormState {
  title: string;
  body: string;
  level: AnnouncementLevel;
  expiry: string;
}

const EMPTY_FORM: FormState = { title: "", body: "", level: "info", expiry: "" };

export default function AnnouncementsTab() {
  const { profile } = useAuth();
  const toast = useToast();
  const [anns, setAnns] = useState<Announcement[] | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<Announcement | null>(null);

  useEffect(() => subscribeAnnouncements(setAnns), []);

  const activeCount = useMemo(() => (anns ?? []).filter((a) => a.active).length, [anns]);

  const startEdit = (a: Announcement) => {
    setEditing(a);
    setForm({
      title: a.title,
      body: a.body,
      level: a.level,
      expiry: a.expiresAt ? announcementExpiryToDate(a.expiresAt) : "",
    });
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const reset = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const submit = async () => {
    if (!profile || busy) return;
    const title = form.title.trim();
    if (!title) {
      toast("Le titre est requis.", "error");
      return;
    }
    setBusy(true);
    try {
      const patch = { title, body: form.body.trim(), level: form.level, expiresAt: announcementExpiryFrom(form.expiry) };
      if (editing) {
        await updateAnnouncement(profile, editing, patch);
        toast("Annonce mise à jour", "ok");
      } else {
        await createAnnouncement(profile, patch);
        toast("Annonce publiée — elle est visible sur tout le site", "ok");
      }
      reset();
    } catch {
      toast("Enregistrement impossible", "error");
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!profile || !toDelete) return;
    try {
      await deleteAnnouncement(profile, toDelete);
      toast("Annonce supprimée", "ok");
    } catch {
      toast("Suppression impossible", "error");
    }
    setToDelete(null);
  };

  const toggleActive = async (a: Announcement, active: boolean) => {
    if (!profile) return;
    try {
      await setAnnouncementActive(profile, a, active);
    } catch {
      toast("Action impossible", "error");
    }
  };

  // Live preview of the banner as students will see it.
  const preview: Announcement = {
    id: "preview",
    title: form.title.trim() || "Titre de l'annonce",
    body: form.body.trim(),
    level: form.level,
    active: true,
    createdBy: profile?.uid ?? "",
    createdByName: profile?.name ?? "Administration",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    expiresAt: announcementExpiryFrom(form.expiry),
  };

  return (
    <div className="max-w-3xl space-y-4">
      <Card className="space-y-5 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <Icon name="megaphone" size={18} className="text-accent" />
            {editing ? "Modifier l'annonce" : "Nouvelle annonce"}
          </h2>
          {editing && (
            <Button variant="ghost" size="sm" onClick={reset}>
              Annuler la modification
            </Button>
          )}
        </div>

        <Field label="Titre" required hint={`Court et clair (${ANNOUNCEMENT_TITLE_MAX} caractères max).`}>
          <Input
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            maxLength={ANNOUNCEMENT_TITLE_MAX}
            placeholder="Ex. : Examen d'espagnol déplacé au 12 janvier"
          />
        </Field>

        <Field label="Message" hint={`Facultatif — détails affichés sous le titre (${ANNOUNCEMENT_BODY_MAX} caractères max).`}>
          <Textarea
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            rows={3}
            maxLength={ANNOUNCEMENT_BODY_MAX}
            placeholder="Détails utiles : salle, heure, consignes, lien…"
          />
        </Field>

        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-slate-700">
            Niveau d&apos;importance<span className="text-danger"> *</span>
          </span>
          <div className="grid gap-2 sm:grid-cols-3">
            {ANNOUNCEMENT_LEVELS.map((l) => {
              const s = ANNOUNCEMENT_LEVEL_STYLES[l.id];
              return (
                <label
                  key={l.id}
                  className={cn(
                    "cursor-pointer rounded-xl border p-3 transition-colors",
                    form.level === l.id ? cn(s.wrap, "shadow-sm") : "border-line hover:bg-slate-50"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="announcement-level"
                      checked={form.level === l.id}
                      onChange={() => setForm({ ...form, level: l.id })}
                      className="h-4 w-4 shrink-0 accent-blue-600"
                    />
                    <span className="text-sm font-semibold">{l.label}</span>
                  </div>
                  <p className="mt-1 pl-6 text-[11px] leading-snug opacity-80">{l.desc}</p>
                </label>
              );
            })}
          </div>
        </div>

        <Field label="Expiration (facultatif)" hint="Après cette date, l'annonce disparaît automatiquement du bandeau.">
          <Input type="date" value={form.expiry} onChange={(e) => setForm({ ...form, expiry: e.target.value })} />
        </Field>

        <div className="space-y-2">
          <p className="text-[12px] font-semibold text-ink">Aperçu (bandeau tel que vu par les étudiants)</p>
          <AnnouncementItem ann={preview} />
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={submit} loading={busy} disabled={!form.title.trim()}>
            <Icon name={editing ? "check" : "megaphone"} size={15} />
            {editing ? "Enregistrer les modifications" : "Publier l'annonce"}
          </Button>
          {form.title.trim() && form.body.trim().length === 0 && (
            <span className="text-[11px] text-muted">Sans message, seul le titre sera affiché.</span>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-ink">Annonces publiées</h2>
          {anns && (
            <span className="text-[12px] text-muted">
              {activeCount} active{activeCount !== 1 ? "s" : ""} sur {anns.length}
            </span>
          )}
        </div>
        {!anns ? (
          <div className="flex justify-center py-6">
            <Spinner size={20} className="text-accent" />
          </div>
        ) : anns.length === 0 ? (
          <EmptyState
            icon="megaphone"
            title="Aucune annonce"
            hint="Publiez votre première annonce : elle s'affichera en haut de chaque page pour tous les étudiants connectés."
          />
        ) : (
          <div className="space-y-2">
            {anns.map((a) => {
              const s = ANNOUNCEMENT_LEVEL_STYLES[a.level];
              const expired = a.expiresAt != null && a.expiresAt < Date.now();
              return (
                <div
                  key={a.id}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border px-3.5 py-3",
                    a.active && !expired ? s.wrap : "border-line bg-white opacity-60"
                  )}
                >
                  <Icon name={s.icon} size={18} className={cn("mt-0.5", a.active && !expired ? s.iconClass : "text-slate-400")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={a.active && !expired ? s.badgeTone : "neutral"}>{announcementLevelLabel(a.level)}</Badge>
                      <p className="truncate text-sm font-semibold text-ink">{a.title}</p>
                      {!a.active && <span className="text-[11px] text-muted">désactivée</span>}
                      {a.active && expired && <span className="text-[11px] text-muted">expirée</span>}
                    </div>
                    {a.body && <p className="mt-0.5 truncate text-[12px] text-muted">{a.body}</p>}
                    <p className="mt-0.5 text-[11px] text-muted">
                      {new Date(a.createdAt).toLocaleDateString("fr-FR")} · {a.createdByName}
                      {a.expiresAt != null && ` · expire le ${new Date(a.expiresAt).toLocaleDateString("fr-FR")}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Switch checked={a.active} onChange={(v) => toggleActive(a, v)} label={`Activer l'annonce : ${a.title}`} />
                    <Button variant="ghost" size="icon" onClick={() => startEdit(a)} aria-label={`Modifier l'annonce : ${a.title}`} title="Modifier">
                      <Icon name="edit" size={16} />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => setToDelete(a)} aria-label={`Supprimer l'annonce : ${a.title}`} title="Supprimer">
                      <Icon name="trash" size={16} className="text-danger" />
                    </Button>
                  </div>
                </div>
              );
            })}
            <p className="pt-1 text-[11px] text-muted">
              Ordre d&apos;affichage : les annonces rouges passent avant les oranges, puis les bleues ; au maximum 3 sont visibles
              simultanément. Les annonces bleues et oranges peuvent être masquées par les étudiants ; les rouges restent visibles
              jusqu&apos;à leur désactivation ou expiration.
            </p>
          </div>
        )}
      </Card>

      <Alert tone="info">
        Les annonces s&apos;affichent en haut de chaque page du site pour tous les utilisateurs connectés. Chaque publication,
        modification ou suppression est inscrite au journal d&apos;audit.
      </Alert>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={remove}
        title="Supprimer l'annonce"
        message={
          <>
            Supprimer définitivement l&apos;annonce <span className="font-semibold">{toDelete?.title}</span> ? Elle disparaîtra
            immédiatement du bandeau de tous les utilisateurs.
          </>
        }
        confirmLabel="Supprimer"
        danger
      />
    </div>
  );
}
