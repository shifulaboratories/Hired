-- Indexes for the four foreign keys that had none. Found by listing every
-- single-column foreign key with no index leading on it, then checking which
-- of them a page or a delete actually walks:
--
-- * Application.companyId — every company page and company count joins on it,
--   and deleting a company cascades through it.
-- * Application.resumeId, Letter.resumeId — deleting a resume sets these to
--   null, which without an index reads every application and letter on the
--   instance, not just the owner's.
-- * Contact.applicationId — the same SetNull when an application is deleted.
--
-- Plain CREATE INDEX: migrations run in a transaction, where CONCURRENTLY is
-- not allowed, and these tables are small enough that the brief write lock on
-- boot is not noticed.
CREATE INDEX "Application_companyId_idx" ON "Application"("companyId");
CREATE INDEX "Application_resumeId_idx" ON "Application"("resumeId");
CREATE INDEX "Contact_applicationId_idx" ON "Contact"("applicationId");
CREATE INDEX "Letter_resumeId_idx" ON "Letter"("resumeId");
