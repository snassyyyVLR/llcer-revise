#!/usr/bin/env node
// Seed script: settings, admin bootstrap, demo categories/groups/lessons/messages.
// Usage: npm run seed   (reads .env.local)
import { readFileSync } from "node:fs";

// Load .env.local
try {
  for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch {
  console.error("⚠ .env.local introuvable — copiez .env.example vers .env.local");
  process.exit(1);
}

import { initializeApp } from "firebase/app";
import { createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  query,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";

const cfg = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = initializeApp(cfg);
const auth = getAuth(app);
const db = getFirestore(app);

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || "admin@llcer.fr";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "Admin1234!";

async function ensureUser(email, password, name) {
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, email, password);
    console.log(`  compte créé : ${email}`);
  } catch (e) {
    if (e?.code === "auth/email-already-in-use") {
      cred = await signInWithEmailAndPassword(auth, email, password);
      console.log(`  compte existant : ${email}`);
    } else {
      throw e;
    }
  }
  const uid = cred.user.uid;
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) {
    await setDoc(doc(db, "users", uid), {
      uid,
      email,
      name,
      role: "member",
      status: "active",
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      readState: {},
    });
  }
  return { uid, email, name };
}

async function claimAdmin(user) {
  const ref = doc(db, "settings", "bootstrap");
  const snap = await getDoc(ref);
  if (snap.exists()) {
    console.log("  bootstrap déjà réclamé");
    return;
  }
  const b = writeBatch(db);
  b.set(ref, { adminUid: user.uid, claimedAt: Date.now() });
  b.update(doc(db, "users", user.uid), { role: "admin" });
  await b.commit();
  console.log("  administrateur fondateur configuré");
}

async function ensureCategory(name, slug, description, position, owner) {
  const qs = await getDocs(query(collection(db, "categories"), where("slug", "==", slug)));
  if (!qs.empty) return { id: qs.docs[0].id, ...qs.docs[0].data() };
  const ref = doc(collection(db, "categories"));
  const data = {
    name,
    slug,
    description,
    ownerId: owner.uid,
    ownerName: owner.name,
    position,
    isLocked: false,
    isArchived: false,
    groupCount: 0,
    lastActivityAt: Date.now(),
    createdAt: Date.now(),
  };
  await setDoc(ref, data);
  return { id: ref.id, ...data };
}

async function ensureGroup(category, name, slug, description, owner) {
  const qs = await getDocs(query(collection(db, "groups"), where("categoryId", "==", category.id)));
  const found = qs.docs.find((d) => d.data().slug === slug);
  if (found) return { id: found.id, ...found.data() };
  const ref = doc(collection(db, "groups"));
  const data = {
    categoryId: category.id,
    categoryName: category.name,
    name,
    slug,
    description,
    ownerId: owner.uid,
    ownerName: owner.name,
    position: 0,
    isLocked: false,
    isArchived: false,
    memberCount: 1,
    lastActivityAt: Date.now(),
    createdAt: Date.now(),
  };
  await setDoc(ref, data);
  await setDoc(doc(db, "memberships", `${owner.uid}_${ref.id}`), {
    userId: owner.uid,
    groupId: ref.id,
    categoryId: category.id,
    role: "owner",
    joinedAt: Date.now(),
  });
  await setDoc(doc(db, "categories", category.id), { groupCount: increment(1) }, { merge: true });
  return { id: ref.id, ...data };
}

async function joinGroup(user, group) {
  const mid = `${user.uid}_${group.id}`;
  const snap = await getDoc(doc(db, "memberships", mid));
  if (snap.exists()) return;
  await setDoc(doc(db, "memberships", mid), {
    userId: user.uid,
    groupId: group.id,
    categoryId: group.categoryId,
    role: "member",
    joinedAt: Date.now(),
  });
  await setDoc(doc(db, "groups", group.id), { memberCount: increment(1) }, { merge: true });
  console.log(`  ${user.name} a rejoint « ${group.name} »`);
}

