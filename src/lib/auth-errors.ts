export function authErrorMessage(code: string): string {
  switch (code) {
    case "auth/invalid-email":
      return "Adresse email invalide.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Email ou mot de passe incorrect.";
    case "auth/email-already-in-use":
      return "Un compte existe déjà avec cette adresse email.";
    case "auth/weak-password":
      return "Mot de passe trop faible (6 caractères minimum).";
    case "auth/too-many-requests":
      return "Trop de tentatives. Réessayez dans quelques instants.";
    case "auth/network-request-failed":
      return "Erreur réseau. Vérifiez votre connexion.";
    default:
      return "Une erreur est survenue. Réessayez.";
  }
}
