# Jira API quick reference

Use these commands to verify credentials **before** adding a project in the UI. Replace placeholders with your values.

| Placeholder | Meaning |
|-------------|---------|
| `mysite` | Your Atlassian cloud subdomain |
| `EMAIL` | Jira account email |
| `API_TOKEN` | API token from [Atlassian account security](https://id.atlassian.com/manage-profile/security/api-tokens) |
| `PROJECT_KEY` | Jira project key (e.g. `SHFLR`) |

## List projects you can access

```bash
curl --request GET \
  --url 'https://mysite.atlassian.net/rest/api/3/project/search' \
  --user 'EMAIL:API_TOKEN' \
  --header 'Accept: application/json'
```

## Get one project

```bash
curl --request GET \
  --url 'https://mysite.atlassian.net/rest/api/3/project/PROJECT_KEY' \
  --user 'EMAIL:API_TOKEN' \
  --header 'Accept: application/json'
```

## Troubleshooting project setup in the app

1. **401 / 403** — wrong email or token; regenerate the API token.  
2. **404 on project** — key typo; confirm with the project search call above.  
3. **Works in curl but not in app** — ensure the project row in the database has the same **Jira URL**, **email**, and **token** as used in curl (Projects → edit).  
4. **CORS errors in browser** — set `CORS_ORIGIN` on the backend to your frontend URL (see root README).

The app stores credentials **per project** in PostgreSQL; global `JIRA_*` env vars are only a fallback for some scripts.

## How developers are matched to worklogs

During batch sync (`POST /runs/sync-project`), each roster developer is matched to Jira worklogs using:

1. **Jira account ID** (`developers.jira_account_id` ↔ worklog `author.accountId`) — preferred.  
2. **Display name** (case-insensitive, normalized) ↔ worklog author display name — used when account ID is empty or does not match.

If neither matches, the developer is treated as **missing a log** for that run and may receive a reminder email (when email is enabled).

**Recommendation:** set **Jira account ID** on each developer when possible (Edit developer in the UI). Name-only matching can collide if two people share similar names in Jira.
