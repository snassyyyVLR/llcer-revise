# ARCHITECTURE — LLCER Revise

Décisions d'architecture, modèle de données et mécanismes de sécurité. Complément du `README.md`.

## 1. Choix de stack et contraintes

- **Firebase (Auth + Firestore) au lieu de Prisma/PostgreSQL/Auth.js** : le propriétaire a fourni une configuration
  Firebase avec Auth et Firestore activés — c'est l'override explicite de la stack suggérée. Tout le modèle relationnel
  du cahier des charges est mappé sur des collections Firestore (§2).
- **Pas de Firebase Admin SDK** : aucune clé de compte de service n'est disponible (et elles ne doivent pas être
  committées). Toutes les écritures passent par le SDK client **soumises aux règles de sécurité** — la vraie frontière
  de sécurité est `firestore.rules`. Les routes API serveur (proxy IA) utilisent l'API REST Firestore **avec le jeton
  ID de l'appelant**, donc également soumises aux règles.
- **Bootstrap admin sans privilège serveur** : le premier utilisateur qui réclame `settings/bootstrap` (batch atomique
  `bootstrap.adminUid = moi` + `users/{moi}.role = admin`) devient administrateur. La règle d'update n'accepte le
  passage à `admin` que si `getAfter(settings/bootstrap).adminUid == moi()` — une seule requête gagne, pas de course.
  Le script de seed fait la même opération pour `SEED_ADMIN_EMAIL`.
- **Statut admin invariable + auto-réparation** : le rôle ne peut jamais être réécrit vers `member` (aucune règle ne
  l'autorise, même à un admin). Si le doc utilisateur du fondateur est recréé sans le rôle (suppression RGPD, reset),
  le client le détecte via `settings/bootstrap.adminUid` et le rétablit automatiquement (`user.adminRestore` audit) ;
  le filet de sécurité de création de profil passe par une **transaction** (lecture serveur fiable) pour ne jamais
  écraser un doc existant.
- **Bannissement sans Admin SDK** : Firebase Auth ne peut pas désactiver un compte côté serveur. `banned` déclenche une
  déconnexion immédiate côté client + un refus total des règles (lecture/écriture), ce qui rend le compte inutilisable.
- **Chat temps réel** : listeners Firestore `onSnapshot` (temps quasi réel, plus léger qu'un re-polling de 20 docs toutes
  les 4 s). Le cahier des charges autorisait un polling 3–5 s ; onSnapshot est l'équivalent Firebase plus performant.
- **Analytics** : exclusivement **first-party** — collection `usageEvents` agrégée côté client dans l'onglet
  Statistiques. `getAnalytics` (Firebase/Google) n'est volontairement **pas** initialisé, conformément au §3.8 du
  cahier des charges.

## 2. Modèle de données (collections Firestore)

| Collection | Doc ID | Champs clés |
| --- | --- | --- |
| `users` | uid | email, name, role (`admin`\|`member`), status (`active`\|`pending`\|`suspended`\|`banned`), createdAt, lastActiveAt, readState (map groupId/global → timestamp) |
| `settings/public` | fixe | siteName, allowlistDomains, approvalMode, selfServiceCategories, selfServiceGroups, aiEnabled, globalChatEnabled |
| `settings/bootstrap` | fixe | adminUid, claimedAt |
| `announcements` | auto | title, body, level (`info`\|`moyen`\|`critique`), active, createdBy, createdByName, createdAt, updatedAt, expiresAt? — **bandeau d'annonce du site** (3 niveaux : bleu / orange / rouge) |
| `categories` | auto | name, slug (unique), description, ownerId, ownerName, position, isLocked, isArchived, groupCount, lastActivityAt |
| `groups` | auto | categoryId, categoryName (dénorm.), name, slug (unique **par catégorie**), description, ownerId, ownerName, position, isLocked, isArchived, memberCount (indicatif), lastActivityAt |
| `memberships` | `{uid}_{groupId}` | userId, groupId, categoryId, role (`member`\|`owner`), joinedAt — **unicité (user, group) par construction de l'ID** |
| `subcategories` | auto | groupId, name, slug, position (profondeur max 1, garantie par le modèle) |
| `lessons` | auto | groupId, subcategoryId (null), authorId, authorName (dénorm.), title, bodyMd, tags, isPinned, createdAt, editedAt, deletedAt, deletedBy, deleteReason |
| `groupMessages` | auto | groupId, subcategoryId (null), authorId, authorName, body, createdAt, editedAt, deletedAt, deletedBy, deleteReason |
| `globalMessages` | auto | authorId, authorName, body, createdAt, editedAt, deletedAt, deletedBy, deleteReason |
| `revisionSheets` | auto | userId (privé), title, sourceRefs, sourceFiles? (réf. pièces jointes utilisées comme sources IA), template, model, contentMd, createdAt, updatedAt |
| `apiCredentials` | uid | provider, baseUrl, model, keyHint (4 derniers caractères), ciphertext/iv/tag (AES-256-GCM), updatedAt — **lisible uniquement par son propriétaire** |
| `auditLog` | auto | actorId, actorName, action, targetType, targetId, targetLabel, reason, createdAt — **append-only** (pas d'update/delete en règles) |
| `usageEvents` | auto | userId, type (`session`, `signup`, `lesson_create`, `message_post`, `global_message_post`, `ai_generate`, `join_group`), groupId?, categoryId?, createdAt — **lecture admin uniquement** |

**Slug & anti-doublon** : `slugify` normalise (NFD, suppression des accents, minuscules), collisions résolues par
suffixe `-2`, `-3`. À la création, comparaison avec les noms existants au même niveau : égalité normalisée, inclusion,
ou distance de Levenshtein ≤ max(2, 20 %) → avertissement avec « Aller à l'existant / Créer quand même ».

**Compteurs dénormalisés** : `groupCount` (catégories) et `lastActivityAt` (maintenu à chaque publication).
**`memberCount` n'est PAS fiable** (non maintenu par les membres : les règles refusent d'écrire dans `groups` ; il
dérive aussi après fusions/déplacements qui ne touchent que `categoryId`) : **aucun affichage ne doit s'y fier** — les
pages utilisent des requêtes `getCountFromServer` (`useMemberCounts`, rafraîchies toutes les 60 s) et comptent les
groupes depuis l'abonnement live (hors archivés). Les champs restent tolérés à la lecture (fallback historique).

## 3. Sécurité (`firestore.rules`)

Principe : **authentifié ≠ autorisé**. Points clés :

- Helpers : `isActive()` (profil `active`), `isAdmin()`, `canManageGroup(gid)` (admin **ou** propriétaire du groupe),
  `canManageCategory(cid)` (admin **ou** propriétaire de la catégorie), `isMemberOf(gid)` (existence du doc
  `memberships/{uid}_{gid}`).
- Contenu de groupe (leçons, messages) : **création réservée aux membres** du groupe (ou propriétaire/admin) ;
  **édition par l'auteur** uniquement sur ses champs de contenu ; **modération** (épingler, masquer, restaurer)
  réservée au propriétaire du groupe et à l'admin (liste blanche de champs via `diff().affectedKeys().hasOnly(...)`).
- Chat global : création conditionnée à `globalChatEnabled` ; modération par l'admin seulement.
- `announcements` : lecture pour tous les connectés (bandeau), **écriture admin uniquement** avec validation du titre,
  du corps et du niveau (`info`/`moyen`/`critique`). Les niveaux info/moyen sont masquables par l'étudiant (localStorage,
  clé `id+updatedAt` re-affichée après modification) ; le niveau critique est **non masquable** et reste visible jusqu'à
  désactivation ou expiration (`expiresAt`, fin de journée). Max 3 annonces affichées simultanément, les plus critiques
  d'abord. Toute écriture passe par le journal d'audit (`announcement.*`).
