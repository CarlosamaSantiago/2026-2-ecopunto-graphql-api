# Informe · EcoPunto API GraphQL

**Taller Backend GraphQL** · Computación en Internet III · Universidad Icesi · 2026-2\
**Equipo Pandas:** Santiago Carlosama · Joshua Sayur · María José

- **Repositorio:** https://github.com/CarlosamaSantiago/2026-2-ecopunto-graphql-api
- **API desplegada:** https://2026-2-ecopunto-graphql-api-production.up.railway.app/graphql
- **Salud del servicio:** https://2026-2-ecopunto-graphql-api-production.up.railway.app/health

---

## 1. Introducción

EcoPunto ayuda a los ciudadanos de Cali a reciclar pilas, aceite usado y electrónicos. Muestra los puntos de recolección más cercanos, permite agendar recolecciones a domicilio y premia cada entrega con EcoPuntos que se canjean por cupones.

En este taller tradujimos a **GraphQL** el API REST que construimos en el taller anterior (`2026-2-ecopunto-nestjs-api`), manteniendo sus funcionalidades. La lógica de negocio vive en los mismos _services_. Lo que cambia es la capa de entrada: los _controllers_ pasan a ser _resolvers_ (`@Query`, `@Mutation`), los DTO pasan a ser `@InputType` y cada entidad es a la vez tabla de TypeORM y `@ObjectType` de GraphQL.

**Tecnologías:** NestJS 12 (ESM) · GraphQL code-first con Apollo Server · TypeORM + PostgreSQL 16 · JWT con Passport · class-validator · Vitest + Supertest · GitHub Actions · Railway.

## 2. Cómo cumple el enunciado

| Requisito del enunciado                              | Cómo lo resolvimos                                                                                        |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Rol superadmin                                       | Rol `admin`                                                                                               |
| Rol usuario regular                                  | Rol `citizen` (además existe `operator`, el reciclador)                                                   |
| El superadmin crea, modifica y elimina usuarios      | `createUser`, `updateUser`, `removeUser`, protegidas con `@Auth(ValidRoles.admin)`                        |
| Cualquier autenticado ve la lista de usuarios        | Query `users` con `@Auth()`, paginada, con filtro por rol y búsqueda                                      |
| **Módulo 1**: CRUD de lo propio, el admin sobre todo | **Recolecciones (`Pickup`)**: `createPickup`, `pickups`, `pickup`, `updatePickup`, `removePickup`         |
| Vincular el Módulo 1 con el **Módulo 2**             | Cada recolección tiene `items[].category` (categoría de residuo), `address` (dirección) y `statusHistory` |
| Autenticación con JWT                                | `register` y `login` devuelven el token; todo lo demás va protegido                                       |
| Consultas y mutaciones                               | 17 queries y 31 mutations (sección 3)                                                                     |
| Fragments                                            | 12 fragments en `operations/fragments.graphql`, usados en todas las operaciones de ejemplo                |
| Manejo de errores                                    | `formatGraphQLError` (sección 6)                                                                          |
| Archivo para revisar las funcionalidades             | Colección de Postman `postman/ecopunto-graphql.postman_collection.json` y la carpeta `operations/`        |

## 3. Operaciones por módulo

**Permisos:** 🌐 público · 🔐 cualquier usuario autenticado · 🛠️ operador o admin · 👑 solo admin.

| Módulo                       | Queries                                                                           | Mutations                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Autenticación                | `me` 🔐                                                                           | `register` 🌐, `login` 🌐, `logout` 🔐                                                                                                    |
| Usuarios                     | `users` 🔐, `user` 🔐                                                             | `createUser` 👑, `updateUser` 👑, `removeUser` 👑, `updateProfile` 🔐                                                                     |
| Categorías de residuo        | `wasteCategories` 🔐, `wasteCategory` 🔐                                          | `createWasteCategory` 👑, `updateWasteCategory` 👑, `removeWasteCategory` 👑                                                              |
| Puntos de recolección        | `collectionPoints` 🔐, `collectionPoint` 🔐, `nearbyCollectionPoints` 🔐          | `createCollectionPoint` 👑, `updateCollectionPoint` 🛠️, `setCollectionPointVerified` 👑, `removeCollectionPoint` 👑, `registerDropOff` 🛠️ |
| Direcciones                  | `myAddresses` 🔐                                                                  | `createAddress`, `updateAddress`, `removeAddress`, `setDefaultAddress` 🔐                                                                 |
| **Recolecciones (Módulo 1)** | `pickups` 🔐, `pickup` 🔐                                                         | `createPickup` 🔐, `updatePickup` 🔐, `removePickup` 🔐, `updatePickupStatus` 🛠️, `assignPickupOperator` 👑                               |
| EcoPuntos y cupones          | `rewards` 🔐, `myRedemptions` 🔐, `myPointTransactions` 🔐, `myRewardsSummary` 🔐 | `redeemReward` 🔐, `createReward` 👑, `updateReward` 👑, `removeReward` 👑                                                                |
| Notificaciones               | `myNotifications` 🔐, `unreadNotificationsCount` 🔐                               | `markNotificationAsRead` 🔐, `markAllNotificationsAsRead` 🔐                                                                              |
| Datos de prueba              | —                                                                                 | `executeSeed` (solo con `SEED_ENABLED=true`)                                                                                              |

