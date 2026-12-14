-- M2 Step 3: Backfill ledger accounts for any existing company_bank_accounts rows

INSERT INTO "account_groups" ("code", "name", "nature", "sort_order", "is_system")
VALUES ('BANK', 'Bank Accounts', 'ASSET', 20, true)
ON CONFLICT ("code") DO NOTHING;

DO $$
DECLARE
  v_bank_group_id UUID;
  v_next_code INTEGER := 1500;
  v_bank RECORD;
BEGIN
  SELECT "id" INTO v_bank_group_id
  FROM "account_groups"
  WHERE "code" = 'BANK';

  SELECT GREATEST(
    1500,
    COALESCE(MAX("code"::integer) + 1, 1500)
  )
  INTO v_next_code
  FROM "accounts"
  WHERE "code" ~ '^\d{4}$' AND "code"::integer BETWEEN 1500 AND 1999;

  FOR v_bank IN
    SELECT cb.*
    FROM "company_bank_accounts" cb
    LEFT JOIN "accounts" a ON a."company_bank_account_id" = cb."id"
    WHERE a."id" IS NULL
    ORDER BY cb."created_at" ASC, cb."id" ASC
  LOOP
    WHILE EXISTS (SELECT 1 FROM "accounts" WHERE "code" = v_next_code::text) LOOP
      v_next_code := v_next_code + 1;
    END LOOP;

    INSERT INTO "accounts" (
      "code",
      "name",
      "group_id",
      "control_type",
      "is_system",
      "is_active",
      "allow_manual_posting",
      "company_bank_account_id",
      "normal_side"
    )
    VALUES (
      v_next_code::text,
      v_bank."bank_name" || ' - XXXX' || v_bank."account_last4",
      v_bank_group_id,
      'NONE',
      true,
      v_bank."is_active",
      true,
      v_bank."id",
      'DEBIT'
    );

    v_next_code := v_next_code + 1;
  END LOOP;
END $$;
