# apps/api

- Check the caller's scope in the services before reading or writing; the UI hiding a record is not authorization.
- Review status changes only through the explicit review mutations, which record audit events. Never approve or publish as a side effect of upload, extraction, preview, or search.
