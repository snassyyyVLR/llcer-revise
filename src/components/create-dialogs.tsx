"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/auth";
import { createCategory, createGroup } from "@/lib/store";
import { isSimilarName } from "@/lib/utils";
import { Alert, Button, Field, Input, Modal, Textarea, useToast } from "@/components/ui";
import type { Category, Group } from "@/lib/types";

function DuplicateWarning({ existing, onJump, onForce, level }: { existing: string; onJump: () => void; onForce: () => void; level: string }) {
  return (
    <Alert tone="warn">
      <p className="font-medium">Un {level} au nom similaire existe déjà : « {existing} »</p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="secondary" onClick={onJump}>
          Aller à l&apos;existant
        </Button>
        <Button size="sm" variant="ghost" onClick={onForce}>
          Créer quand même
        </Button>
      </div>
    </Alert>
  );
}

export function CreateCategoryDialog({
  open,
  onClose,
  existing,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  existing: Category[];
  onCreated?: (cat: Category) => void;
}) {
  const { profile, isActive, settings } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [similar, setSimilar] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const allowed = !!profile && isActive && (settings.selfServiceCategories || profile.role === "admin");

  const reset = () => {
    setName("");
    setDescription("");
    setSimilar(null);
  };

  const doSubmit = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const cat = await createCategory(profile, name.trim(), description.trim(), existing);
      toast("Catégorie créée", "ok");
      reset();
      onClose();
      onCreated?.(cat);
      router.push(`/categories/${cat.slug}`);
    } catch {
      toast("Création impossible", "error");
    }
    setBusy(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dup = existing.find((c) => isSimilarName(c.name, name));
    if (dup && !similar) {
      setSimilar(dup);
      return;
    }
    await doSubmit();
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Créer une catégorie"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="form-cat" loading={busy} disabled={!name.trim() || !allowed}>
            Créer
          </Button>
        </>
      }
    >
      <form id="form-cat" onSubmit={submit} className="space-y-4">
        <Field label="Nom de la catégorie" required hint="Ex. : Grammaire, Version, Thème, Civilisation…">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoFocus />
        </Field>
        <Field label="Description" hint="Une ligne pour aider les autres à comprendre le contenu.">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={300} />
        </Field>
        {!allowed && <Alert tone="info">La création libre de catégories est désactivée par l&apos;administrateur.</Alert>}
        {similar && (
          <DuplicateWarning
            level="catégorie"
            existing={similar.name}
            onJump={() => {
              router.push(`/categories/${similar.slug}`);
              reset();
              onClose();
            }}
            onForce={doSubmit}
          />
        )}
      </form>
    </Modal>
  );
}

export function CreateGroupDialog({
  open,
  onClose,
  category,
  existing,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  category: Category;
  existing: Group[];
  onCreated?: (group: Group) => void;
}) {
  const { profile, isActive, settings } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [similar, setSimilar] = useState<Group | null>(null);
  const [busy, setBusy] = useState(false);
  const selfService = useMemo(() => settings.selfServiceGroups, [settings.selfServiceGroups]);
  const allowed = !!profile && isActive && (selfService || profile.role === "admin");

  const reset = () => {
    setName("");
    setDescription("");
    setSimilar(null);
  };

  const doSubmit = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const group = await createGroup(profile, category, name.trim(), description.trim(), existing);
      toast("Groupe créé", "ok");
      reset();
      onClose();
      onCreated?.(group);
      router.push(`/categories/${category.slug}/${group.slug}`);
    } catch {
      toast("Création impossible", "error");
    }
    setBusy(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dup = existing.find((g) => isSimilarName(g.name, name));
    if (dup && !similar) {
      setSimilar(dup);
      return;
    }
    await doSubmit();
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={`Créer un groupe · ${category.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="form-group" loading={busy} disabled={!name.trim() || !allowed}>
            Créer
          </Button>
        </>
      }
    >
      <form id="form-group" onSubmit={submit} className="space-y-4">
        <Field label="Nom du groupe" required hint="Ex. : Groupe 1, Groupe 2…">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoFocus />
        </Field>
        <Field label="Description">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={300} />
        </Field>
        {!allowed && <Alert tone="info">La création libre de groupes est désactivée par l&apos;administrateur.</Alert>}
        {similar && (
          <DuplicateWarning
            level="groupe"
            existing={similar.name}
            onJump={() => {
              router.push(`/categories/${category.slug}/${similar.slug}`);
              reset();
              onClose();
            }}
            onForce={doSubmit}
          />
        )}
      </form>
    </Modal>
  );
}
