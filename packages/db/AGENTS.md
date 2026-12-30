# packages/db

- Repositories persist records; lifecycle and approval policy belong to `packages/core` and the services that call the repositories.
- Write related records in one transaction.
- Deprecate memory instead of deleting it.