async function ensureLesson(group, author, title, bodyMd, tags) {
  const qs = await getDocs(query(collection(db, "lessons"), where("groupId", "==", group.id)));
  if (qs.docs.some((d) => d.data().title === title)) return;
  await addDoc(collection(db, "lessons"), {
    groupId: group.id,
    categoryId: group.categoryId,
    subcategoryId: null,
    authorId: author.uid,
    authorName: author.name,
    title,
    bodyMd,
    tags: tags ?? [],
    isPinned: false,
    createdAt: Date.now(),
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
  });
  await setDoc(doc(db, "groups", group.id), { lastActivityAt: Date.now() }, { merge: true });
  console.log(`  leçon : ${title}`);
}

async function ensureGroupMessage(group, author, body) {
  const qs = await getDocs(query(collection(db, "groupMessages"), where("groupId", "==", group.id)));
  if (qs.docs.some((d) => d.data().body === body)) return;
  await addDoc(collection(db, "groupMessages"), {
    groupId: group.id,
    subcategoryId: null,
    authorId: author.uid,
    authorName: author.name,
    body,
    createdAt: Date.now(),
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
  });
}

async function ensureGlobalMessage(author, body) {
  const qs = await getDocs(query(collection(db, "globalMessages"), where("authorId", "==", author.uid)));
  if (qs.docs.some((d) => d.data().body === body)) return;
  await addDoc(collection(db, "globalMessages"), {
    authorId: author.uid,
    authorName: author.name,
    body,
    createdAt: Date.now(),
    editedAt: null,
    deletedAt: null,
    deletedBy: null,
  });
}

