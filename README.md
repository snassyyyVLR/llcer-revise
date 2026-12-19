# LLCER Revise

Plateforme privée de révision et de discussion pour une classe LLCER (Langues, Littératures et Civilisations Étrangères).
Interface intégralement en français. Les étudiants créent eux-mêmes les catégories et les groupes, partagent des leçons
en markdown, discutent en temps quasi réel et génèrent des fiches de révision avec la clé gratuite fournie par le site
(GLM-4.7 Flash, limitée) ou avec leur propre clé IA (BYOK).

**Stack** : Next.js 14 (App Router) · TypeScript · Tailwind CSS · Firebase (Auth e-mail/password + Firestore) · routes API Next pour le proxy IA chiffré.

---

## Démarrage rapide

### 1. Variables d'environnement

```bash
cp .env.example .env.local   # puis renseignez la config Firebase web + APP_ENCRYPTION_KEY
```

- Les variables `NEXT_PUBLIC_FIREBASE_*` : configuration web Firebase (Projet → Paramètres → Vos applications).
- `APP_ENCRYPTION_KEY` : chaîne aléatoire de 32+ caractères. Elle sert à chiffrer les clés IA des étudiants
  (AES-256-GCM, clé dérivée par utilisateur). Si vous la changez, les clés déjà enregistrées deviennent illisibles.
- `GLM_API_KEY` : clé API Z.ai utilisée **côté serveur uniquement** pour la génération gratuite (GLM-4.7 Flash).
  Laisser vide pour désactiver le mode gratuit. `GLM_MODEL` (défaut `glm-4.7-flash`) et `GLM_BASE_URL`
  (défaut `https://api.z.ai/api/paas/v4`) sont facultatifs. Les limites du mode gratuit se règlent via
  `SITE_AI_USER_HOURLY` (5), `SITE_AI_USER_DAILY` (10), `SITE_AI_GLOBAL_DAILY` (100) et `SITE_AI_GLOBAL_PER_MINUTE` (10).

### 2. Déployer les règles et index Firestore (obligatoire, une fois)

La base refuse toute écriture tant que les règles du dépôt ne sont pas déployées. Deux options :

**Option A — Firebase CLI**

```bash
npm i -g firebase-tools
firebase login
firebase use llcer-revise          # ou : firebase init (sélectionnez le projet existant)
firebase deploy --only firestore:rules,firestore:indexes
```

**Option B — Console Firebase**

1. Console → Firestore Database → onglet **Règles** → collez le contenu de `firestore.rules` → **Publier**.
2. Console → Firestore Database → onglet **Index** → **Composite** : créez les 4 index décrits dans
   `firestore.indexes.json` (collections `lessons`, `groupMessages`, `revisionSheets`, `usageEvents`),
   ou attendez que la console propose les liens « créer l'index » au premier usage de chaque écran.

> Sans les index composites, les listes de leçons/messages et les badges de messages non lus renverront une erreur.

### 3. Activer les providers Auth

Console → Authentication → Sign-in method : **E-mail/Mot de passe** doit être activé (déjà le cas sur le projet
`llcer-revise`). Les domaines OAuth ne sont pas nécessaires (pas de connexion Google).

### 4. Seed (administrateur + données de démonstration)

```bash
npm install
npm run seed
```

