export type Json =
	| string
	| number
	| boolean
	| null
	| {[key: string]: Json | undefined}
	| Json[];

export type Database = {
	__InternalSupabase: {
		PostgrestVersion: '14.1';
	};
	public: {
		Tables: {
			mable_layout_profiles: {
				Row: {
					created_at: string;
					decoration: Json;
					id: string;
					model: string;
					name: string;
					updated_at: string;
					user_id: string;
				};
				Insert: {
					created_at?: string;
					decoration?: Json;
					id: string;
					model: string;
					name: string;
					updated_at?: string;
					user_id: string;
				};
				Update: {
					created_at?: string;
					decoration?: Json;
					id?: string;
					model?: string;
					name?: string;
					updated_at?: string;
					user_id?: string;
				};
				Relationships: [];
			};
			profiles: {
				Row: {
					avatar_url: string | null;
					created_at: string;
					display_name: string | null;
					email: string | null;
					id: string;
					updated_at: string;
				};
				Insert: {
					avatar_url?: string | null;
					created_at?: string;
					display_name?: string | null;
					email?: string | null;
					id: string;
					updated_at?: string;
				};
				Update: {
					avatar_url?: string | null;
					created_at?: string;
					display_name?: string | null;
					email?: string | null;
					id?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			user_roles: {
				Row: {
					created_at: string;
					id: string;
					role: Database['public']['Enums']['app_role'];
					user_id: string;
				};
				Insert: {
					created_at?: string;
					id?: string;
					role?: Database['public']['Enums']['app_role'];
					user_id: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					role?: Database['public']['Enums']['app_role'];
					user_id?: string;
				};
				Relationships: [];
			};
			lovpen_projects: {
				Row: {
					article_info: Json;
					created_at: string;
					id: string;
					markdown: string;
					personal_info: Json;
					settings: Json;
					title: string;
					updated_at: string;
					user_id: string;
					version: number;
				};
				Insert: {
					article_info?: Json;
					created_at?: string;
					id?: string;
					markdown?: string;
					personal_info?: Json;
					settings?: Json;
					title: string;
					updated_at?: string;
					user_id: string;
					version?: number;
				};
				Update: {
					article_info?: Json;
					created_at?: string;
					id?: string;
					markdown?: string;
					personal_info?: Json;
					settings?: Json;
					title?: string;
					updated_at?: string;
					user_id?: string;
					version?: number;
				};
				Relationships: [];
			};
			user_credits: {
				Row: {
					balance: number;
					created_at: string;
					id: string;
					total_bonus: number;
					total_purchased: number;
					total_spent: number;
					updated_at: string;
					user_id: string;
				};
				Insert: {
					balance?: number;
					created_at?: string;
					id?: string;
					total_bonus?: number;
					total_purchased?: number;
					total_spent?: number;
					updated_at?: string;
					user_id: string;
				};
				Update: {
					balance?: number;
					created_at?: string;
					id?: string;
					total_bonus?: number;
					total_purchased?: number;
					total_spent?: number;
					updated_at?: string;
					user_id?: string;
				};
				Relationships: [];
			};
			credit_transactions: {
				Row: {
					amount: number;
					balance_after: number;
					created_at: string;
					description: string | null;
					id: string;
					metadata: Json;
					reference_id: string | null;
					type: Database['public']['Enums']['credit_transaction_type'];
					user_id: string;
				};
				Insert: {
					amount: number;
					balance_after: number;
					created_at?: string;
					description?: string | null;
					id?: string;
					metadata?: Json;
					reference_id?: string | null;
					type: Database['public']['Enums']['credit_transaction_type'];
					user_id: string;
				};
				Update: {
					amount?: number;
					balance_after?: number;
					created_at?: string;
					description?: string | null;
					id?: string;
					metadata?: Json;
					reference_id?: string | null;
					type?: Database['public']['Enums']['credit_transaction_type'];
					user_id?: string;
				};
				Relationships: [];
			};
		};
		Views: {
			[_ in never]: never;
		};
		Functions: {
			has_role: {
				Args: {
					_role: Database['public']['Enums']['app_role'];
					_user_id: string;
				};
				Returns: boolean;
			};
			create_lovpen_project_with_quota: {
				Args: {
					_id: string;
					_title: string;
					_markdown?: string;
					_settings?: Json;
					_personal_info?: Json;
					_article_info?: Json;
					_created_at?: string;
					_updated_at?: string;
				};
				Returns: Database['public']['Tables']['lovpen_projects']['Row'];
			};
		};
		Enums: {
			app_role: 'admin' | 'user';
			credit_transaction_type: 'purchase' | 'bonus' | 'spend' | 'refund' | 'admin_adjust';
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type DefaultSchema = Omit<Database, '__InternalSupabase'>[Extract<keyof Database, 'public'>];

export type Tables<
	T extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
> = (DefaultSchema['Tables'] & DefaultSchema['Views'])[T] extends {Row: infer R} ? R : never;

export type TablesInsert<
	T extends keyof DefaultSchema['Tables']
> = DefaultSchema['Tables'][T] extends {Insert: infer I} ? I : never;

export type TablesUpdate<
	T extends keyof DefaultSchema['Tables']
> = DefaultSchema['Tables'][T] extends {Update: infer U} ? U : never;

export type Enums<T extends keyof DefaultSchema['Enums']> = DefaultSchema['Enums'][T];
