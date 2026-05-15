# HTTP API reference

Base URL: `**/api/v1**` (Vite dev proxy forwards `/api` to the backend).

## Authentication

- **Login**: `POST /auth/login` — body `{ "email", "password" }` → `{ token, user }`.  
- **Authenticated routes**: header `Authorization: Bearer <token>`.  
- **401**: invalid/missing token. **403**: wrong role.

## Health


| Method | Path      | Auth |
| ------ | --------- | ---- |
| GET    | `/health` | No   |


Response: `{ "status": "ok" }`.

## Auth


| Method | Path          | Auth |
| ------ | ------------- | ---- |
| POST   | `/auth/login` | No   |


**Example**

```http
POST /api/v1/auth/login
Content-Type: application/json

{"email":"admin@example.com","password":"********"}
```

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "1", "name": "Administrator", "email": "admin@example.com", "role": "admin" }
}
```

## Dashboard


| Method | Path                             | Roles            |
| ------ | -------------------------------- | ---------------- |
| GET    | `/dashboard/metrics?projectKey=` | admin, developer |


Optional `projectKey` filters metrics to one Jira project.

## Projects


| Method | Path                              | Roles             |
| ------ | --------------------------------- | ----------------- |
| GET    | `/projects`                       | all authenticated |
| POST   | `/projects`                       | admin             |
| POST   | `/projects/validate-jira`         | admin             |
| POST   | `/projects/:projectKey/engineers` | admin             |
| PATCH  | `/projects/:id`                   | admin             |
| DELETE | `/projects/:id`                   | admin             |


## Engineers (developers)


| Method | Path                                                      | Roles             |
| ------ | --------------------------------------------------------- | ----------------- |
| GET    | `/engineers?page=&pageSize=&q=&projectKey=&status=&role=` | all authenticated |
| PATCH  | `/engineers/:id`                                          | admin             |
| DELETE | `/engineers/:id`                                          | admin             |


## Runs (batch)


| Method | Path                 | Roles |
| ------ | -------------------- | ----- |
| POST   | `/runs/sync-project` | admin |


Body: `{ "projectKey": "PROJ" }` — runs `runDailyBatch`.

## Notifications (missing logs + worklog audits)

All require authentication (admin + developer unless noted).


| Method | Path                                    | Description                                                                                                                     |
| ------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/notifications/worklogs`               | Paginated `worklog_audits` with filters: `page`, `pageSize`, `classification`, `issueKey`, `q`, `auditDate`, `authorAccountId`. |
| GET    | `/notifications/worklogs/detail?id=`    | Single audit row (full fields).                                                                                                 |
| GET    | `/notifications/worklogs/daily-summary` | `authorAccountId`, optional `projectKey`, `days` — daily roll-up for calendar UI.                                               |
| GET    | `/notifications/missing-logs`           | Paginated missing-log rows.                                                                                                     |
| GET    | `/notifications/missing-logs/activity`  | Developer + project activity cells.                                                                                             |


**Example: list worklogs**

```http
GET /api/v1/notifications/worklogs?page=1&pageSize=20&classification=SUSPICIOUS
Authorization: Bearer <token>
```

**Example: audit detail**

```http
GET /api/v1/notifications/worklogs/detail?id=42
Authorization: Bearer <token>
```

## Jira debug routes

`GET /jira/todayissues` may exist for development — **secure or remove in production**.

## Error shape

Errors typically return JSON `{ "message": "..." }` with 4xx/5xx status.