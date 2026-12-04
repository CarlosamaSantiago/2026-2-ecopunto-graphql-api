# EcoPunto API · NestJS + GraphQL

Traducción a **GraphQL** del API REST de **EcoPunto** (Equipo Pandas): puntos de recolección de pilas, electrónicos y aceite usado en Cali, recolecciones a domicilio y EcoPuntos.

Taller Backend GraphQL · Computación en Internet III · 2026-2

**Integrantes:** Santiago Carlosama · Joshua · María José

> 📐 Arquitectura, mapeo con el enunciado y convenciones: **[ARCHITECTURE.md](./ARCHITECTURE.md)**

---

## 🚀 Arrancar en local

Requisitos: Node 22, pnpm (`corepack enable`), Docker Desktop. Mismos que el repo REST.

```bash
pnpm install
cp .env.example .env              # Mac / Git Bash
Copy-Item .env.example .env       # Windows PowerShell
pnpm db:up                        # Postgres en localhost:5434
pnpm start:dev                    # http://localhost:4100/graphql
```

Abran **http://localhost:4100/graphql** (Apollo Sandbox) y ejecuten:

```graphql
mutation {
  executeSeed
}
```

```graphql
mutation {
  login(input: { email: "camila@ecopunto.co", password: "Ecopunto123" }) {
    token
  }
}
```

Copien el token en _Headers_ → `Authorization: Bearer <token>`.

### Usuarios del seed

| Rol                       | Correo                 | Contraseña    |
| ------------------------- | ---------------------- | ------------- |
| admin (superadmin)        | `admin@ecopunto.co`    | `Ecopunto123` |
| operator                  | `operador@ecopunto.co` | `Ecopunto123` |
| citizen (usuario regular) | `camila@ecopunto.co`   | `Ecopunto123` |

## 📄 Operaciones y fragments

- `operations/fragments.graphql`: fragments reutilizables.
- `operations/0X-*.graphql`: queries y mutations de ejemplo por módulo.
- `operations/variables.example.json`: variables de ejemplo.
- `pnpm postman` genera `postman/ecopunto-graphql.postman_collection.json` con todo lo anterior.

## 🧪 Pruebas

```bash
pnpm test        # unitarias + validación de operations/ contra el schema
pnpm test:cov    # con cobertura
pnpm test:e2e    # supertest contra /graphql (necesita pnpm db:up)
```

| Tipo                        | Resultado                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Unitarias (`pnpm test`)     | 195 pruebas en 23 archivos, en verde                                                                             |
| Cobertura (`pnpm test:cov`) | **93 %** de líneas (el CI exige mínimo 80 %)                                                                     |
| E2E (`pnpm test:e2e`)       | 69 pruebas en 5 archivos (app, puntos, recolecciones, usuarios y sesión, y administración de usuarios), en verde |

Las unitarias también arman el schema completo con todos los resolvers y lo comparan con `src/schema.gql`, y validan cada archivo de `operations/` contra el schema.

## 📜 Scripts

| Script                                         | Qué hace                                    |
| ---------------------------------------------- | ------------------------------------------- |
| `pnpm start:dev`                               | API con recarga (regenera `src/schema.gql`) |
| `pnpm lint` · `pnpm format` · `pnpm typecheck` | calidad                                     |
| `pnpm db:up` · `db:down` · `db:reset`          | Postgres en Docker                          |
| `pnpm postman`                                 | regenera la colección de Postman            |

## 🛟 Problemas comunes

Ver la tabla del README del repo REST (mismos casos). Extra: si Apollo Sandbox no carga, prueben en otra pestaña o usen Postman.

---

## 📋 Entrega

📄 **Informe del proyecto:** [docs/INFORME.md](./docs/INFORME.md) (también en PDF: [docs/INFORME.pdf](./docs/INFORME.pdf)).

### Despliegue

- **API GraphQL:** https://2026-2-ecopunto-graphql-api-production.up.railway.app/graphql (abre Apollo Sandbox)
- **Salud del servicio:** https://2026-2-ecopunto-graphql-api-production.up.railway.app/health
- Desplegado en **Railway** con Postgres administrado. Las variables de producción (`DB_*`, `DB_SSL`, `JWT_SECRET`, `CORS_ORIGINS`, `SEED_ENABLED`) se configuran en el panel de Railway.
- Para tener datos de prueba en la nube, ejecutar `mutation { executeSeed }` y entrar con los usuarios del seed (tabla de arriba).

### Quién hizo qué

| Integrante | Módulos                                                                                                                                                                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Santiago   | Estructura del proyecto; autenticación (registro, login, JWT, logout); usuarios: lista, crear, modificar, eliminar y editar perfil (en paralelo con Joshua); pruebas e2e de usuarios y sesión; limpieza de los restos de 2FA y operaciones `User` y `UpdateProfile`; arreglo del merge que dejó `main` funcionando (PR #12); despliegue en Railway |
| Joshua     | Categorías, puntos de recolección (recomendador, CRUD, sello, entregas), direcciones, administración de usuarios (en paralelo con Santiago), pruebas de seguridad y schema, README e informe de entrega                                                                                                                                            |
| María José | Recolecciones (**Módulo 1**), EcoPuntos, cupones y canjes, notificaciones y seed de demo                                                                                                                                                                                                                                                           |

### Funcionalidades no alcanzadas

- **Suscripciones en tiempo real.** Las notificaciones se consultan con `notifications` y `unreadNotificationsCount`; no se implementó `Subscription` (WebSockets), así que el cliente tiene que volver a consultar.
- **Verificación en dos pasos (2FA).** No se portó a GraphQL: el equipo la retiró también del API REST y del front antes de la entrega.

### Dificultades encontradas

- **ESM en NestJS 12.** Los imports relativos llevan `.js` y las relaciones de TypeORM necesitan `Relation<T>` para no romper por imports circulares.
- **Tipos de GraphQL.** Una misma clase es entidad de TypeORM y `@ObjectType`; los campos sin `@Field` (contraseña, `tokenVersion`) no existen en el API, y hubo que crear tipos paginados (`PaginatedPickups`, `PaginatedUsers`...) porque GraphQL no acepta genéricos.
- **Errores uniformes.** Las excepciones de Nest llegan a GraphQL como errores genéricos; `formatGraphQLError` las traduce a `{ message, extensions: { code, statusCode } }` con mensajes en español.
- **Pasar del REST a GraphQL.** La lógica de los services se reutilizó del repo REST, pero cambian los DTO por Inputs, el usuario actual se toma con `@CurrentUser()` y los guards leen la petición desde el contexto de GraphQL.
- **Trabajo en paralelo.** Tres personas tocando el seed, el `app.module` y el schema generado; se resolvió con ramas por módulo y PR hacia `develop`.
