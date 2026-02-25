# Load Balancer - Backlog

> Objectif : comprendre le failure handling, pas refaire HAProxy.
> Contrainte : ~1h/jour semaine, ~6h weekend.

---

## Scope

### Obligatoire
- Reverse proxy
- Round robin
- Timeout
- Retry simple
- Active + passive health checks
- Logging propre
- Graceful shutdown
- Basic load test (autocannon)

### Optionnel
- Metrics counter par backend (req/sec, erreurs)
- Rien d'autre.

---

## Day 1 - Comprendre les bases & Design (~1h)

### Research (30min)
- [ ] Comprendre `http.createServer()` : comment Node reçoit une requête
- [ ] Comprendre `http.request()` : comment Node forward une requête
- [ ] Tester un mini proxy brut en ~10 lignes (juste forward, rien d'autre)

### Design (30min)
- [ ] Écrire l'architecture simplifiée (schéma ou texte)
- [ ] Lister les edge cases qu'on devra gérer :
  - Backend timeout
  - Backend returns 5xx
  - Backend unreachable (ECONNREFUSED)
  - Backend lent
  - Tous les backends down

> Ne pas sur-rechercher. Le reste s'apprend en codant.

**Deliverable :** Mini proxy fonctionnel + architecture documentée

**Decision Log :**
- _Pourquoi Node ? →_
- _Pourquoi pas de framework HTTP ? →_

---

## Day 2 - Reverse Proxy propre (~1h)

### Implementation
- [ ] Créer la classe `LoadBalancer` avec `http.createServer()`
- [ ] Écouter sur le port configuré
- [ ] Forward request vers un seul backend via `http.request()`
- [ ] Copier les headers client → backend
- [ ] Pipe le body client → backend
- [ ] Pipe la response backend → client
- [ ] Ajouter logging basique (method, path, status, durée)

### Tests manuels
- [ ] Démarrer un backend sur port 3001
- [ ] `curl http://localhost:8080/` → vérifier la réponse du backend
- [ ] `curl -X POST -d '{"test":true}' http://localhost:8080/` → vérifier body
- [ ] Vérifier que les headers sont préservés

**Deliverable :** Proxy fonctionnel vers un seul backend avec logs

**Decision Log :**
- _Pourquoi `pipe()` et pas `await` le body ? →_

---

## Day 3 - Round Robin (~1h)

### Implementation
- [ ] Ajouter le tableau de backends
- [ ] Ajouter l'index courant
- [ ] Implémenter `getNextBackend()` avec modulo
- [ ] Gérer le cas : liste de backends vide → 503

### Tests manuels
- [ ] Démarrer 3 backends (3001, 3002, 3003)
- [ ] `for i in {1..10}; do curl http://localhost:8080/; echo; done`
- [ ] Vérifier la distribution uniforme dans les logs
- [ ] Tester avec 0 backends configurés → 503

**Deliverable :** Traffic distribué équitablement

**Decision Log :**
- _Pourquoi round-robin et pas random ? →_
- _Est-ce que l'index round-robin peut poser problème sous forte concurrence ? → Non, car JS event loop est single-threaded, mais c'est du mutable state — à documenter_

---

## Day 4 - Timeout & Retry simple (~1h)

### Implementation
- [ ] Ajouter timeout sur `http.request()` avec `setTimeout` + `req.destroy()`
- [ ] Implémenter retry :
  - Max retries = `backends.length` (on essaie chaque backend une fois)
  - Skip le backend déjà tenté
  - Si tous échouent → retourner 502
- [ ] Logging : log chaque retry avec raison (timeout, error, 5xx)

### Règles V1 (garder simple)
- Pas d'exponential backoff
- Pas de retry budget
- Pas de retry sur les mêmes backends
- Timeout = valeur fixe (ex: 2000ms)

### Tests manuels
- [ ] Kill un backend mid-request → vérifier retry vers un autre
- [ ] Ajouter un `setTimeout(5000)` dans un backend → vérifier timeout
- [ ] Kill tous les backends → vérifier 502 propre
- [ ] Vérifier que le même backend n'est jamais retry 2 fois

**Deliverable :** Retry automatique sur failure, 502 quand tout est down

**Decision Log :**
- _Pourquoi timeout 2s ? →_
- _Pourquoi max retry = nombre de backends ? →_

---

## Day 5 - Health Checks : Active + Passive (~1h)

### Passive Health Checks (dans le request flow)
- [ ] Si un backend retourne timeout → marquer unhealthy immédiatement
- [ ] Si un backend retourne ECONNREFUSED → marquer unhealthy immédiatement
- [ ] `getNextBackend()` skip les backends unhealthy
- [ ] Si aucun backend healthy → retourner 503

> C'est la distinction senior : le passive health check réagit en temps réel,
> pas besoin d'attendre le prochain tick du timer.

### Active Health Checks (background timer)
- [ ] Créer `HealthChecker` avec `setInterval`
- [ ] Envoyer GET `/health` à chaque backend
- [ ] Si status 200 → marquer healthy (même s'il était unhealthy)
- [ ] Si erreur/timeout → marquer unhealthy
- [ ] Le health checker est le seul moyen de remettre un backend healthy

### Tests manuels
- [ ] Démarrer tous les backends → tous healthy
- [ ] Kill un backend → vérifier qu'il est marqué unhealthy immédiatement (passive)
- [ ] Vérifier que le traffic ne va plus vers ce backend
- [ ] Redémarrer le backend → attendre le health check interval
- [ ] Vérifier qu'il revient en rotation (active)
- [ ] Kill tous les backends → vérifier 503

**Deliverable :** Health checking complet (active + passive)

**Decision Log :**
- _Pourquoi health check interval = 5s ? →_
- _Pourquoi séparer active et passive ? →_

---

## Day 6 - Graceful Shutdown + Logging propre (~1h)

### Graceful Shutdown
- [ ] Intercepter `SIGTERM` et `SIGINT`
- [ ] Arrêter d'accepter de nouvelles connexions (`server.close()`)
- [ ] Laisser les requêtes en cours finir (tracker les connexions actives)
- [ ] Timeout de shutdown (ex: 10s) → force exit si requêtes toujours en cours
- [ ] Arrêter le health checker
- [ ] Log propre : "Shutting down gracefully..."

### Logging propre
- [ ] Format consistant : `[timestamp] [level] message`
- [ ] Log chaque requête : method, path, backend choisi, status, durée
- [ ] Log les events importants : backend unhealthy, retry, shutdown
- [ ] Pas de `console.log` en vrac

### Tests manuels
- [ ] Envoyer une requête lente + `kill -SIGTERM <pid>` en parallèle
- [ ] Vérifier que la requête en cours finit
- [ ] Vérifier que les nouvelles requêtes sont refusées
- [ ] Vérifier que le process exit proprement

**Deliverable :** Shutdown propre + logs exploitables

**Decision Log :**
- _Pourquoi timeout de shutdown 10s ? →_

---

## Weekend - Refactor, Load Test, Blog (~6h)

### Refactoring (1.5h)
- [ ] Clean les classes : `LoadBalancer`, `HealthChecker`
- [ ] Types TypeScript propres partout
- [ ] Extraire les constantes (timeouts, intervals) dans la config
- [ ] Nettoyer le code mort
- [ ] Vérifier la gestion d'erreurs partout

### Load Test avec autocannon (1.5h)
- [ ] Installer : `npx autocannon http://localhost:8080`
- [ ] Mesurer en direct sur un backend :
  - req/sec
  - latency (p50, p99)
- [ ] Mesurer via le load balancer :
  - req/sec
  - latency (p50, p99)
- [ ] Comparer les deux résultats
- [ ] Mesurer le CPU usage pendant le test
- [ ] Tester avec un backend down pendant le load test
- [ ] Documenter les résultats

### Failure Simulation complète (1h)
- [ ] Kill un backend pendant du traffic → vérifier recovery
- [ ] Kill tous les backends → vérifier 503 + recovery quand ils reviennent
- [ ] Backend qui répond très lentement (5s) → vérifier timeout + retry
- [ ] Backend qui retourne 500 → documenter le comportement
- [ ] Envoyer 1000 requêtes concurrentes → vérifier stabilité
- [ ] SIGTERM pendant du traffic → vérifier graceful shutdown

### Blog post (2h)
- [ ] Structure du blog :
  1. Pourquoi un load balancer est simple en happy path
  2. Pourquoi ça devient compliqué quand ça casse
  3. Ce qui m'a surpris
  4. Les limites de mon implémentation
  5. Ce que font NGINX/Envoy en plus
- [ ] Inclure les résultats du load test (chiffres concrets)
- [ ] Inclure les architecture decisions et les "pourquoi"
- [ ] Pas un tuto. Une analyse.

**Deliverable :** Code propre + benchmarks + blog post

---

## Concurrency Model (à documenter dans le blog)

Points à poser noir sur blanc :

- Node est **single-threaded**
- Mais l'I/O est **non bloquant**
- Chaque requête est traitée de manière **async**
- Aucun shared state concurrent sauf le tableau `backends` et l'index round-robin
- **Question clé** : est-ce que l'index round-robin peut poser problème sous forte concurrence ?
- **Réponse** : Non, car l'event loop JS garantit qu'un seul callback s'exécute à la fois. Mais c'est du mutable state — dans un autre langage (Go, Java), il faudrait un mutex.

> Documenter ça = senior thinking.

---

## Architecture Decisions Log

> Ce log est plus important que le code.
> Chaque jour, ajouter les décisions et leurs raisons.

| Jour | Décision | Pourquoi |
|------|----------|----------|
| Day 1 | ... | ... |
| Day 2 | ... | ... |
| Day 3 | ... | ... |
| Day 4 | ... | ... |
| Day 5 | ... | ... |
| Day 6 | ... | ... |

---

## Quick Reference : Commandes

```bash
# Démarrer les backends
npm run backends

# Démarrer le load balancer
npm run dev

# Test basique
curl http://localhost:8080/

# Test round-robin (10 requêtes)
for i in {1..10}; do curl http://localhost:8080/test; echo; done

# Kill un backend
lsof -i :3001
kill <PID>

# Redémarrer un backend
npx tsx src/backends/simple-backend.ts 3001

# Health check direct
curl http://localhost:3001/health

# Load test
npx autocannon -c 10 -d 10 http://localhost:8080

# Graceful shutdown test
kill -SIGTERM <lb-pid>
```