- `revisionSheets` et `apiCredentials` : accès **strictement personnel** — l'admin ne peut pas lire les fiches ni les
  clés des étudiants (exigence §3.6).
- `usageEvents` : lecture admin (source des statistiques), écriture limitée à ses propres événements,
  **pas d'update/delete**.
- `auditLog` : lecture admin, création signée (`actorId == auth.uid`), **append-only**.
- Users : un utilisateur ne peut modifier que `name`, `readState`, `lastActiveAt` (liste blanche de champs) — le statut
  est réservé à l'admin ; le rôle ne peut que passer à `admin` (par un admin ou par le fondateur via le bootstrap,
  cf. §1) et **jamais** revenir à `member` : une fois attribué, le statut admin est invariant côté règles.
- **Rate limiting** : les règles Firestore ne peuvent pas limiter le débit. Couverture MVP :
  - `/api/ai/generate` : 10/h/utilisateur en BYOK ; en mode gratuit (clé du site) : 5/h et 10/jour par utilisateur,
    10/minute et 100/jour pour tout le site (variables `SITE_AI_USER_*` / `SITE_AI_GLOBAL_*`), plus 30 requêtes/minute
    par utilisateur toutes modes ; `/api/ai/test` : 5/15 min, `/api/ai/credentials` : 10/15 min, `/api/ai/config` :
    60/min (limiteur en mémoire côté serveur, donc par instance — le quota Z.ai du compte reste le garde-fou ultime) ;
  - Firebase Auth applique sa propre protection anti-enumeration/anti-bruteforce ;
  - création de catégories/groupes : garde-fou côté client (dialogue avec confirmation) — limitation serveur en phase 2
    (documentée comme limite connue).

## 4. Clés IA (gratuit site + BYOK) — flux

