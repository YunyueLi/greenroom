CREATE UNIQUE INDEX IF NOT EXISTS account_provider_identity_unique ON account(providerId, accountId);
CREATE UNIQUE INDEX IF NOT EXISTS two_factor_owner_unique ON twoFactor(userId);
