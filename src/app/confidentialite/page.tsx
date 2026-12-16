import Link from "next/link";

export const metadata = { title: "Confidentialité — LLCER Revise" };

export default function ConfidentialitePage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold text-ink">Notice de confidentialité</h1>
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-slate-700">
        <p>
          LLCER Revise est une plateforme privée de révision pour la classe LLCER. Elle applique un principe de
          minimisation des données : seules les informations nécessaires au fonctionnement du service sont collectées.
        </p>
        <h2 className="pt-2 text-lg font-semibold text-ink">Données collectées</h2>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>Compte : nom affiché, email, dates d&apos;inscription et de dernière activité.</li>
          <li>Contenu publié : leçons, messages de groupe et du chat global, fiches de révision.</li>
          <li>Adhésions : les catégories et groupes que vous rejoignez.</li>
          <li>
            Mesure d&apos;audience first-party : événements d&apos;activité (connexions, publications, générations IA)
            agrégés pour les statistiques de la plateforme. Aucun traceur tiers.
          </li>
          <li>
            Clés IA (BYOK) : stockées chiffrées (AES-256-GCM, clé dérivée par utilisateur), jamais accessibles aux
            autres utilisateurs ni à l&apos;administrateur, exclues de toute analyse.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold text-ink">Conservation</h2>
        <p>
          Les événements d&apos;activité bruts sont conservés 12 mois. Le contenu que vous publiez reste visible tant
          que vous ne le supprimez pas (ou qu&apos;un modérateur ne le masque pas). La suppression d&apos;un compte
          efface profil, adhésions, fiches et clés ; les leçons et messages publiés sont anonymisés.
        </p>
        <h2 className="pt-2 text-lg font-semibold text-ink">Vos droits (RGPD)</h2>
        <p>
          Vous pouvez demander à tout moment l&apos;export de vos données ou la suppression de votre compte auprès de
          l&apos;administrateur de la plateforme.
        </p>
      </div>
      <p className="mt-8 text-sm">
        <Link href="/groupes" className="text-accent hover:underline">
          Retour à la plateforme
        </Link>
      </p>
    </div>
  );
}
