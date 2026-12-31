# SOLVIA AI — Document Privacy & Security

1. **Authentication & IDOR Prevention:** Every `/api/documents/*` route requires Better Auth authentication and verifies workspace membership in D1 before accessing metadata or R2 objects.
2. **Magic-Byte Validation:** File headers are verified server-side; renamed executables or mismatched MIME types are rejected. File validation does not replace dedicated malware scanning.
3. **Sensitive Document Warnings:** Users are warned against uploading government IDs, passports, banking credentials, or sensitive medical records in Phase 3.
4. **No AI Model Training:** Uploaded documents are never used to train AI models.
5. **Queue Privacy:** Cloudflare Queue messages carry only UUIDs — never raw document bytes or extracted text.
