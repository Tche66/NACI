# NACI — SaaS de prédictions Loto Bonheur

NACI est maintenant une application multi-utilisateurs :

- page publique à `/` ;
- inscription et connexion par **numéro de téléphone + mot de passe** à `/login.html` (ou `/login`), **sans OTP/SMS** ;
- application privée à `/app.html` (ou `/app`) ;
- administration à `/admin.html` (ou `/admin`) ;
- moteur de prédiction partagé par tous les comptes ;
- paris, budget quotidien et historique de jeu isolés par utilisateur dans `data/users/<userId>/mes_paris.json`.

## Lancer le projet

```bash
npm install
npm start
```

Par défaut, le serveur écoute sur le port `3000` (modifiable avec `PORT`).

## Premier administrateur

Définissez le numéro de téléphone du propriétaire avant son inscription, par exemple :

```bash
NACI_ADMIN_PHONES=+2250700000000 npm start
```

Puis inscrivez-vous avec ce numéro. Le compte recevra automatiquement le rôle `admin` et aura accès à `/admin.html`. Les anciennes variables `NACI_ADMIN_EMAILS` restent acceptées pour les comptes historiques créés par e-mail.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `PORT` | Port HTTP du serveur (défaut : `3000`). |
| `NACI_AUTH_SECRET` | Secret de signature des sessions. En production, définissez une valeur longue et aléatoire. Sans cette variable, le serveur génère/persiste un secret local dans `.auth_secret`. |
| `NACI_ADMIN_PHONES` | Liste de numéros de téléphone séparés par des virgules promus administrateurs à l'inscription/connexion. `NACI_ADMIN_EMAILS` est conservé en compatibilité avec les anciens comptes e-mail. |
| `NACI_ALLOW_DEMO_PREMIUM=true` | Autorise l'activation Premium de démonstration depuis l'application. En développement (`NODE_ENV` différent de `production`), elle est déjà autorisée. Brancher ensuite un vrai prestataire de paiement. |
| `NODE_ENV=production` | Recommandé en production : active le cookie `Secure`. |

## Plans fonctionnels

### Gratuit

- prédictions **du jour uniquement** et heures ★ ;
- Mon Jeu, budget quotidien et bilan personnel, limité à **5 paris créés par jour** ;
- alertes de nouvelles heures ★ ;
- backtest automatique intégré aux prédictions.

### Premium

- prédictions des jours suivants (les 7 jours de l’interface) ;
- paris illimités par jour ;
- simulateur de backtest personnalisé via `/api/backtest-custom` ;
- paires fortes via `/api/paires/:jour` ;
- couverture statistique via `/api/couverture/:jour` ;
- analyses avancées de performance via `/api/performance` ;
- fréquences, distribution et état d’apprentissage (`/api/frequence`, `/api/distribution`, `/api/learn-state`).

Les endpoints Premium renvoient `402 Payment Required` pour un compte gratuit.

### Administration

Les routes admin suivantes nécessitent le rôle `admin` :

- `/api/admin/stats`
- `/api/admin/users`
- `/api/admin/set-plan`
- entraînement du bot et du réseau de neurones ;
- sauvegarde globale des prédictions ;
- actualisation manuelle des résultats.

## Données locales à protéger

Les fichiers suivants contiennent des données privées ou des secrets et sont ignorés par Git :

- `users.json` (comptes par numéro de téléphone et hachages de mots de passe scrypt) ;
- `.auth_secret` (secret de session local) ;
- `data/users/` (paris et budgets par utilisateur) ;
- `mes_paris.json` (ancien format mono-utilisateur).

Pour une exploitation SaaS réelle, il faudra ensuite migrer ces fichiers JSON vers une base de données transactionnelle et brancher un prestataire de paiement (par exemple Stripe ou un opérateur mobile-money adapté au marché).

## Vérifications rapides

Après démarrage, vous pouvez tester :

```bash
curl -s http://localhost:3000/api/status
curl -s http://localhost:3000/api/predictions/1
```

Le deuxième appel doit renvoyer `401` sans session. Après inscription dans le navigateur, il doit renvoyer les prédictions partagées, tandis que `/api/mes-paris` ne contiendra que les paris du compte connecté.
