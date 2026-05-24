CREATE TABLE IF NOT EXISTS public.lovpen_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  markdown text NOT NULL DEFAULT '',
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  personal_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  article_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lovpen_projects_user_updated_idx
  ON public.lovpen_projects(user_id, updated_at DESC);

ALTER TABLE public.lovpen_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lovpen_projects_select_own" ON public.lovpen_projects;
CREATE POLICY "lovpen_projects_select_own"
  ON public.lovpen_projects FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "lovpen_projects_insert_own" ON public.lovpen_projects;
CREATE POLICY "lovpen_projects_insert_own"
  ON public.lovpen_projects FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "lovpen_projects_update_own" ON public.lovpen_projects;
CREATE POLICY "lovpen_projects_update_own"
  ON public.lovpen_projects FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "lovpen_projects_delete_own" ON public.lovpen_projects;
CREATE POLICY "lovpen_projects_delete_own"
  ON public.lovpen_projects FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