Detalles importantes:

- **`pickups`** cambia según el rol: el ciudadano ve las suyas, el operador las que tiene asignadas y el admin todas. Otro ciudadano que pida una recolección ajena recibe `NOT_FOUND`, para no revelar que existe.
- **`nearbyCollectionPoints`** es el recomendador: calcula la distancia con la fórmula de haversine, filtra por radio y categoría, y ordena primero los puntos verificados.
- **Máquina de estados de una recolección:** Agendada → En camino → Recogida → Entregada, y Cancelada desde los dos primeros. Una transición inválida responde `BAD_USER_INPUT`. Al llegar a **Entregada**, el ciudadano gana los EcoPuntos de cada categoría y recibe una notificación, todo en una sola transacción.
- **`redeemReward`** descuenta el saldo y genera un código `ECO-XXXX-XXXX`. Falla si no hay saldo o si el cupón está agotado.

## 4. Autenticación

1. **Registro y login.** `register` crea la cuenta con rol `citizen` y guarda la contraseña con bcrypt. `login` normaliza el correo (minúsculas y sin espacios), compara la contraseña y rechaza cuentas inactivas. Los dos devuelven `{ user, token }`.
2. **Token JWT.** Lleva el id, el correo, el nombre, los roles, y la versión de sesión (`tv`).
3. **Validación en cada petición.** `JwtStrategy` lee el header `Authorization: Bearer`, busca el usuario y rechaza el token si el usuario no existe, está inactivo o la versión de sesión ya no coincide.
4. **Logout real.** `logout` sube `tokenVersion` en la base de datos. Desde ese momento todos los tokens anteriores del usuario, en cualquier dispositivo, dejan de servir. Lo mismo pasa cuando el admin le cambia los roles o la contraseña a otro usuario, o lo desactiva.
5. **Campos ocultos.** La contraseña y `tokenVersion` no tienen `@Field`, así que no existen en el schema y no se pueden consultar.

## 5. Autorización

- **`@Auth(...roles)`** junta dos guards. `GqlAuthGuard` saca la petición del contexto de GraphQL y valida el JWT. `UserRoleGuard` revisa que el usuario tenga uno de los roles pedidos; si no, responde `FORBIDDEN`.
- **`@CurrentUser()`** entrega el usuario autenticado al resolver, o uno de sus campos.
- **Reglas que van en los services**, porque dependen de los datos y no solo del rol:
  - un admin no puede quitarse su propio rol admin ni eliminar su cuenta;
  - el dueño solo puede eliminar una recolección si está Agendada o Cancelada, y el admin siempre;
  - el operador solo edita los puntos que opera y solo registra entregas en ellos.

## 6. Manejo de errores y validaciones

Todos los errores salen con la misma forma, gracias a `src/common/graphql/format-error.ts`:

```json
{
  "message": "Recolección no encontrada",
  "extensions": { "code": "NOT_FOUND", "statusCode": 404 }
}
```

| HTTP de Nest | Código GraphQL                                                |
| ------------ | ------------------------------------------------------------- |
| 400          | `BAD_USER_INPUT` (incluye la lista de mensajes de validación) |
| 401          | `UNAUTHENTICATED`                                             |
| 403          | `FORBIDDEN`                                                   |
| 404          | `NOT_FOUND`                                                   |
| 409          | `CONFLICT` (por ejemplo, correo repetido)                     |
| 429          | `TOO_MANY_REQUESTS`                                           |

Cada `@InputType` se valida con class-validator, y todos los mensajes están en español. En producción no se envía el stacktrace.

## 7. Persistencia y seed

PostgreSQL 16 con TypeORM, 12 tablas: `users`, `waste_categories`, `collection_points`, `drop_offs`, `addresses`, `pickups`, `pickup_items`, `pickup_status_logs`, `rewards`, `redemptions`, `eco_point_transactions` y `notifications`. Los EcoPuntos funcionan como un libro contable: cada suma o resta queda en `eco_point_transactions`, dentro de la misma transacción que la cambia.

`mutation { executeSeed }` borra la base y carga los datos de prueba:

- 3 usuarios con clave `Ecopunto123`: `admin@ecopunto.co`, `operador@ecopunto.co` y `camila@ecopunto.co`
- 3 categorías de residuo (pilas, aceite y electrónicos) y 20 puntos de recolección reales de Cali
- 6 cupones
- la demo de Camila: direcciones, una recolección entregada, una agendada, su historial de EcoPuntos y sus notificaciones

## 8. Fragments y archivo de pruebas manuales

