import {supabase} from '@lovpen/api';
import type {Json, Tables} from '@lovpen/api';

export interface MableProfileDecoration {
	enabled?: boolean;
	caption: string;
	logoUrl: string;
}

export interface MableLayoutProfile {
	id: string;
	name: string;
	model: string;
	decoration?: MableProfileDecoration;
	createdAt: number;
	updatedAt: number;
}

const quotePosixShellArgument = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

export const createMableProfileApiCurl = (profile: MableLayoutProfile): string => {
	const decorationEnabled = profile.decoration?.enabled !== false;
	const payload = JSON.stringify({
		markdown: '<MARKDOWN_TABLE>',
		model: profile.model,
		caption: decorationEnabled ? profile.decoration?.caption ?? '' : '',
		pixel_ratio: 2
	}, null, 2);
	const notes = [
		'# 设置 MABLE_API_TOKEN，并把 <MARKDOWN_TABLE> 替换为标准 Markdown 表格后执行。'
	];
	if (decorationEnabled && profile.decoration?.logoUrl) {
		notes.push('# 当前 Mable API 不接收 Logo；该 Logo 仍保留在云端 Profile 与网页导出中。');
	}
	return [
		...notes,
		"curl --request POST 'https://api.lovstudio.ai/mable/images' \\",
		'  --header "Authorization: Bearer $MABLE_API_TOKEN" \\',
		"  --header 'Content-Type: application/json' \\",
		`  --data-binary ${quotePosixShellArgument(payload)}`
	].join('\n');
};

type MableProfileRow = Tables<'mable_layout_profiles'>;

const parseDecoration = (value: Json): MableProfileDecoration | undefined => {
	if (!value || Array.isArray(value) || typeof value !== 'object') return undefined;
	const enabled = value.enabled;
	const caption = value.caption;
	const logoUrl = value.logoUrl;
	return (enabled === undefined || typeof enabled === 'boolean')
		&& typeof caption === 'string'
		&& typeof logoUrl === 'string'
		? {enabled: enabled !== false, caption, logoUrl}
		: undefined;
};

const fromRow = (row: MableProfileRow): MableLayoutProfile => ({
	id: row.id,
	name: row.name,
	model: row.model,
	decoration: parseDecoration(row.decoration),
	createdAt: Date.parse(row.created_at),
	updatedAt: Date.parse(row.updated_at)
});

export const listMableLayoutProfiles = async (userId: string): Promise<MableLayoutProfile[]> => {
	const {data, error} = await supabase
		.from('mable_layout_profiles')
		.select('*')
		.eq('user_id', userId)
		.order('updated_at', {ascending: false});
	if (error) throw error;
	return data.map(fromRow);
};

export const upsertMableLayoutProfile = async (
	userId: string,
	profile: MableLayoutProfile
): Promise<MableLayoutProfile> => {
	const {data, error} = await supabase
		.from('mable_layout_profiles')
		.upsert({
			id: profile.id,
			user_id: userId,
			name: profile.name.trim(),
			model: profile.model,
			decoration: (profile.decoration ?? {enabled: true, caption: '', logoUrl: ''}) as unknown as Json,
			created_at: new Date(profile.createdAt).toISOString(),
			updated_at: new Date(profile.updatedAt).toISOString()
		}, {onConflict: 'id'})
		.select('*')
		.single();
	if (error) throw error;
	return fromRow(data);
};

export const deleteMableLayoutProfile = async (userId: string, profileId: string): Promise<void> => {
	const {error} = await supabase
		.from('mable_layout_profiles')
		.delete()
		.eq('id', profileId)
		.eq('user_id', userId);
	if (error) throw error;
};

export interface MableProfileMergeResult {
	profiles: MableLayoutProfile[];
	toUpsert: MableLayoutProfile[];
}

export const mergeMableLayoutProfiles = (
	localProfiles: MableLayoutProfile[],
	remoteProfiles: MableLayoutProfile[],
	lastSyncedAt: number
): MableProfileMergeResult => {
	const merged = new Map(remoteProfiles.map((profile) => [profile.id, profile]));
	const remoteByName = new Map(remoteProfiles.map((profile) => [profile.name.trim().toLocaleLowerCase(), profile]));
	const toUpsert: MableLayoutProfile[] = [];

	for (const local of localProfiles) {
		const remoteWithId = merged.get(local.id);
		if (remoteWithId) {
			if (local.updatedAt > remoteWithId.updatedAt) {
				merged.set(local.id, local);
				toUpsert.push(local);
			}
			continue;
		}

		const remoteWithName = remoteByName.get(local.name.trim().toLocaleLowerCase());
		if (remoteWithName) {
			if (local.updatedAt > remoteWithName.updatedAt && (lastSyncedAt === 0 || local.updatedAt > lastSyncedAt)) {
				const reconciled = {...local, id: remoteWithName.id, createdAt: remoteWithName.createdAt};
				merged.set(remoteWithName.id, reconciled);
				toUpsert.push(reconciled);
			}
			continue;
		}

		if (lastSyncedAt === 0 || local.updatedAt > lastSyncedAt) {
			merged.set(local.id, local);
			toUpsert.push(local);
		}
	}

	return {
		profiles: [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt),
		toUpsert
	};
};
