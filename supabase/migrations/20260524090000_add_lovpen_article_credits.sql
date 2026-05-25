CREATE TABLE IF NOT EXISTS public.user_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_purchased integer NOT NULL DEFAULT 0 CHECK (total_purchased >= 0),
  total_bonus integer NOT NULL DEFAULT 0 CHECK (total_bonus >= 0),
  total_spent integer NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('purchase', 'bonus', 'spend', 'refund', 'admin_adjust')),
  amount integer NOT NULL,
  balance_after integer NOT NULL CHECK (balance_after >= 0),
  description text,
  reference_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_credits_user_idx
  ON public.user_credits(user_id);

CREATE INDEX IF NOT EXISTS credit_transactions_user_created_idx
  ON public.credit_transactions(user_id, created_at DESC);

ALTER TABLE public.user_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_credits_select_own" ON public.user_credits;
CREATE POLICY "user_credits_select_own"
  ON public.user_credits FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "credit_transactions_select_own" ON public.credit_transactions;
CREATE POLICY "credit_transactions_select_own"
  ON public.credit_transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.lovpen_touch_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_credits_touch_updated_at ON public.user_credits;
CREATE TRIGGER user_credits_touch_updated_at
  BEFORE UPDATE ON public.user_credits
  FOR EACH ROW
  EXECUTE FUNCTION public.lovpen_touch_updated_at();

CREATE OR REPLACE FUNCTION public.create_lovpen_project_with_quota(
  _id uuid,
  _title text,
  _markdown text DEFAULT '',
  _settings jsonb DEFAULT '{}'::jsonb,
  _personal_info jsonb DEFAULT '{}'::jsonb,
  _article_info jsonb DEFAULT '{}'::jsonb,
  _created_at timestamptz DEFAULT now(),
  _updated_at timestamptz DEFAULT now()
)
RETURNS public.lovpen_projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  existing_project public.lovpen_projects%ROWTYPE;
  saved_project public.lovpen_projects%ROWTYPE;
  credits_row public.user_credits%ROWTYPE;
  project_count integer;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'lovpen_auth_required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(current_user_id::text));

  SELECT *
    INTO existing_project
    FROM public.lovpen_projects
    WHERE id = _id AND user_id = current_user_id
    FOR UPDATE;

  IF FOUND THEN
    UPDATE public.lovpen_projects
      SET title = _title,
          markdown = COALESCE(_markdown, ''),
          settings = COALESCE(_settings, '{}'::jsonb),
          personal_info = COALESCE(_personal_info, '{}'::jsonb),
          article_info = COALESCE(_article_info, '{}'::jsonb),
          updated_at = COALESCE(_updated_at, now())
      WHERE id = _id AND user_id = current_user_id
      RETURNING * INTO saved_project;

    RETURN saved_project;
  END IF;

  SELECT count(*)
    INTO project_count
    FROM public.lovpen_projects
    WHERE user_id = current_user_id;

  IF project_count >= 3 THEN
    SELECT *
      INTO credits_row
      FROM public.user_credits
      WHERE user_id = current_user_id
      FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.user_credits (user_id)
        VALUES (current_user_id)
        RETURNING * INTO credits_row;
    END IF;

    IF credits_row.balance < 1 THEN
      RAISE EXCEPTION 'lovpen_credits_required';
    END IF;

    UPDATE public.user_credits
      SET balance = balance - 1,
          total_spent = total_spent + 1
      WHERE user_id = current_user_id
      RETURNING * INTO credits_row;

    INSERT INTO public.credit_transactions (
      user_id,
      type,
      amount,
      balance_after,
      description,
      reference_id,
      metadata
    ) VALUES (
      current_user_id,
      'spend',
      -1,
      credits_row.balance,
      'Lovpen article creation',
      _id::text,
      jsonb_build_object('app', 'lovpen', 'project_id', _id, 'title', _title)
    );
  END IF;

  INSERT INTO public.lovpen_projects (
    id,
    user_id,
    title,
    markdown,
    settings,
    personal_info,
    article_info,
    created_at,
    updated_at,
    version
  ) VALUES (
    _id,
    current_user_id,
    _title,
    COALESCE(_markdown, ''),
    COALESCE(_settings, '{}'::jsonb),
    COALESCE(_personal_info, '{}'::jsonb),
    COALESCE(_article_info, '{}'::jsonb),
    COALESCE(_created_at, now()),
    COALESCE(_updated_at, now()),
    1
  )
  RETURNING * INTO saved_project;

  RETURN saved_project;
END;
$$;

REVOKE ALL ON FUNCTION public.create_lovpen_project_with_quota(
  uuid,
  text,
  text,
  jsonb,
  jsonb,
  jsonb,
  timestamptz,
  timestamptz
) FROM public;

GRANT EXECUTE ON FUNCTION public.create_lovpen_project_with_quota(
  uuid,
  text,
  text,
  jsonb,
  jsonb,
  jsonb,
  timestamptz,
  timestamptz
) TO authenticated;

GRANT SELECT ON public.user_credits TO authenticated;
GRANT SELECT ON public.credit_transactions TO authenticated;