Crée : les paramètres du site, le compte **administrateur fondateur** (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`),
un étudiant de démonstration, 3 catégories (Grammaire, Version, Thème), 4 groupes, 4 leçons en markdown et quelques
messages. Le script est idempotent (relançable).

> Sinon : **le premier compte créé sur la plateforme devient automatiquement administrateur** (bootstrap atomique via
> `settings/bootstrap`, cf. ARCHITECTURE.md).

### 5. Lancer l'application

```bash
npm run dev      # http://localhost:3000
```

Comptes de démonstration (à changer après la première connexion) :

| Rôle | Email | Mot de passe |
| --- | --- | --- |
| Admin | `admin@llcer.fr` | `Admin1234!` |
| Étudiant | `etudiant@llcer.fr` | `Etudiant1234!` |

---

## Fonctionnalités (MVP)

- **Auth** : inscription avec liste de domaines autorisée (configurable) + mode « validation par un administrateur »,
  réinitialisation de mot de passe, suspension (lecture seule) et bannissement (déconnexion forcée).
- **Catégories & groupes créés par les étudiants** : répertoires avec recherche, création avec **anti-doublon**
  (normalisation casse/accents/espaces + distance de Levenshtein, proposition d'aller à l'existant), adhésion en un clic,
  propriété transférable, reprise par l'admin en cas de départ.
- **Leçons** : éditeur markdown avec barre d'outils et aperçu en direct (rendu React assaini par construction — aucun
  HTML brut), tags, sous-catégories (1 niveau), épinglage (3 max), recherche titre + contenu, marqueur « modifiée ».
- **Pièces jointes** : fichiers joints aux leçons (PDF, Word, PowerPoint, OpenDocument, TXT — 20 Mo max, 10 par leçon),
  stockés en blocs dans Firestore (aucun coût Firebase Storage requis), accès protégé par les règles de sécurité,
  téléchargement avec progression, suppression par l'auteur / propriétaire / admin, compteur visible sur les fiches.
- **Discussions** : chat par groupe/sous-catégorie + chat global, temps réel (listeners Firestore), édition/suppression
  avec marqueurs, modération par le propriétaire du groupe et l'admin, badges de messages non lus.
- **Fiches IA (gratuit + BYOK)** : deux moteurs au choix dans « Nouvelle fiche ».
  **Gratuit** : clé Z.ai du site côté serveur, modèle **GLM-4.7 Flash**, limites par compte (5/heure et 10/jour par
  défaut) et quota partagé par la classe (10/minute et 100/jour par défaut), réglables par variables d'environnement.
  **BYOK** : fournisseurs **OpenAI**, **Anthropic**, **Z.ai (GLM)**, **TokenHarbor** (compatible OpenAI),
  **personnalisé** (Ollama, vLLM, LM Studio). Clé chiffrée côté serveur (AES-256-GCM, HKDF par utilisateur), proxy
  serveur (aucune clé côté navigateur après saisie), génération en streaming markdown, 4 modèles de fiche,
  enregistrement/copie/téléchargement, régénération, limite 10 générations/heure. **Sources** : leçons sélectionnées **+ leurs pièces jointes** — le texte des
  PDF (couche texte), DOCX, ODT, PPTX et TXT est extrait côté serveur au moment de la génération (les .doc/.ppt/.odp
  binaires et les PDF sans couche texte sont signalés comme non extractibles) ; les fichiers utilisés ou ignorés sont
  affichés avant le contenu généré.
- **Administration** : utilisateurs (statuts, adhésions, export RGPD, suppression/anonymisation), contenu (leçons,
  messages, sous-catégories — masquer/restaurer/supprimer avec motif), structure (renommer, réordonner, verrouiller,
  archiver, fusionner, supprimer avec réaffectation, transférer), statistiques (DAU/WAU/MAU, séries quotidiennes,
  activité par catégorie/groupe, export CSV), paramètres du site, journal d'audit complet.

## Phase 2 (prévue)

Pièces jointes (images/PDF), mentions @, signalements, modérateurs de groupe, notifications, recherche multi-groupes,
filtre de mots, LaTeX dans les leçons, préréglages Anthropic/TokenHarbor enrichis.

---

## Déploiement

```bash
npm run build && npm start        # Node (Vercel, Railway, VPS, Docker…)
```

- Variables d'environnement requises : les 6 `NEXT_PUBLIC_FIREBASE_*` + `APP_ENCRYPTION_KEY`.
  Pour activer la génération gratuite en production, ajoutez aussi `GLM_API_KEY` (et éventuellement les `SITE_AI_*`)
  dans les variables d'environnement de l'hébergeur (Vercel) — jamais dans le dépôt.
- Les routes `/api/ai/*` doivent tourner côté serveur Node (runtime Node.js, déjà configuré) — pas d'edge runtime.
- La mesure d'audience est **first-party** (événements Firestore) : aucun traceur tiers, `getAnalytics` n'est pas initialisé.
- Rétention RGPD : événements bruts 12 mois ; suppression de compte = effacement du profil, des adhésions, des fiches
  et de la clé IA, anonymisation des leçons/messages (conservés pour la continuité des discussions).

## Scripts

| Commande | Description |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm run build` / `npm start` | Build et service de production |
| `npm run seed` | Admin + données de démonstration (idempotent) |

## Structure du dépôt

```
firestore.rules            Règles de sécurité Firestore (à déployer)
firestore.indexes.json     Index composites (à déployer)
firebase.json              Configuration CLI Firebase
scripts/seed.mjs           Seed (admin bootstrap + démo)
src/app/                   Pages (App Router) + routes API /api/ai/*
src/components/            UI kit, chat, éditeur de leçons, onglets admin
src/contexts/auth.tsx      Session, profil, réglages publics, bootstrap admin
src/lib/                   Accès données (store), types, utilitaires, rendu markdown
src/server/                Vérification de jeton, chiffrement AES-GCM, proxy IA, rate limiting
```

Voir [ARCHITECTURE.md](./ARCHITECTURE.md) pour le modèle de données et les décisions clés.