`operations/fragments.graphql` define 12 fragments reutilizables: `UserBasic`, `UserProfile`, `PageMetaFields`, `CategoryFields`, `PointCard`, `PointDetail`, `DropOffFields`, `AddressFields`, `PickupSummary`, `PickupDetail`, `RewardFields` y `NotificationFields`. Las operaciones de ejemplo de `operations/01-auth-users.graphql`, `02-points-addresses.graphql` y `03-pickups-rewards.graphql` los usan en lugar de repetir campos.

`pnpm postman` genera con esos archivos la colección `postman/ecopunto-graphql.postman_collection.json`, que es el archivo para revisar todas las funcionalidades.

## 9. Pruebas

| Tipo                        | Resultado                                   |
| --------------------------- | ------------------------------------------- |
| Unitarias (`pnpm test`)     | 195 pruebas en 23 archivos, todas en verde  |
| Cobertura (`pnpm test:cov`) | **93 %** de líneas; el CI exige mínimo 80 % |
| E2E (`pnpm test:e2e`)       | 69 pruebas en 5 archivos, todas en verde    |

- **Unitarias:** cubren los services de cada módulo con el repositorio simulado, los resolvers, el JWT, los guards, el decorador `@CurrentUser`, la configuración y el health check. Una prueba arma el schema completo con todos los resolvers y lo compara con `src/schema.gql`. Otra valida cada archivo de `operations/` contra el schema.
- **E2E:** levantan la app contra una base Postgres real y hacen peticiones a `/graphql` con Supertest. Hay una suite por módulo (app, puntos, recolecciones, y usuarios y sesión) más una suite complementaria de administración de usuarios. Prueban el flujo completo: login con cada rol, permisos (`FORBIDDEN` para el ciudadano en operaciones de admin), correo repetido (`CONFLICT`), logout que invalida el token, CRUD de recolecciones propias y del admin, transiciones de estado, EcoPuntos al entregar y canjes sin saldo o sin stock.

## 10. Despliegue e integración continua

- **GitHub Actions** (`.github/workflows/ci.yml`) corre en cada PR y en cada push a `develop` y `main`: lint, tipos, pruebas e2e con un Postgres de servicio, pruebas unitarias con el mínimo de cobertura, y build.
- **Railway** despliega la API con su Postgres administrado. Las variables de producción (`DB_*`, `DB_SSL`, `JWT_SECRET`, `CORS_ORIGINS`, `SEED_ENABLED`) se configuran en el panel de Railway.
- **Flujo de trabajo:** una rama por módulo, PR hacia `develop` con el CI en verde, y de `develop` a `main` para entregar.

## 11. Quién hizo qué

| Integrante | Aporte                                                                                                                                                                                                                                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Santiago   | Estructura del proyecto; autenticación (registro, login, JWT, logout); usuarios: lista, crear, modificar, eliminar y editar perfil (en paralelo con Joshua); pruebas e2e de usuarios y sesión; limpieza de los restos de 2FA y operaciones `User` y `UpdateProfile`; arreglo del merge que dejó `main` funcionando (PR #12); despliegue en Railway |
| Joshua     | Categorías, puntos de recolección (recomendador, CRUD, sello de verificado, entregas), direcciones; administración de usuarios (crear, modificar, eliminar y perfil, en paralelo con Santiago) con su suite e2e complementaria; pruebas de seguridad, configuración y del schema; README e informe de entrega                                      |
| María José | Recolecciones (Módulo 1), EcoPuntos, cupones y canjes, notificaciones y seed de demo                                                                                                                                                                                                                                                               |

## 12. Funcionalidades no alcanzadas

- **Suscripciones en tiempo real.** Las notificaciones se consultan con `myNotifications` y `unreadNotificationsCount`. No implementamos `Subscription` sobre WebSockets, así que el cliente tiene que volver a consultar para ver las nuevas.
- **Verificación en dos pasos (2FA).** No la portamos a GraphQL. El equipo la retiró también del API REST y del front antes de su entrega.

## 13. Dificultades encontradas

- **ESM en NestJS 12.** Los imports relativos llevan `.js` y las relaciones de TypeORM necesitan `Relation<T>`; sin eso, la app se rompe por imports circulares.
- **Una clase para dos mundos.** Cada entidad es tabla de TypeORM y tipo de GraphQL al mismo tiempo. Hubo que decidir campo por campo qué se expone con `@Field`, y crear tipos paginados concretos (`PaginatedPickups`, `PaginatedUsers`…) porque GraphQL no acepta genéricos.
- **Errores uniformes.** Apollo envuelve las excepciones de Nest como errores genéricos. Tuvimos que traducirlas con `formatGraphQLError` para que el cliente reciba un código claro y el mensaje en español.
- **Pasar del REST a GraphQL.** La lógica se reutilizó, pero los guards leen la petición desde el contexto de GraphQL, el usuario actual se toma con `@CurrentUser()` y los DTO se volvieron Inputs.
- **Trabajo en paralelo.** Tres personas tocando el seed, el `app.module` y el schema generado. Lo resolvimos con ramas por módulo y PR hacia `develop`, con el CI como filtro.