0. **Mode gratuit (clé du site)** : `GLM_API_KEY` (Z.ai) est lue uniquement côté serveur par `siteAiConfig()` et
   n'est jamais renvoyée au client (`GET /api/ai/config` n'expose que disponibilité, modèle et limites). Le corps de
   `POST /api/ai/generate` porte `mode: "site"` ; le serveur consomme alors les quotas (par utilisateur + globaux)
   juste avant l'appel fournisseur et les restitue si rien n'a été émis. Le modèle `glm-4.7-flash` est appelé avec
   `thinking: { type: "disabled" }`, `max_tokens: 4096` et 2 tentatives sur erreur transitoire (429/502/503/504).
   Sans `GLM_API_KEY`, le mode gratuit est indisponible (503) et le BYOK reste seul disponible. Le mode par défaut du
   client est « site » s'il est disponible, sinon « byok ».
1. **Saisie** : Profil → IA. Le navigateur envoie la clé une seule fois (HTTPS) à `PUT /api/ai/credentials`.
2. **Vérification** : la route valide le jeton ID via Identity Platform (`accounts:lookup`) et refuse les comptes
   non `active`.
3. **Chiffrement** : AES-256-GCM avec clé dérivée `HKDF-SHA256(APP_ENCRYPTION_KEY, salt=uid, info="llcer-byok-v1")`.
   Stockage : `ciphertext`, `iv`, `tag` base64 dans `apiCredentials/{uid}` + `keyHint` (••••1234).
4. **Décryption** : uniquement en mémoire des routes `/api/ai/test` et `/api/ai/generate`. Jamais journalisée, jamais
   renvoyée au client, jamais lisible par l'admin (règles) ni incluse dans les analytics.
5. **Génération** : `POST /api/ai/generate` → re-lit les leçons sources **et leurs pièces jointes** via l'API REST
   Firestore **avec le jeton de l'appelant** (les règles s'appliquent), extrait le texte des fichiers (PDF/DOCX/ODT/PPTX/TXT
   via `unpdf` + `fflate`, plafonds : 12 000 car./leçon, 14 000 car./fichier, 24 000 car. leçons + 36 000 car. fichiers),
   construit le prompt (4 templates FR), appelle le fournisseur en **streaming** et relaie les deltas en `text/plain`.
   Les fichiers utilisés ou ignorés (PDF scanné, .doc binaire, fichier illisible…) sont renvoyés dans l'en-tête
   `x-ai-sources` et affichés dans l'UI sans polluer la fiche enregistrée. Les erreurs Firestore REST sont
   typées (`FirestoreApiError` : statut + détail Google) et traduites en messages français précis au lieu d'un
   « accès refusé » générique. Erreurs fournisseur traduites en français (clé invalide, quota, timeout, désactivé par
   l'admin, limite horaire).
6. **Anthropic** : traduction automatique vers l'API Messages (`x-api-key`, `anthropic-version`, SSE
   `content_block_delta`). Les fournisseurs OpenAI-compatible (OpenAI, TokenHarbor, Ollama/vLLM/LM Studio) passent par
   `/chat/completions` avec `stream: true`.
7. Annulation : bouton « Arrêter » (AbortController) côté client, `req.signal` côté serveur.

## 5. Suppression sans perte (`never silently destroy student work`)

- **Suppression de catégorie (admin)** : assistant listant chaque groupe — *déplacer* vers une catégorie cible ou
  *archiver* — puis suppression du document catégorie. Les groupes archivés restent en base (masqués, restaurables).
- **Suppression de groupe (admin)** : leçons et messages passent en **suppression logique** (`deletedAt`, `deletedBy`,
  motif), sous-catégories et adhésions supprimées, document groupe supprimé. Tout est restaurable via l'onglet Contenu.
- **Fusion** : les documents enfants sont déplacés (batch), les collisions de slug recalculées, les adhésions
  fusionnées sans doublon, le document source supprimé — chaque fusion est journalisée.
- **Suppression de compte (RGPD)** : profil, adhésions, fiches, clés, événements supprimés ; leçons/messages
  **anonymisés** (« Utilisateur supprimé ») pour préserver le fil des discussions ; export JSON disponible avant
  suppression.

## 6. Décisions notables & limites connues

- **Fiches personnelles** : lisibles uniquement par leur propriétaire (pas de partage en MVP).
- **Recherche** : filtrage en mémoire des documents du groupe (limite 200 leçons / 150 messages chargés) — adapté à
  l'échelle d'une classe ; recherche plein-texte Firestore en phase 2.
- **Latence des compteurs** : adhésions affichées via requêtes count (rafraîchissement 60 s) — volontaire pour
  garantir l'intégrité sous règles.
- **`role`/`status`** : stockés dans `users/{uid}` (pas de custom claims, nécessiterait l'Admin SDK). Les règles
  re-valident à chaque accès ; un changement de statut est appliqué en temps réel (onSnapshot).
- **Événements bruts** : agrégés à la volée sur 35 jours glissants (pagination 800 max × 8) — suffisant pour une
  classe ; agrégats quotidiens en collection dédiée si la plateforme grandit.
- **Seed & règles** : le seed s'exécute comme un simple client authentifié : déployer d'abord `firestore.rules`
  (README, étape 2).