async function main() {
  console.log("Seed LLCER Revise…");

  // 1. settings
  const settingsRef = doc(db, "settings", "public");
  if (!(await getDoc(settingsRef)).exists()) {
    await setDoc(settingsRef, {
      siteName: "LLCER Revise",
      allowlistDomains: [],
      approvalMode: false,
      selfServiceCategories: true,
      selfServiceGroups: true,
      aiEnabled: true,
      globalChatEnabled: true,
    });
    console.log("  paramètres publics créés");
  }

  // 2. admin bootstrap
  console.log("Administrateur :");
  const admin = await ensureUser(ADMIN_EMAIL, ADMIN_PASSWORD, "Administrateur");
  await claimAdmin(admin);

  // 3. demo student
  console.log("Étudiant de démonstration :");
  const student = await ensureUser("etudiant@llcer.fr", "Etudiant1234!", "Camille Dupont");

  // 4. categories & groups
  console.log("Catégories et groupes :");
  const grammaire = await ensureCategory("Grammaire", "grammaire", "Points de grammaire de la langue cible, conjugués au programme.", 0, admin);
  const version = await ensureCategory("Version", "version", "Version et thème : méthodologie et entraînement.", 1, admin);
  const theme = await ensureCategory("Thème", "theme", "Thème grammatical et lexical, par semestre.", 2, admin);

  const g1 = await ensureGroup(grammaire, "Groupe 1", "groupe-1", "Groupe principal de grammaire (L1).", admin);
  const g2 = await ensureGroup(grammaire, "Groupe 2", "groupe-2", "Groupe avancé (L2-L3).", admin);
  const v1 = await ensureGroup(version, "Groupe 1", "groupe-1", "Entraînement hebdomadaire en version.", admin);
  const t1 = await ensureGroup(theme, "Groupe 1", "groupe-1", "Préparation du thème du semestre.", admin);

  await joinGroup(student, g1);
  await joinGroup(student, v1);

  // 5. lessons
  console.log("Leçons de démonstration :");
  await ensureLesson(
    g1,
    admin,
    "Le passé composé vs l'imparfait",
    `## Règle générale

- **Passé composé** : action ponctuelle, borne, succession d'événements.
- **Imparfait** : description, habitude, arrière-plan.

## Exemples

| Phrase | Analyse |
| --- | --- |
| *Je lisais quand il est entré.* | imparfait (cadre) + passé composé (incident) |
| *Tous les dimanches, nous allions au cinéma.* | habitude → imparfait |

## Piège classique

Après *quand*, *lorsque*, *pendant que* : souvent l'imparfait pour les deux actions simultanées.

## Mini-exercice

1. Hier, je *(rencontrer)* Marie.
2. Chaque été, nous *(partir)* en Bretagne.

<details>Réponses : ai rencontré / partions</details>

> Astuce : demandez-vous « est-ce une image ou une vidéo ? »`,
    ["grammaire", "temps verbaux"]
  );
  await ensureLesson(
    g1,
    admin,
    "La négation complexe",
    `## Formes

- ne… pas / ne… jamais / ne… plus / ne… rien / ne… personne / ne… aucun

## Ordre des pronoms

Avec deux pronoms : \`ne + COD/COI + verbe + second terme\` — ex. *Je ne le lui ai pas donné.*

## Registre

À l'oral familier, le « ne » disparaît : *Je sais pas.* — à éviter à l'écrit académique.`,
    ["grammaire", "négation"]
  );
  await ensureLesson(
    v1,
    admin,
    "Version : méthodologie de la traduction",
    `## Démarche en 4 étapes

1. Lire deux fois sans écrire (sens global, registre).
2. Repérer les verbes et leurs temps : c'est l'ossature.
3. Traduire phrase par phrase en respectant la **thématicité**.
4. Relecture contrastive (faux amis, collocations, ponctuation).

## Collocations à connaître

- *take a decision* (GB) / *make a decision*
- *heavily regulated* — pas « strongly »

## Erreurs fréquentes

- « *actually* » ≠ « actuellement » → « in fact »
- Genre des noms : *the team **is*** (GB) / *are* (collectif)`,
    ["version", "méthode"]
  );
  await ensureLesson(
    t1,
    admin,
    "Vocabulaire : la presse anglophone",
    `## Titres et structure

- *headline*, *byline*, *op-ed*, *breaking news*, *front page*

## Verbes du journalisme

- to report, to claim, to allege, to unveil, to back out

## Registre

| Français | Anglais |
| --- | --- |
| selon | according to |
| au total | overall |
| en revanche | however / on the other hand |`,
    ["vocabulaire", "presse"]
  );

  // 6. messages
  console.log("Messages de démonstration :");
  await ensureGroupMessage(g1, student, "Bonjour ! Pour la leçon sur le passé composé, on met l'imparfait après « pendant que » aussi ?");
  await ensureGroupMessage(g1, admin, "Oui : deux actions simultanées → imparfait des deux côtés. Je complète la leçon ce soir.");
  await ensureGroupMessage(v1, admin, "Rappel : la collocation « take a decision » est acceptée en britannique, « make » reste le plus sûr.");
  await ensureGlobalMessage(admin, "Bienvenue sur la plateforme de révision ! Créez vos groupes ou rejoignez ceux des autres catégories.");
  await ensureGlobalMessage(student, "Première fiche générée sur l'imparfait — les questions d'entraînement sont très utiles.");

  console.log("\n✅ Seed terminé.");
  console.log(`   Admin    : ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  console.log(`   Étudiant : etudiant@llcer.fr / Etudiant1234!`);
  console.log("   Changez ces mots de passe après la première connexion.");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\n❌ Seed échoué :", e?.code ?? e?.message ?? e);
    if (String(e?.message ?? "").includes("permission")) {
      console.error("\n→ Déployez les règles Firestore (firestore.rules) puis relancez :");
      console.error("  firebase deploy --only firestore:rules");
      console.error("  (ou collez le contenu de firestore.rules dans la console Firebase → Firestore → Règles)");
    }
    process.exit(1);
  });
