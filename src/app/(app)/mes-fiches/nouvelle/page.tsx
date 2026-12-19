"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { useAuth } from "@/contexts/auth";
import { saveSheet, subscribeGroups, getLessonAttachments } from "@/lib/store";
import { Markdown } from "@/lib/markdown";
import { Alert, Badge, Button, Card, EmptyState, Icon, Input, PageHeader, Select, Spinner, Textarea, useToast } from "@/components/ui";
import { FileBadge } from "@/components/attachments";
import { copyText, downloadFile, formatFileSize } from "@/lib/utils";
import { attachmentExt, isExtractableExt, SHEET_TEMPLATES } from "@/lib/constants";
import type { AttachmentMeta, Group, Lesson, SiteAiInfo } from "@/lib/types";

interface SourcesNote {
  included: string[];
  skipped: Array<{ nom: string; reason: string }>;
}

export default function NouvelleFichePage() {
  const { profile, settings, memberships } = useAuth();
  const router = useRouter();
  const toast = useToast();

  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupId, setGroupId] = useState("");
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lessonFiles, setLessonFiles] = useState<Record<string, AttachmentMeta[]>>({});
  const [filesLoading, setFilesLoading] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [sourcesNote, setSourcesNote] = useState<SourcesNote | null>(null);
  const [instructions, setInstructions] = useState("");
  const [template, setTemplate] = useState("fiche");
  const [customPrompt, setCustomPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [credModel, setCredModel] = useState("");
  const [siteInfo, setSiteInfo] = useState<SiteAiInfo | null>(null);
  const [mode, setMode] = useState<"site" | "byok">("byok");
  const [modeChosen, setModeChosen] = useState(false);
  const [generatedWith, setGeneratedWith] = useState<{ mode: "site" | "byok"; label: string } | null>(null);
  const [output, setOutput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return subscribeGroups(null, (gs) => {
      setGroups(gs);
    });
  }, []);

  // credential presence (owner-only doc)
  useEffect(() => {
    if (!profile) return;
    getDoc(doc(db, "apiCredentials", profile.uid))
      .then((s) => {
        setHasKey(s.exists() && !!s.data()?.ciphertext);
        setCredModel(String(s.data()?.model ?? ""));
      })
      .catch(() => setHasKey(false));
  }, [profile?.uid]);

  // website-provided free mode availability + limits (never contains a key)
  useEffect(() => {
    if (!profile) return;
    let alive = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error("no token");
        const res = await fetch("/api/ai/config", { headers: { authorization: `Bearer ${token}` } });
        const data = (await res.json().catch(() => ({}))) as { site?: SiteAiInfo };
        if (alive) setSiteInfo(data.site ?? { available: false });
      } catch {
        if (alive) setSiteInfo({ available: false });
      }
    })();
    return () => {
      alive = false;
    };
  }, [profile?.uid]);

  // Default mode: the free site mode when available, otherwise the user's own key.
  useEffect(() => {
    if (modeChosen || siteInfo === null || hasKey === null) return;
    setMode(siteInfo.available ? "site" : hasKey ? "byok" : "site");
  }, [modeChosen, siteInfo, hasKey]);

  const myGroups = useMemo(() => {
    if (!groups) return [];
    const ids = new Set(memberships.map((m) => m.groupId));
    return groups.filter((g) => ids.has(g.id) && !g.isArchived);
  }, [groups, memberships]);

  useEffect(() => {
    if (!groupId) {
      setLessons(null);
      setSelected(new Set());
      return;
    }
    setLessons(null);
    getDocs(query(collection(db, "lessons"), where("groupId", "==", groupId), orderBy("createdAt", "desc"), limit(100)))
      .then((qs) => {
        const list = qs.docs.map((d) => ({ id: d.id, ...d.data() }) as Lesson).filter((l) => !l.deletedAt);
        setLessons(list);
        setSelected(new Set());
      })
      .catch(() => setLessons([]));
  }, [groupId]);

  // Attachments of the selected lessons become candidate AI sources (extractable ones pre-selected).
  useEffect(() => {
    if (selected.size === 0) {
      setLessonFiles({});
      setSelectedFiles(new Set());
      setSourcesNote(null);
      return;
    }
    let alive = true;
    setFilesLoading(true);
    Promise.all(
      [...selected].map(
        async (lid) => [lid, await getLessonAttachments(lid).catch(() => [] as AttachmentMeta[])] as const
      )
    ).then((pairs) => {
      if (!alive) return;
      const map: Record<string, AttachmentMeta[]> = {};
      const auto = new Set<string>();
      for (const [lid, atts] of pairs) {
        map[lid] = atts;
        for (const a of atts) {
          if (isExtractableExt(attachmentExt(a.nom))) auto.add(`${lid}/${a.id}`);
        }
      }
      setLessonFiles(map);
      setSelectedFiles(auto);
      setFilesLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [selected]);

  const fileRows = useMemo(() => {
    const rows: Array<{ ref: string; lessonTitle: string; att: AttachmentMeta; extractable: boolean }> = [];
    if (!lessons) return rows;
    for (const l of lessons) {
      if (!selected.has(l.id)) continue;
      for (const att of lessonFiles[l.id] ?? []) {
        rows.push({ ref: `${l.id}/${att.id}`, lessonTitle: l.title, att, extractable: isExtractableExt(attachmentExt(att.nom)) });
      }
    }
    return rows;
  }, [lessons, selected, lessonFiles]);

  const siteAvailable = !!siteInfo?.available;
  const modeReady = mode === "site" ? siteAvailable : !!hasKey;
  const generateEnabled =
    !!profile &&
    modeReady &&
    (selected.size > 0 || selectedFiles.size > 0) &&
    (template !== "custom" || customPrompt.trim().length > 5);

  const generate = async () => {
    if (!profile || generating) return;
    const user = auth.currentUser;
    if (!user) return;
    const usedMode = mode;
    const label = usedMode === "site" ? `${siteInfo?.label ?? "GLM-4.7 Flash"} (gratuit)` : credModel || "Ma clé API";
    setError(null);
    setOutput("");
    setSourcesNote(null);
    setGeneratedWith({ mode: usedMode, label });
    setGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ refs: [...selected], files: [...selectedFiles], template, instructions, customPrompt, mode: usedMode }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Erreur de génération.");
        setGenerating(false);
        return;
      }
      const srcHeader = res.headers.get("x-ai-sources");
      if (srcHeader) {
        try {
          setSourcesNote(JSON.parse(decodeURIComponent(srcHeader)) as SourcesNote);
        } catch {
          setSourcesNote(null);
        }
      }
      const reader = res.body?.getReader();
      if (!reader) {
        setError("Flux indisponible.");
        setGenerating(false);
        return;
      }
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setOutput((prev) => prev + chunk);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError("Connexion interrompue pendant la génération.");
      }
    }
    setGenerating(false);
    abortRef.current = null;
  };

  const save = async () => {
    if (!profile || !output.trim()) return;
    const group = myGroups.find((g) => g.id === groupId);
    const finalTitle = title.trim() || `Fiche — ${group?.name ?? "Groupe"} — ${new Date().toLocaleDateString("fr-FR")}`;
    try {
      await saveSheet(profile, {
        title: finalTitle,
        sourceRefs: [...selected],
        sourceFiles: selectedFiles.size > 0 ? [...selectedFiles] : undefined,
        template,
        model: generatedWith?.label ?? "IA",
        contentMd: output,
      });
      toast("Fiche enregistrée", "ok");
      router.push("/mes-fiches");
    } catch {
      toast("Enregistrement impossible", "error");
    }
  };

  if (!settings.aiEnabled) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Nouvelle fiche" />
        <EmptyState icon="info" title="Fonctionnalité désactivée" hint="La génération de fiches est désactivée par l'administrateur." />
      </div>
    );
  }

  const group = myGroups.find((g) => g.id === groupId);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Nouvelle fiche de révision"
        subtitle="Sources → consignes → modèle → génération"
        actions={
          <Link href="/mes-fiches">
            <Button variant="secondary" size="sm">
              Mes fiches
            </Button>
          </Link>
        }
      />

      {/* 1. Sources */}
      <Card className="mb-4 p-4">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
          <Badge tone="blue">1</Badge> Sources
        </h2>
        {myGroups.length === 0 ? (
          <p className="text-sm text-muted">
            Vous n&apos;appartenez à aucun groupe.{" "}
            <Link href="/categories" className="text-accent underline">
              Rejoignez un groupe
            </Link>{" "}
            pour générer des fiches à partir de ses leçons.
          </p>
        ) : (
          <div className="space-y-3">
            <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Groupe source">
              <option value="">Choisir un groupe…</option>
              {myGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.categoryName} · {g.name}
                </option>
              ))}
            </Select>
            {groupId && lessons == null && (
              <div className="flex justify-center py-4">
                <Spinner size={20} className="text-accent" />
              </div>
            )}
            {lessons && lessons.length === 0 && <p className="text-sm text-muted">Aucune leçon dans ce groupe.</p>}
            {lessons && lessons.length > 0 && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={selected.size === lessons.length && lessons.length > 0}
                    onChange={(e) => setSelected(e.target.checked ? new Set(lessons.map((l) => l.id)) : new Set())}
                    className="h-4 w-4 accent-blue-600"
                  />
                  Tout sélectionner ({lessons.length})
                </label>
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {lessons.map((l) => (
                    <label key={l.id} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.has(l.id)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(l.id);
                          else next.delete(l.id);
                          setSelected(next);
                        }}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <span className="min-w-0 flex-1 truncate">{l.title}</span>
                      <span className="shrink-0 text-[11px] text-muted">{l.bodyMd.length} car.{l.attachmentsCount ? ` · ${l.attachmentsCount} fichier${l.attachmentsCount !== 1 ? "s" : ""}` : ""}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Fichiers joints des leçons sélectionnées — sources IA supplémentaires */}
            {selected.size > 0 && (
              <div className="space-y-2 rounded-xl border border-line bg-slate-50/70 p-3">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                  <Icon name="file" size={14} /> Fichiers joints des leçons sélectionnées
                </p>
                {filesLoading ? (
                  <div className="flex justify-center py-1.5">
                    <Spinner size={16} className="text-accent" />
                  </div>
                ) : fileRows.length === 0 ? (
                  <p className="text-[12px] text-muted">Aucun fichier joint aux leçons sélectionnées.</p>
                ) : (
                  <div className="space-y-1">
                    {fileRows.map((row) => (
                      <label
                        key={row.ref}
                        title={`${row.lessonTitle} — ${row.att.nom}`}
                        className={`flex items-center gap-2.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm ${row.extractable ? "" : "opacity-60"}`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedFiles.has(row.ref)}
                          disabled={!row.extractable}
                          onChange={(e) => {
                            const next = new Set(selectedFiles);
                            if (e.target.checked) next.add(row.ref);
                            else next.delete(row.ref);
                            setSelectedFiles(next);
                          }}
                          className="h-4 w-4 shrink-0 accent-blue-600"
                        />
                        <FileBadge nom={row.att.nom} />
                        <span className="min-w-0 flex-1 truncate">{row.att.nom}</span>
                        <span className="shrink-0 text-[11px] text-muted">{formatFileSize(row.att.taille)}</span>
                        {!row.extractable && <span className="shrink-0 text-[10px] text-muted">non extractible</span>}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* 2 + 3 */}
      <Card className="mb-4 p-4">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
          <Badge tone="blue">2</Badge> Consignes &amp; modèle
        </h2>
        <div className="space-y-4">
          <Textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Facultatif : niveau (L1/L2/L3), type d'examen, langue cible…"
            aria-label="Consignes facultatives"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {SHEET_TEMPLATES.map((t) => (
              <label
                key={t.id}
                className={`cursor-pointer rounded-xl border p-3 transition-colors ${template === t.id ? "border-accent bg-accentsoft" : "border-line hover:bg-slate-50"}`}
              >
                <div className="flex items-center gap-2">
                  <input type="radio" name="template" checked={template === t.id} onChange={() => setTemplate(t.id)} className="h-4 w-4 accent-blue-600" />
                  <span className="text-sm font-semibold text-ink">{t.label}</span>
                </div>
                <p className="mt-1 pl-6 text-[12px] text-muted">{t.desc}</p>
              </label>
            ))}
          </div>
          {template === "custom" && (
            <Textarea
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Vos consignes personnalisées (prompt)…"
              aria-label="Prompt personnalisé"
            />
          )}
        </div>
      </Card>

      {/* 4. Generate */}
      <Card className="mb-4 p-4">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
          <Badge tone="blue">3</Badge> Génération
        </h2>

        {/* Mode: website-provided free key vs. the user's own (BYOK) key */}
        <div className="mb-4">
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">Moteur de génération</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label
              className={`rounded-xl border p-3 transition-colors ${
                mode === "site" ? "border-accent bg-accentsoft" : "border-line hover:bg-slate-50"
              } ${!siteAvailable ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  name="ai-mode"
                  checked={mode === "site"}
                  disabled={!siteAvailable}
                  onChange={() => {
                    setMode("site");
                    setModeChosen(true);
                    setError(null);
                  }}
                  className="h-4 w-4 accent-blue-600"
                />
                <span className="text-sm font-semibold text-ink">Gratuit — {siteInfo?.label ?? "GLM-4.7 Flash"}</span>
                {siteAvailable && <Badge tone="green">Offert</Badge>}
              </div>
              <p className="mt-1 pl-6 text-[12px] text-muted">
                {siteAvailable
                  ? `${siteInfo?.hourlyLimit} générations / heure et ${siteInfo?.dailyLimit} / jour par compte · quota partagé par la classe.`
                  : siteInfo === null
                    ? "Vérification en cours…"
                    : "Indisponible pour le moment."}
              </p>
            </label>
            <label
              className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                mode === "byok" ? "border-accent bg-accentsoft" : "border-line hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="radio"
                  name="ai-mode"
                  checked={mode === "byok"}
                  onChange={() => {
                    setMode("byok");
                    setModeChosen(true);
                    setError(null);
                  }}
                  className="h-4 w-4 accent-blue-600"
                />
                <span className="text-sm font-semibold text-ink">Ma clé API</span>
                {hasKey && <Badge tone="green">Configurée</Badge>}
              </div>
              <p className="mt-1 pl-6 text-[12px] text-muted">
                {hasKey
                  ? `${credModel || "Fournisseur configuré"} · 10 générations / heure`
                  : "Aucune clé configurée — ajoutez-en une dans Profil → IA."}
              </p>
            </label>
          </div>
          {mode === "byok" && hasKey === false && (
            <Alert tone="warn" className="mt-3">
              <span className="font-medium">Clé API manquante.</span> Configurez votre fournisseur IA dans{" "}
              <Link href="/profil" className="font-semibold underline">
                Profil → Intelligence artificielle
              </Link>
              {siteAvailable ? " ou choisissez la génération gratuite." : "."}
            </Alert>
          )}
          {!siteAvailable && siteInfo !== null && hasKey === false && mode === "site" && (
            <Alert tone="warn" className="mt-3">
              <span className="font-medium">Génération gratuite indisponible.</span> Configurez une clé API dans{" "}
              <Link href="/profil" className="font-semibold underline">
                Profil → Intelligence artificielle
              </Link>{" "}
              pour générer des fiches.
            </Alert>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`Titre (auto : Fiche — ${group?.name ?? "groupe"} — date)`}
            className="flex-1"
            aria-label="Titre de la fiche"
          />
          {generating ? (
            <Button variant="danger" onClick={() => abortRef.current?.abort()}>
              <Icon name="x" size={15} /> Arrêter
            </Button>
          ) : (
            <Button onClick={generate} disabled={!generateEnabled} loading={generating}>
              <Icon name="sparkle" size={15} /> Générer
            </Button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">
          {selected.size} leçon(s) et {selectedFiles.size} fichier(s) joint(s) sélectionné(s) ·{" "}
          {mode === "site" && siteAvailable
            ? `Gratuit : ${siteInfo?.hourlyLimit} générations / heure et ${siteInfo?.dailyLimit} / jour (quota partagé)`
            : "10 générations / heure"}
        </p>
        {error && (
          <Alert tone="error" className="mt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              {mode === "site" && hasKey && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setMode("byok");
                    setModeChosen(true);
                    setError(null);
                  }}
                >
                  <Icon name="key" size={14} /> Utiliser ma clé API
                </Button>
              )}
            </div>
          </Alert>
        )}
        {sourcesNote && (sourcesNote.included.length > 0 || sourcesNote.skipped.length > 0) && (
          <Alert tone={sourcesNote.skipped.length > 0 ? "warn" : "info"} className="mt-3">
            {sourcesNote.included.length > 0 && (
              <p>
                Contenu extrait de : <span className="font-medium">{sourcesNote.included.join(", ")}</span>
              </p>
            )}
            {sourcesNote.skipped.length > 0 && (
              <p className={sourcesNote.included.length > 0 ? "mt-1" : ""}>
                {sourcesNote.skipped.map((s, i) => (
                  <span key={i} className="block">
                    Ignoré — {s.nom} : {s.reason}
                  </span>
                ))}
              </p>
            )}
          </Alert>
        )}
        {(generating || output) && (
          <div className="mt-4">
            {generating && !output && (
              <div className="flex items-center gap-2 py-6 text-sm text-muted">
                <Spinner size={18} className="text-accent" /> Génération en cours…
              </div>
            )}
            {output && (
              <>
                <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-line bg-white p-4">
                  <Markdown text={output} />
                </div>
                {!generating && (
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const ok = await copyText(output);
                        toast(ok ? "Copié" : "Copie impossible", ok ? "ok" : "error");
                      }}
                    >
                      <Icon name="copy" size={15} /> Copier
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => downloadFile(`${(title.trim() || "fiche").replace(/[^\w-]+/g, "_")}.md`, output, "text/markdown;charset=utf-8")}
                    >
                      <Icon name="download" size={15} /> Télécharger .md
                    </Button>
                    <Button variant="secondary" onClick={generate}>
                      <Icon name="refresh" size={15} /> Régénérer
                    </Button>
                    <Button onClick={save}>
                      <Icon name="check" size={15} /> Enregistrer
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
